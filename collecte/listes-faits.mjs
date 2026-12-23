// D8 (22/12/2026) : faits pratiques des fiches des listes de diffusion déjà en base. Leurs listes ont des droits réservés :
// l'import n'a gardé aucun texte, et la fiche ne dit pas de quel message elle vient. Ce script relit, en lecture seule, les
// messages déjà traités de la boîte du robot (API Gmail, GET seulement : rien n'est marqué, envoyé ni écrit à une liste),
// retrouve le bloc du message qui annonce chaque fiche (même titre, une fois les accents et la ponctuation retirés), et en
// tire les faits par règles (src/lib/faits-pratiques.ts), sans IA. Le texte des messages ne va jamais en base.
// Usage : node --env-file=.env.local collecte/listes-faits.mjs [--essai] [--max 3000]
import pg from 'pg';
import { reglages } from './listes/boite.mjs';
import { lireCourriel } from './listes/mime.mjs';
import { nettoyer, decouper, norm } from './listes/extraire.mjs';
import { lireFaits } from '../src/lib/faits-pratiques.ts';

const essai = process.argv.includes('--essai');
const max = Number(process.argv.includes('--max') ? process.argv[process.argv.indexOf('--max') + 1] : 3000);
const CLES_PAGE = ['prix', 'gratuit', 'inscription', 'inscription_lien', 'visio_lien', 'journee_debut', 'journee_fin'];

const c = new pg.Client({ connectionString: process.env.ROLE_COLLECTE_MDP
  ? `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full`
  : process.env.DATABASE_URL });
await c.connect();
await c.query("select set_config('app.espace', 'chercheurs', false)");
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
const restantes = new Map(fiches.filter(f => norm(f.titre).length >= 12).map(f => [f.id, { f, n: norm(f.titre) }]));
const trouve = new Map();   // id -> texte du bloc
let lus = 0;
for (const id of ids) {
  if (!restantes.size) break;
  let m;
  try { const j = await get(`messages/${id}?format=raw`); m = lireCourriel(Buffer.from(j.raw, 'base64url')); } catch { continue; }
  lus++;
  const texte = nettoyer(m.texte ?? '');
  const nt = norm(texte);
  const candidates = [...restantes.values()].filter(x => nt.includes(x.n));
  if (!candidates.length) continue;
  const blocs = decouper(texte, m.date ?? new Date());
  for (const x of candidates) {
    // Le plus court des blocs qui portent le titre ; le message entier seulement s'il n'annonce qu'un événement (une lettre
    // qui en annonce dix prêterait à une fiche le prix ou l'inscription d'une autre).
    const b = blocs.filter(b => norm(b).includes(x.n)).sort((a, b) => a.length - b.length)[0] ?? (blocs.length <= 1 ? texte : null);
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
await c.end();
