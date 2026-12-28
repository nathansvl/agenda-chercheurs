// D8 (22/12/2026) : faits pratiques des fiches des listes de diffusion déjà en base. Leurs listes ont des droits réservés :
// l'import n'a gardé aucun texte, et la fiche ne dit pas de quel message elle vient. Ce script relit, en lecture seule, les
// messages déjà traités de la boîte du robot (API Gmail, GET seulement : rien n'est marqué, envoyé ni écrit à une liste),
// retrouve le bloc du message qui annonce chaque fiche (même titre, une fois les accents et la ponctuation retirés), et en
// tire les faits par règles (src/lib/faits-pratiques.ts), sans IA. Le texte des messages ne va jamais en base.
// Usage : node --env-file=.env.local collecte/listes-faits.mjs [--essai] [--max 3000]
import pg from 'pg';
import { reglages } from './listes/boite.mjs';
import { lireCourriel } from './listes/mime.mjs';
import { nettoyer, decouper, norm, villeDuBloc } from './listes/extraire.mjs';
import { coordsFrance } from './geocoder-fr.mjs';
import { lireFaits } from '../src/lib/faits-pratiques.ts';
import { poserEspace } from './espace-tache.mjs';

const essai = process.argv.includes('--essai');
// F4 (passe C3, 24/12/2026) : --lieux relit aussi la ville des fiches sans lieu écrit (ville tirée du bloc par villeDuBloc).
const lieux = process.argv.includes('--lieux');
const max = Number(process.argv.includes('--max') ? process.argv[process.argv.indexOf('--max') + 1] : 3000);
const CLES_PAGE = ['prix', 'gratuit', 'inscription', 'inscription_lien', 'visio_lien', 'journee_debut', 'journee_fin', 'inscription_avant', 'visio_demande', 'visio_contact'];

const c = new pg.Client({ connectionString: process.env.ROLE_COLLECTE_MDP
  ? `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full`
  : process.env.DATABASE_URL });
await c.connect();
await poserEspace(c, 'chercheurs');
const fiches = (await c.query(`select id, titre, type, source, resume, acces, jauge, lien, to_char(date_debut,'YYYY-MM-DD') date_debut,
    to_char(date_fin,'YYYY-MM-DD') date_fin, to_char(date_limite,'YYYY-MM-DD') date_limite, array(select to_char(s,'YYYY-MM-DD') from unnest(seances) s order by s) seances,
    heure_debut, prix, gratuit, lieu, ville, en_ligne, visio
  from app.evenements where espace = 'chercheurs' and not masque and source = 'listes-diffusion' and coalesce(texte_source, '') = ''
    and (coalesce(date_fin, date_debut) >= current_date or date_limite >= current_date)`)).rows;
console.log(`${fiches.length} fiches des listes sans texte.`);

// Gmail en lecture seule (le jeton du robot a la portée gmail.modify, on n'appelle que des GET).
const g = reglages().gmail;
const jt = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ client_id: g.client_id, client_secret: g.client_secret, refresh_token: g.refresh_token, grant_type: 'refresh_token' }) })).json();
if (!jt.access_token) throw new Error('Gmail : jeton refusé');
const get = async (chemin) => { const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/' + chemin, { headers: { Authorization: `Bearer ${jt.access_token}` } }); if (!r.ok) throw new Error(`Gmail ${r.status}`); return r.json(); };
const ids = []; let page = '';
do {
  const j = await get(`messages?maxResults=500&q=${encodeURIComponent('label:aux-aguets-traite -in:spam -in:trash')}${page ? '&pageToken=' + page : ''}`);
  ids.push(...(j.messages ?? []).map(m => m.id)); page = j.nextPageToken ?? '';
} while (page && ids.length < max);
console.log(`${ids.length} messages traités dans la boîte.`);

// Titre de chaque fiche, normalisé ; un titre trop court (« Séminaire ») ne suffit pas à reconnaître un bloc.
// F3 (passe C3, 24/12/2026) : « JE Catégorisations du mal-logement » n'était pas retrouvé (le message écrit « journée
// d’étude consacrée aux catégorisations du mal-logement ») : une fiche se reconnaît aussi à son lien, quand il est propre à
// l'événement (une adresse avec un chemin d'au moins 12 caractères, jamais une page d'accueil).
const lienPropre = (u) => { const x = String(u ?? '').replace(/^https?:\/\/(www\.)?/i, '').replace(/[#].*$/, ''); const i = x.indexOf('/'); return i > 0 && x.length - i >= 12 ? x.toLowerCase() : ''; };
const restantes = new Map(fiches.filter(f => norm(f.titre).length >= 12 || lienPropre(f.lien)).map(f => [f.id, { f, n: norm(f.titre).length >= 12 ? norm(f.titre) : '', l: lienPropre(f.lien) }]));
const trouve = new Map();   // id -> texte du bloc
let lus = 0;
for (const id of ids) {
  if (!restantes.size) break;
  let m;
  try { const j = await get(`messages/${id}?format=raw`); m = lireCourriel(Buffer.from(j.raw, 'base64url')); } catch { continue; }
  lus++;
  const texte = nettoyer(m.texte ?? '');
  const nt = norm(texte);
  const brut = (m.texte ?? '').toLowerCase();
  const candidates = [...restantes.values()].filter(x => (x.n && nt.includes(x.n)) || (x.l && brut.includes(x.l)));
  if (!candidates.length) continue;
  const blocs = decouper(texte, m.date ?? new Date());
  for (const x of candidates) {
    // Le plus court des blocs qui portent le titre ; le message entier seulement s'il n'annonce qu'un événement (une lettre
    // qui en annonce dix prêterait à une fiche le prix ou l'inscription d'une autre).
    const b = blocs.filter(b => (x.n && norm(b).includes(x.n)) || (x.l && b.toLowerCase().includes(x.l))).sort((a, b) => a.length - b.length)[0] ?? (blocs.length <= 1 ? texte : null);
    if (!b) continue;
    trouve.set(x.f.id, b.slice(0, 8000)); restantes.delete(x.f.id);
  }
}
console.log(`${lus} messages lus ; ${trouve.size} fiches retrouvées dans leur message, ${fiches.length - trouve.size} non retrouvées.`);

const jour = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date());
const compte = {}; const lot = [];
for (const [id, t] of trouve) {
  const e = fiches.find(f => f.id === id);
  const f = lireFaits({ ...e, texte_source: t });
  for (const k of Object.keys(f)) compte[k] = (compte[k] ?? 0) + 1;
  lot.push([id, JSON.stringify({ ...f, page: jour })]);
}
if (!essai) for (let i = 0; i < lot.length; i += 500) {
  const b = lot.slice(i, i + 500);
  await c.query(`update app.evenements e set faits = (coalesce(e.faits, '{}'::jsonb) - $3::text[]) || v.f, faits_lus_le = now()
    from (select unnest($1::text[]) id, unnest($2::jsonb[]) f) v where e.id = v.id`, [b.map(x => x[0]), b.map(x => x[1]), CLES_PAGE]);
}
console.log(`${lot.length} fiches${essai ? ' (essai, rien écrit)' : ' écrites'} : ${Object.entries(compte).map(([k, n]) => `${k} ${n}`).join(', ') || 'aucun fait'}.`);
/** La ville suit un nom d'université qui continue par un mot à majuscule (« Université Versailles Saint-Quentin »). */
function universiteComposee(texte, ville) {
  const esc = String(ville).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:[Uu]niversit\\S*|[Uu]niv\\.?|UNIVERSIT\\S*)\\s+(?:(?:de|of|d'|di|del)\\s+)?${esc}[\\s-]+\\p{Lu}`, 'u').test(String(texte));
}
if (lieux) {
  // Une fiche sans lieu écrit dont la ville ne se lit plus dans son bloc (ville prise dans un nom d'université) : la ville que
  // le bloc donne désormais, sinon aucune (lieu à préciser plutôt qu'un lieu faux).
  let n = 0;
  for (const [id, t] of trouve) {
    const e = fiches.find(f => f.id === id);
    if (e.lieu || !e.ville || e.en_ligne) continue;
    // Seulement quand chaque mention de la ville dans le message suit un nom d'université (« université Versailles Saint
    // Quentin », JE mal-logement) : relire toutes les villes effaçait des villes justes (essai du 24/12 : Lublin, Tours,
    // Vancouver… passaient à « à préciser », 40 sur 48).
    const nv = norm(e.ville), nt = ` ${norm(t)} `;
    const toutes = nt.split(` ${nv} `).length - 1;
    const univ = (nt.match(new RegExp(` (?:universite|university|univ|universitat|universidad|universita)(?: (?:de|of|d|di|del))? ${nv} `, 'g')) ?? []).length;
    if (!toutes || univ < toutes) continue;
    // Et le nom de l'université continue par un autre lieu (« université Versailles Saint-Quentin-en-Yvelines », à Guyancourt ;
    // « Université Paris Nanterre ») : « Université de Liège » est bien à Liège.
    // (Sans le drapeau i : avec lui, \p{Lu} prend aussi les minuscules.)
    if (!universiteComposee(t, e.ville)) continue;
    const v = villeDuBloc(t);
    if (norm(v) === nv) continue;
    const p = v ? await coordsFrance(v, '', '').catch(() => null) : null;
    console.log(`  ville ${id} : ${e.ville} -> ${v || '(à préciser)'} | ${e.titre.slice(0, 60)}`);
    n++;
    if (!essai) await c.query('update app.evenements set ville = $2, lat = $3, lon = $4 where id = $1', [id, p ? v : '', p?.lat ?? null, p?.lon ?? null]);
  }
  console.log(`${n} villes de fiches des listes${essai ? ' à corriger (essai)' : ' corrigées'}.`);
}
await c.end();
