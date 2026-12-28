// Relecture des sources SANS IA : ne transmet à l'IA que les pages dont le contenu a changé.
//   node collecte/relire-sources.mjs sortie.json            : relit les sources dues, écrit les pages modifiées
//   node collecte/relire-sources.mjs --ajouter sources.json : ajoute des sources ([{url, nom, zone, decouverte_par}])
//   node collecte/relire-sources.mjs sortie.json --seul adresses.json : ne relit que ces adresses (passage ciblé)
//   node collecte/relire-sources.mjs --analysees pages.json : note que l'IA a analysé le texte envoyé de ces pages
//                                                             (une simple liste d'adresses note la page entière, ancien format)
// Une page déjà lue n'envoie à l'IA que ses lignes nouvelles ; un changement de quelques signes (date du jour, compteur) ne compte pas.
// Rythme : une page inchangée 3 fois de suite n'est plus relue que toutes les 2 semaines, 6 fois : toutes les 4 semaines.
// 30/11/2026 (R09) : les lignes nouvelles se comptent par rapport au texte de la dernière analyse RÉUSSIE (texte_analyse,
// migration 027), et non plus par rapport à la dernière lecture : une extraction ou une relecture ratée renvoie ses lignes
// au passage suivant, même si la page n'a plus bougé.
// 30/11/2026 (R24) : robots.txt lu et respecté avant chaque page, comme dans poli.py. Une page interdite est désactivée avec
// son motif ; le Crawl-delay d'un site est respecté (au-delà d'une minute, la page attend la semaine suivante).
// 30/11/2026 (C4) : on envoie au plus 15 000 signes par page, coupés à une fin de ligne, et seul ce texte envoyé est noté
// analysé : la fin d'une longue page (jusqu'à 30 000 signes gardés) repart au passage suivant au lieu d'être perdue.
// 07/12/2026 : agendas paginés. Les pages suivantes (?page=N, /page/N/, rel="next", « Suivant ») sont lues à la suite de la
// première, sur la même adresse et avec les mêmes filtres, MAX_PAGES pages et MAX_SIGNES signes au plus par source
// (collecte/pagination.mjs) ; chacune passe par robots.txt et la même pause par site. Le texte gardé couvre toutes les pages,
// et seules ses lignes nouvelles partent à l'IA, comme avant. Le musée des Confluences n'était lu que sur 1 page sur 12.
// 07/12/2026 : un flux RSS ou Atom (carnets Hypothèses, dont les pages sont protégées par Anubis) est lu billet par billet
// (titre, date, adresse, contenu) au lieu d'être aplati balises comprises.
import pg from 'pg';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { liensPagination, sansCommun, estFlux, texteFlux, pageArchivee, MAX_PAGES, MAX_SIGNES, MARQUE } from './pagination.mjs';
import { poserEspace } from './espace-tache.mjs';

const c = new pg.Client({ connectionString: `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect(); await poserEspace(c);
const NL = String.fromCharCode(10);
const LIMITE = 15000;   // signes envoyés à l'IA par page et par passage (C4)
// 08/12/2026 : agent de robot honnête, sans « Mozilla ». Anubis (Utrecht, Humboldt, Inria, carnets Hypothèses...) met au défi
// tout agent qui contient « Mozilla » et sert normalement un robot qui se déclare comme tel ; robots.txt reste respecté.
const UA = 'AuxAguetsBot/1.0 (+https://auxaguets.org)';

if (process.argv[2] === '--ajouter') {
  const liste = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
  let n = 0;
  for (const s of liste) {
    try { new URL(s.url); } catch { continue; }
    const r = await c.query(`insert into sources (url, nom, zone, decouverte_par) values ($1,$2,$3,$4) on conflict (url) do nothing`,
      [s.url.trim(), s.nom ?? '', s.zone ?? '', s.decouverte_par ?? 'recherche-web']);
    n += r.rowCount;
  }
  console.log(n, 'sources nouvelles ajoutées sur', liste.length);
  await c.end(); process.exit(0);
}
if (process.argv[2] === '--analysees') {
  const brut = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
  const pages = Array.isArray(brut) ? brut.map(url => ({ url, complet: true })) : brut.pages;
  for (const p of pages) {
    // Page envoyée en entier : le texte connu devient le texte analysé, comme avant.
    if (p.complet !== false) {
      await c.query('update sources set analysee_le = now(), texte_analyse = texte where url = $1', [p.url]);
      continue;
    }
    // Page coupée (C4) : le texte analysé devient les lignes du texte connu déjà analysées ou envoyées cette fois.
    const s = (await c.query('select texte, texte_analyse, analysee_le from sources where url = $1', [p.url])).rows[0];
    if (!s) continue;
    const envoyees = String(p.texte ?? '').split(NL).map(x => x.trim()).filter(Boolean);
    const vues = new Set(envoyees);
    // Une ligne seule plus longue que la limite a été envoyée tronquée : elle compte comme lue, sinon elle repartirait sans fin.
    const debuts = envoyees.filter(l => l.length >= LIMITE - 1);
    if (s.analysee_le && !p.premiere_lecture) for (const l of String(s.texte_analyse ?? '').split(NL)) if (l.trim()) vues.add(l.trim());
    const analyse = String(s.texte ?? '').split(NL).filter(l => vues.has(l.trim()) || debuts.some(d => l.trim().startsWith(d))).join(NL);
    await c.query('update sources set analysee_le = now(), texte_analyse = $2 where url = $1', [p.url, analyse]);
  }
  await c.end(); process.exit(0);
}

const texteDe = (html) => html
  .replace(/<(script|style|noscript|svg|nav|header|footer)[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<br\s*\/?>|<\/(p|li|h\d|div|tr)>/gi, '\n')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#039;|&rsquo;/g, "'").replace(/&quot;/g, '"')
  .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();

// Lignes de « texte » absentes de « base » ; null (tout le texte) si la page n'a jamais été analysée.
// Lignes envoyées à l'IA, au plus LIMITE signes, coupées à une fin de ligne (une ligne seule trop longue est tronquée).
function decouper(lignes) {
  const pris = []; let n = 0, tronque = false;
  for (const l of lignes) {
    if (n + l.length + 1 > LIMITE) { if (!pris.length) { pris.push(l.slice(0, LIMITE)); tronque = true; } break; }
    pris.push(l); n += l.length + 1;
  }
  return { texte: pris.join(NL), complet: pris.length === lignes.length && !tronque };
}
const lignesNouvelles = (texte, base, analysee) => {
  if (!analysee) return null;
  const connues = new Set(String(base || '').split(NL).map(x => x.trim()));
  return String(texte).split(NL).filter(l => l.trim() && !connues.has(l.trim()));
};

// robots.txt : groupe qui nomme notre robot (nom actuel ou ancien nom, qu'un site a pu viser), sinon le groupe « * » ;
// règle la plus longue gagnante, Allow en cas d'égalité.
const ROBOTS = ['auxaguetsbot', 'agenda-chercheurs'];
const robotsParSite = new Map();
async function robots(origine) {
  if (robotsParSite.has(origine)) return robotsParSite.get(origine);
  let r;
  try {
    const rep = await fetch(origine + '/robots.txt', { headers: { 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(15000) });
    if (rep.ok) r = lireRobots(await rep.text());
    else if (rep.status >= 400 && rep.status < 500) r = { regles: [], delai: 0 };   // pas de robots.txt : tout est permis
    else r = { illisible: true };                                                 // serveur en panne : on s'abstient cette fois
  } catch { r = { illisible: true }; }
  robotsParSite.set(origine, r);
  return r;
}
function lireRobots(txt) {
  const groupes = []; let g = null, enTete = false;
  for (const brute of txt.split(/\r?\n/)) {
    const m = brute.replace(/#.*/, '').trim().match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const cle = m[1].toLowerCase(), val = m[2].trim();
    if (cle === 'user-agent') {
      if (!enTete) { g = { agents: [], regles: [], delai: 0 }; groupes.push(g); }
      g.agents.push(val.toLowerCase()); enTete = true;
    } else if (g) {
      enTete = false;
      if (cle === 'allow' || cle === 'disallow') { if (val) g.regles.push({ permis: cle === 'allow', motif: val }); }
      else if (cle === 'crawl-delay') g.delai = Number(val) || 0;
    }
  }
  const choisi = groupes.find(x => x.agents.some(a => a !== '*' && ROBOTS.some(r => r.includes(a)))) ?? groupes.find(x => x.agents.includes('*'));
  return choisi ? { regles: choisi.regles, delai: choisi.delai } : { regles: [], delai: 0 };
}
function permis(r, url) {
  const u = new URL(url);
  let chemin = u.pathname + u.search;
  try { chemin = decodeURI(chemin); } catch {}
  let meilleur = null;
  for (const x of r.regles) {
    const fin = x.motif.endsWith('$');
    const corps = fin ? x.motif.slice(0, -1) : x.motif;
    const re = new RegExp('^' + corps.split('*').map(p => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (fin ? '$' : ''));
    if (!re.test(chemin)) continue;
    if (!meilleur || x.motif.length > meilleur.motif.length || (x.motif.length === meilleur.motif.length && x.permis)) meilleur = x;
  }
  return !meilleur || meilleur.permis;
}
const derniere = new Map();   // origine -> instant de la dernière requête
async function attendre(origine, pause) {
  const attente = (derniere.get(origine) ?? 0) + pause - Date.now();
  if (attente > 0) await new Promise(ok => setTimeout(ok, attente));
  derniere.set(origine, Date.now());
}
const lisible = (type, corps) => estFlux(type, corps) ? texteFlux(corps, texteDe) : texteDe(corps);
// Pages suivantes d'un agenda paginé, ajoutées à la suite du texte de la première (sans menus ni pied répétés).
let pagesSuivantes = 0, sourcesPaginees = 0;
async function lireSuite(s, html, texte, r, pause) {
  const vues = new Set([s.url]), empreintes = new Set([crypto.createHash('sha256').update(texte).digest('hex')]);
  let file = liensPagination(html, s.url, s.url, 0), total = texte, lues = 1;
  while (file.length && lues < MAX_PAGES && total.length < MAX_SIGNES) {
    const { url, cle } = file.shift();
    if (vues.has(url)) continue;
    vues.add(url);
    if (!permis(r, url)) continue;
    await attendre(new URL(url).origin, pause);
    let corps;
    try {
      const rep = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'fr,en;q=0.8' }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
      if (!rep.ok) break;
      corps = await rep.text();
    } catch { break; }
    const t = texteDe(corps);
    if (t.length < 200 || /anubis|cloudflare|captcha/i.test(t.slice(0, 2000))) break;
    const e = crypto.createHash('sha256').update(t).digest('hex');
    if (empreintes.has(e)) continue;   // même contenu (première page sous un autre numéro)
    empreintes.add(e);
    const propre = sansCommun(texte, t);
    if (propre.replace(/\W/g, '').length < 30) continue;
    if (pageArchivee(propre)) break;   // la liste est passée aux années révolues : les pages suivantes sont plus anciennes
    total += NL + MARQUE + (lues + 1) + ' : ' + url + ']' + NL + propre;
    lues++; pagesSuivantes++;
    // Nouveaux liens vus sur cette page (Drupal n'affiche que quelques numéros autour de la page courante).
    for (const l of liensPagination(corps, url, s.url, cle)) if (!vues.has(l.url) && !file.some(f => f.url === l.url)) file.push(l);
    file.sort((a, b) => a.cle - b.cle);
  }
  if (lues > 1) sourcesPaginees++;
  return total.slice(0, MAX_SIGNES);
}

// 01/12/2026 : « --seul <adresses.json> » limite le passage à une liste d'adresses (passage manuel ciblé sur le forfait Max,
// pour les agendas sans format lisible ajoutés le même jour), sans toucher aux autres sources dues.
const iSeul = process.argv.indexOf('--seul');
const seul = iSeul > 0 ? JSON.parse(fs.readFileSync(process.argv[iSeul + 1], 'utf8')).map(x => typeof x === 'string' ? x : x.url) : null;
// 07/12/2026 : « --sans-lecture » n'ouvre aucune page et prépare seulement le texte connu pas encore analysé (fin d'une
// longue page coupée à 15 000 signes au passage précédent), pour un rattrapage sur le forfait Max.
const dues = process.argv.includes('--sans-lecture') ? [] : seul
  ? (await c.query(`select * from sources where actif and url = any($1)`, [seul])).rows
  : (await c.query(`select * from sources where actif and (lue_le is null or lue_le + make_interval(days => intervalle_jours) <= now()) order by lue_le nulls first limit 300`)).rows;
const modifiees = [];
let inchangees = 0, echecs = 0, interdites = 0, reportees = 0;
for (const s of dues) {
  let origine = '';
  try { origine = new URL(s.url).origin; } catch {}
  const r = origine ? await robots(origine) : { illisible: true };
  if (r.illisible) { reportees++; continue; }
  if (!permis(r, s.url)) {
    interdites++;
    await c.query(`update sources set actif = false, motif = 'interdite par robots.txt', lue_le = now() where url = $1`, [s.url]);
    continue;
  }
  const pause = Math.max(800, (r.delai || 0) * 1000);
  if (pause > 60000) { reportees++; continue; }
  await attendre(origine, pause);
  try {
    const entetes = { 'User-Agent': UA, 'Accept-Language': 'fr,en;q=0.8' };
    // Un agenda paginé peut changer sur une page suivante sans que la première bouge : pas de requête conditionnelle.
    const pagine = String(s.texte ?? '').includes(MARQUE);
    if (s.etag && !pagine) entetes['If-None-Match'] = s.etag;
    if (s.last_modified && !pagine) entetes['If-Modified-Since'] = s.last_modified;
    const rep = await fetch(s.url, { headers: entetes, redirect: 'follow', signal: AbortSignal.timeout(20000) });
    if (rep.status === 304) { inchangees++; await marquerInchangee(s); continue; }
    if (!rep.ok) throw new Error('HTTP ' + rep.status);
    const html = await rep.text();
    const flux = estFlux(rep.headers.get('content-type'), html);
    let texte = lisible(rep.headers.get('content-type'), html);
    if (texte.length < 200 || (!flux && /anubis|cloudflare|captcha/i.test(texte.slice(0, 2000)))) throw new Error('page vide ou protégée');
    if (!flux) texte = await lireSuite(s, html, texte, r, pause);
    const empreinte = crypto.createHash('sha256').update(texte).digest('hex');
    if (empreinte === s.empreinte) { inchangees++; await marquerInchangee(s, rep); continue; }
    // Page déjà analysée : seules les lignes nouvelles depuis la dernière analyse réussie partent chez l'IA (liste faite
    // en fin de passage). Une page jamais analysée part en entier (30/11/2026 : 231 agendas perdus ainsi).
    const ajouts = lignesNouvelles(texte, s.texte_analyse, !!s.analysee_le);
    // Changement de quelques signes (date du jour, compteur) : rien à analyser, le nouveau texte compte comme déjà vu.
    if (ajouts && ajouts.join('').replace(/\W/g, '').length < 30) { inchangees++; await marquerInchangee(s, rep, empreinte, texte, true); continue; }
    await c.query(`update sources set lue_le = now(), modifiee_le = now(), empreinte = $2, etag = $3, last_modified = $4, texte = $5, inchangee_fois = 0, intervalle_jours = 7, echecs = 0 where url = $1`,
      [s.url, empreinte, rep.headers.get('etag') ?? '', rep.headers.get('last-modified') ?? '', texte.slice(0, MAX_SIGNES)]);
  } catch (e) {
    echecs++;
    await c.query(`update sources set lue_le = now(), echecs = echecs + 1, actif = (echecs + 1 < 5),
        motif = case when echecs + 1 < 5 then motif else 'illisible 5 fois de suite' end where url = $1`, [s.url]);
  }
}
// vu : le nouveau texte compte comme analysé (changement insignifiant d'une page déjà analysée).
async function marquerInchangee(s, rep, empreinte, texte, vu = false) {
  const fois = s.inchangee_fois + 1;
  await c.query(`update sources set lue_le = now(), inchangee_fois = $2, intervalle_jours = $3, echecs = 0, etag = coalesce(nullif($4,''), etag), last_modified = coalesce(nullif($5,''), last_modified),
      empreinte = coalesce(nullif($6,''), empreinte), texte = coalesce(nullif($7,''), texte),
      texte_analyse = case when $8::boolean and analysee_le is not null then coalesce(nullif($7,''), texte) else texte_analyse end where url = $1`,
    [s.url, fois, fois >= 6 ? 28 : fois >= 3 ? 14 : 7, rep?.headers.get('etag') ?? '', rep?.headers.get('last-modified') ?? '', empreinte ?? '', (texte ?? '').slice(0, MAX_SIGNES), vu]);
}
// Toutes les pages dont le texte connu n'a pas encore été analysé avec succès partent chez l'IA : celles qui viennent de
// changer, celles jamais analysées, et celles dont l'extraction ou la relecture a échoué à un passage précédent.
for (const s of (await c.query(`select url, nom, zone, texte, texte_analyse, analysee_le from sources
    where actif and texte <> '' and (analysee_le is null or texte is distinct from texte_analyse) and ($1::text[] is null or url = any($1)) order by url`, [seul])).rows) {
  const ajouts = lignesNouvelles(s.texte, s.texte_analyse, !!s.analysee_le);
  if (ajouts && !ajouts.length) continue;
  const envoi = decouper(ajouts ?? String(s.texte).split(NL));
  modifiees.push({ url: s.url, nom: s.nom, zone: s.zone, premiere_lecture: !s.analysee_le, complet: envoi.complet, texte: envoi.texte });
}
const connus = (await c.query(`select titre, to_char(date_debut,'YYYY-MM-DD') date, lien from evenements where coalesce(date_limite, date_fin, date_debut) >= current_date`)).rows;
fs.writeFileSync(process.argv[2], JSON.stringify({ aujourdhui: new Date().toISOString().slice(0, 10), pages: modifiees, deja: connus }, null, 1));
console.log(`${dues.length} sources dues : ${inchangees} inchangées (aucun coût), ${echecs} en échec, ${interdites} interdites par robots.txt (désactivées), ${reportees} reportées (robots.txt illisible ou délai trop long) ; ${modifiees.length} pages à analyser (envoyées à l'IA) ; ${sourcesPaginees} agendas paginés, ${pagesSuivantes} pages suivantes lues.`);
await c.end();
