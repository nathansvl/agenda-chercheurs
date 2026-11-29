// Relecture des sources SANS IA : ne transmet à l'IA que les pages dont le contenu a changé.
//   node collecte/relire-sources.mjs sortie.json            : relit les sources dues, écrit les pages modifiées
//   node collecte/relire-sources.mjs --ajouter sources.json : ajoute des sources ([{url, nom, zone, decouverte_par}])
//   node collecte/relire-sources.mjs --analysees urls.json  : note que l'IA a analysé ces pages
// Une page déjà lue n'envoie à l'IA que ses lignes nouvelles ; un changement de quelques signes (date du jour, compteur) ne compte pas.
// Rythme : une page inchangée 3 fois de suite n'est plus relue que toutes les 2 semaines, 6 fois : toutes les 4 semaines.
import pg from 'pg';
import fs from 'node:fs';
import crypto from 'node:crypto';

const c = new pg.Client({ connectionString: `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect();
const NL = String.fromCharCode(10);
const UA = 'Mozilla/5.0 (compatible; agenda-chercheurs/0.1; relecture hebdomadaire des agendas de la recherche)';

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
  const urls = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
  await c.query('update sources set analysee_le = now() where url = any($1)', [urls]);
  await c.end(); process.exit(0);
}

const texteDe = (html) => html
  .replace(/<(script|style|noscript|svg|nav|header|footer)[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<br\s*\/?>|<\/(p|li|h\d|div|tr)>/gi, '\n')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#039;|&rsquo;/g, "'").replace(/&quot;/g, '"')
  .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();

const dues = (await c.query(`select * from sources where actif and (lue_le is null or lue_le + make_interval(days => intervalle_jours) <= now()) order by lue_le nulls first limit 300`)).rows;
const modifiees = [];
// Pages déjà lues mais jamais analysées par l'IA (lecture interrompue, première mise en route) : envoyées une fois, en entier.
for (const s of (await c.query(`select url, nom, zone, texte from sources where actif and analysee_le is null and texte <> ''`)).rows)
  if (!dues.some(d => d.url === s.url)) modifiees.push({ url: s.url, nom: s.nom, zone: s.zone, premiere_lecture: true, texte: s.texte.slice(0, 15000) });
let inchangees = 0, echecs = 0;
for (const s of dues) {
  try {
    const entetes = { 'User-Agent': UA, 'Accept-Language': 'fr,en;q=0.8' };
    if (s.etag) entetes['If-None-Match'] = s.etag;
    if (s.last_modified) entetes['If-Modified-Since'] = s.last_modified;
    const r = await fetch(s.url, { headers: entetes, redirect: 'follow', signal: AbortSignal.timeout(20000) });
    if (r.status === 304) { inchangees++; await marquerInchangee(s); continue; }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const texte = texteDe(await r.text());
    if (texte.length < 200 || /anubis|cloudflare|captcha/i.test(texte.slice(0, 2000))) throw new Error('page vide ou protégée');
    const empreinte = crypto.createHash('sha256').update(texte).digest('hex');
    if (empreinte === s.empreinte) { inchangees++; await marquerInchangee(s, r); continue; }
    // Page déjà lue : seules les lignes nouvelles partent chez l'IA (souvent quelques lignes au lieu de toute la page).
    const anciennes = new Set(String(s.texte || '').split(NL).map(l => l.trim()));
    // Une page jamais analysée par l'IA part en entier, même si son texte est déjà connu (30/11/2026 : 231 agendas perdus ainsi).
    const ajouts = s.texte && s.analysee_le ? texte.split(NL).filter(l => l.trim() && !anciennes.has(l.trim())) : null;
    if (ajouts && ajouts.join('').replace(/\W/g, '').length < 30) { inchangees++; await marquerInchangee(s, r, empreinte, texte); continue; }
    modifiees.push({ url: s.url, nom: s.nom, zone: s.zone, premiere_lecture: !s.analysee_le, texte: (ajouts ? ajouts.join(NL) : texte).slice(0, 15000) });
    await c.query(`update sources set lue_le = now(), modifiee_le = now(), empreinte = $2, etag = $3, last_modified = $4, texte = $5, inchangee_fois = 0, intervalle_jours = 7, echecs = 0 where url = $1`,
      [s.url, empreinte, r.headers.get('etag') ?? '', r.headers.get('last-modified') ?? '', texte.slice(0, 30000)]);
  } catch (e) {
    echecs++;
    await c.query(`update sources set lue_le = now(), echecs = echecs + 1, actif = (echecs + 1 < 5) where url = $1`, [s.url]);
  }
  await new Promise(r => setTimeout(r, 800));
}
async function marquerInchangee(s, r, empreinte, texte) {
  const fois = s.inchangee_fois + 1;
  await c.query(`update sources set lue_le = now(), inchangee_fois = $2, intervalle_jours = $3, echecs = 0, etag = coalesce(nullif($4,''), etag), last_modified = coalesce(nullif($5,''), last_modified),
      empreinte = coalesce(nullif($6,''), empreinte), texte = coalesce(nullif($7,''), texte) where url = $1`,
    [s.url, fois, fois >= 6 ? 28 : fois >= 3 ? 14 : 7, r?.headers.get('etag') ?? '', r?.headers.get('last-modified') ?? '', empreinte ?? '', (texte ?? '').slice(0, 30000)]);
}
const connus = (await c.query(`select titre, to_char(date_debut,'YYYY-MM-DD') date, lien from evenements where coalesce(date_limite, date_fin, date_debut) >= current_date`)).rows;
fs.writeFileSync(process.argv[2], JSON.stringify({ aujourdhui: new Date().toISOString().slice(0, 10), pages: modifiees, deja: connus }, null, 1));
console.log(`${dues.length} sources dues : ${modifiees.length} modifiées (envoyées à l'IA), ${inchangees} inchangées (aucun coût), ${echecs} en échec.`);
await c.end();
