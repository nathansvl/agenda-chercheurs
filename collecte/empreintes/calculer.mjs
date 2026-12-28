// Empreintes sémantiques des événements à venir et des sujets (tri par le sens, 01/12/2026), avec le rôle role_collecte
// (aucun accès aux profils : les textes des sujets arrivent par app.sujets_a_empreinter, sans compte). Modèle local, gratuit.
// Ne calcule que ce qui manque ou a changé (texte_hash), donc rejouable à volonté.
// Usage : node collecte/empreintes/calculer.mjs [--sujets] [--max N] [--minutes M]
//   --sujets : seulement les sujets (passage rapide, toutes les 30 minutes) ; sans lui, sujets puis événements.
// En local, avec le propriétaire de la base : EMPREINTES_URL=$DATABASE_URL_UNPOOLED.
import pg from 'pg';
import crypto from 'node:crypto';
import { empreintes, texteEvenement, versOctets, MODELE } from './modele.mjs';
import { poserEspace } from '../espace-tache.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? Number(process.argv[i + 1]) : d; };
const MAX = arg('--max', 20000), FIN = Date.now() + arg('--minutes', 60) * 60_000;
const url = process.env.EMPREINTES_URL || `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full`;
const c = new pg.Client({ connectionString: url });
await c.connect(); await poserEspace(c);
await c.query('set search_path to app, public');
const hash = t => crypto.createHash('sha1').update(MODELE + '|' + t).digest('hex').slice(0, 16);
/** Même clé que le site (src/lib/tri.ts, cleSujet). */
const cleSujet = s => String(s).trim().replace(/\s+/g, ' ').toLowerCase();

async function enregistrer(genre, lignes) {
  for (let i = 0; i < lignes.length; i += 200) {
    const l = lignes.slice(i, i + 200);
    await c.query(`insert into empreintes (genre, cle, modele, texte_hash, vecteur)
      select $1, x.cle, $2, x.h, decode(x.v, 'base64') from jsonb_to_recordset($3::jsonb) as x(cle text, h text, v text)
      on conflict (genre, modele, cle) do update set texte_hash = excluded.texte_hash, vecteur = excluded.vecteur, maj_le = now()`,
      [genre, MODELE, JSON.stringify(l.map(x => ({ cle: x.cle, h: x.h, v: versOctets(x.v).toString('base64') })))]);
  }
}
async function deja(genre) {
  return new Map((await c.query('select cle, texte_hash from empreintes where genre = $1 and modele = $2', [genre, MODELE])).rows.map(r => [r.cle, r.texte_hash]));
}

// ---------- Sujets et domaines ----------
const connusS = await deja('sujet');
const sujets = new Map();
for (const { texte } of (await c.query('select texte from sujets_a_empreinter()')).rows) {
  const k = cleSujet(texte); if (k.length < 2 || k.length > 120) continue;
  if (connusS.get(k) !== hash(k)) sujets.set(k, texte);
}
if (sujets.size) {
  const cles = [...sujets.keys()];
  const v = await empreintes(cles, 'sujet');
  await enregistrer('sujet', cles.map((k, i) => ({ cle: k, h: hash(k), v: v[i] })));
}
console.log(`sujets : ${sujets.size} calculés, ${connusS.size} déjà connus`);

// ---------- Événements à venir ----------
if (!process.argv.includes('--sujets')) {
  const connusE = await deja('evenement');
  // 15/12/2026 (culture, 062) : une œuvre sans résumé affiché prend son synopsis (texte_source, interne) pour l'empreinte,
  // seulement pour un événement culture-* (les autres sources gardent titre, résumé et étiquettes). Seul le vecteur sort.
  const ev = (await c.query(`select id, titre, case when source like 'culture-%' and coalesce(resume, '') = '' then left(coalesce(texte_source, ''), 600) else resume end resume,
      themes, source from evenements where not masque
      and (coalesce(date_fin, date_debut) >= current_date - 1 or (date_limite is not null and date_limite >= current_date - 1)) order by date_debut, id`)).rows;
  const aFaire = [];
  for (const e of ev) {
    // Les résumés de l'ancien agenda (rédigés par un modèle) ne servent pas au tri : pas plus à l'empreinte.
    const t = texteEvenement({ ...e, resume: e.source === 'ancien-agenda' ? '' : e.resume });
    if (connusE.get(e.id) !== hash(t)) aFaire.push({ cle: e.id, t, h: hash(t) });
  }
  let faits = 0;
  const t0 = Date.now();
  for (let i = 0; i < Math.min(aFaire.length, MAX) && Date.now() < FIN; i += 256) {
    const l = aFaire.slice(i, Math.min(i + 256, MAX));
    const v = await empreintes(l.map(x => x.t), 'evenement');
    await enregistrer('evenement', l.map((x, k) => ({ ...x, v: v[k] })));
    faits += l.length;
    if (faits % 1024 === 0) console.log(`  ${faits}/${aFaire.length} (${Math.round((Date.now() - t0) / faits)} ms par événement)`);
  }
  // Les empreintes d'événements passés depuis plus de 30 jours ou retirés de la base ne servent plus.
  // 28/12/2026 (audit F3) : la table des empreintes n'a pas de colonne espace, et la lecture d'evenements ne voit que l'espace
  // de la tâche (règles par ligne). L'ancien « delete … where not exists (select … from evenements) » aurait donc effacé,
  // pour ESPACE=var, les 19 439 empreintes des chercheurs (mesuré à blanc le 28/12). La purge passe par la base
  // (069_espace_obligatoire.sql, app.purger_empreintes_evenements), qui ne retire que les empreintes de l'espace de la tâche.
  const purge = (await c.query(`select to_regprocedure('app.purger_empreintes_evenements()') f`)).rows[0].f
    ? Number((await c.query('select app.purger_empreintes_evenements() n')).rows[0].n) : null;
  console.log(`événements : ${faits} calculés sur ${aFaire.length} à faire (${ev.length} à venir), `
    + (purge === null ? 'purge sautée (migration 069 absente)' : `${purge} anciens retirés`));
}
await c.end();
