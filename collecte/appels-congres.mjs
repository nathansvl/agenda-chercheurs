// LOG08 (revue du 14/12/2026) : la fiche « appel » tirée d'un congrès (D20, collecte/appel-du-congres.mjs) ne naissait
// que pour les congrès présents dans le fichier importé ; un congrès déjà en base n'y revient jamais (les collecteurs sautent
// les identifiants connus), donc son appel n'était jamais créé (69 congrès à venir sur 147 le 14/12, dont l'AFSE).
// Ce script, lancé chaque jour par la collecte avec le rôle role_collecte, relit les congrès à venir dont la date limite
// n'est pas passée et qui n'ont pas encore d'appel (même lien, même date limite), et écrit les fiches tirées dans un
// fichier au format de la collecte. L'import se fait ensuite par importer-json.mjs, avec ses contrôles et son
// dédoublonnage (un vrai appel déjà connu, même date limite et titre proche, l'emporte).
//   node collecte/appels-congres.mjs appels-congres.json           (écrit les fiches à importer)
//   node collecte/appels-congres.mjs --etiquettes                  (après l'import : reprend les étiquettes du congrès)
import pg from 'pg';
import fs from 'node:fs';
import { appelDuCongres } from './appel-du-congres.mjs';
import { poserEspace } from './espace-tache.mjs';

const c = new pg.Client({ connectionString: `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect();
// 28/12/2026 : ESPACE obligatoire (collecte/espace-tache.mjs).
const ESPACE = await poserEspace(c);
const jour = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date());
// pg rend une colonne date en minuit local : on la relit en composantes locales (jamais en UTC, qui recule d'un jour à Paris).
const deux = (n) => String(n).padStart(2, '0');
const iso = (d) => (d instanceof Date ? `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}` : d ? String(d).slice(0, 10) : '');

if (process.argv.includes('--etiquettes')) {
  // Un appel tiré sans étiquettes prend celles de son congrès (même lien, même date limite) : l'étiquetage par l'API ne
  // repaie pas un texte déjà étiqueté.
  const r = await c.query(`update app.evenements a set etiquettes = x.etiquettes
      from app.evenements x
      where a.type = 'appel' and a.id ~ '(^appel-|-appel($|-))' and cardinality(a.etiquettes) = 0 and cardinality(x.etiquettes) > 0
        and x.type <> 'appel' and x.lien = a.lien and x.date_limite = a.date_limite`);
  console.log(`${r.rowCount} appels tirés ont repris les étiquettes de leur congrès.`);
  await c.end();
  process.exit(0);
}

const sortie = process.argv[2];
if (!sortie) { console.error('usage : node collecte/appels-congres.mjs fichier.json | --etiquettes'); process.exit(1); }
const { rows } = await c.query(`select x.* from app.evenements x
  where not x.masque and x.type in ('colloque', 'ecole', 'atelier', 'conference', 'rencontre', 'seminaire')
    and x.date_limite >= $1::date and x.date_limite < x.date_debut
    and not exists (select 1 from app.evenements a where a.type = 'appel' and a.date_limite = x.date_limite and a.lien = x.lien)`, [jour]);
const appels = [];
for (const x of rows) {
  const e = { id: x.id, titre: x.titre, date: iso(x.date_debut), date_fin: iso(x.date_fin), date_limite: iso(x.date_limite), lieu: x.lieu, ville: x.ville,
    pays: x.pays, lat: x.lat, lon: x.lon, en_ligne: x.en_ligne, resume: x.resume, langue: x.langue, themes: x.themes, disciplines: x.disciplines,
    etiquettes: x.etiquettes, acces: x.acces, lien: x.lien, source: x.source, source_url: x.source_url ?? '', verifie_le: iso(x.verifie_le) };
  const a = appelDuCongres(e, x.type, jour);
  if (!a) continue;
  delete a.etiquettes;
  // L'identifiant du congrès porte déjà son suffixe : la fiche tirée garde « -appel » à la fin, sans nouveau suffixe
  // (importer-json n'en ajoute qu'aux identifiants inventés par l'IA, qui commencent par une date).
  appels.push({ ...a, id: /^\d{4}-\d{2}-\d{2}-/.test(x.id) ? `appel-${x.id}` : a.id, _congres: x.titre });
}
fs.writeFileSync(sortie, JSON.stringify(appels, null, 1));
console.log(`${rows.length} congrès sans appel relus, ${appels.length} appels à importer (${sortie}).`);
await c.end();
