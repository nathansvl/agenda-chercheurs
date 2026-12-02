// Référentiel des structures (P8-03, 02/12/2026) : laboratoires du RNSR (toutes les structures actives, pas seulement celles
// qui ont un site), principaux établissements du supérieur et organismes de tutelle, depuis les données ouvertes du
// ministère (data.enseignementsup-recherche.gouv.fr). Sans IA, sans clé. Rejouable : remplace les lignes par identifiant.
// Usage (propriétaire de la base) : node --env-file=.env.local collecte/structures.mjs [rnsr.json etabs.json]
import fs from 'node:fs';
import pg from 'pg';
const BASE = 'https://data.enseignementsup-recherche.gouv.fr/api/explore/v2.1/catalog/datasets/';
const RNSR = BASE + 'fr-esr-structures-recherche-publiques-actives/exports/json';
const ETABS = BASE + 'fr-esr-principaux-etablissements-enseignement-superieur/exports/json';
const UA = 'Mozilla/5.0 (compatible; agenda-recherche)';
const lire = async (f, url) => f && fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : (await fetch(url, { headers: { 'User-Agent': UA } })).json();
const [rnsr, etabs] = [await lire(process.argv[2], RNSR), await lire(process.argv[3], ETABS)];
const sans = s => String(s ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[’']/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
// « ST ETIENNE CEDEX 2 » -> « Saint-Etienne » ; « LYON CEDEX 07 » -> « Lyon ».
const ville = c => {
  let v = String(c ?? '').replace(/\s+cedex.*$/i, '').replace(/\s+\d+$/, '').trim();
  v = v.replace(/^ST(E)?\s+/i, (m, e) => e ? 'Sainte-' : 'Saint-');
  return v.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/\s+(De|Du|Des|La|Le|Les|Sur|En)\s+/g, m => m.toLowerCase());
};
const hote = u => { try { return new URL(/^https?:/i.test(u) ? u : 'http://' + u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
const lignes = new Map();
const poser = l => { l.cle = ' ' + sans([l.sigle, l.nom, l.ville, ...l.tutelles, ...l.numeros].join(' ')) + ' '; lignes.set(l.id, l); };
// Nom d'établissement sans sa forme juridique et sans ordre des mots (« Université Jean Monnet EPE » est « Université
// Jean Monnet », « Lyon 1 Université Claude Bernard » est « Université Claude Bernard Lyon 1 »).
const cleEtab = s => sans(s).split(' ').filter(m => m && !['epe', 'epscp', 'epst', 'epic'].includes(m)).sort().join(' ');
const organismes = new Map();
for (const x of rnsr) {
  const tut = (x.tutelles ?? []).slice(0, 6), sig = x.sigles_des_tutelles ?? [];
  poser({ id: 'rnsr:' + x.numero_national_de_structure, genre: 'labo', sigle: x.sigle ?? '', nom: String(x.libelle ?? '').trim(), ville: ville(x.commune),
    tutelles: tut, numeros: [x.numero_national_de_structure, ...new Set(x.label_numero ?? [])].filter(Boolean), domaines: x.domaine_scientifique ?? [],
    site: hote(String(x.site_web ?? '').trim().split(/\s+/)[0] ?? '') });
  tut.forEach((n, i) => { const k = cleEtab(n); if (k && !organismes.has(k)) organismes.set(k, { nom: n, sigle: sig[i] ?? '' }); });
}
const etabsNoms = new Set();
for (const x of etabs) {
  const nom = x.uo_lib_officiel || x.uo_lib; etabsNoms.add(cleEtab(x.uo_lib)); etabsNoms.add(cleEtab(x.uo_lib_officiel)); if (x.nom_court) etabsNoms.add(cleEtab(x.nom_court));
  poser({ id: 'uai:' + (x.uai ?? x.siren), genre: 'etab', sigle: x.sigle ?? '', nom, ville: ville(x.com_nom), tutelles: [], numeros: [x.uai].filter(Boolean),
    domaines: [], site: hote(String(x.url ?? '')) });
}
// Tutelles qui ne sont pas déjà parmi les établissements : organismes (CNRS, INSERM, INRAE…), écoles, autres universités.
for (const [k, o] of organismes) if (!etabsNoms.has(k)) poser({ id: 'org:' + k.replace(/ /g, '-').slice(0, 80), genre: 'organisme', sigle: o.sigle, nom: o.nom, ville: '', tutelles: [], numeros: [], domaines: [], site: '' });
const c = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED });
await c.connect();
const tout = [...lignes.values()];
for (let i = 0; i < tout.length; i += 500) {
  const b = tout.slice(i, i + 500);
  await c.query(`insert into app.structures (id, genre, sigle, nom, ville, tutelles, numeros, domaines, site, cle)
    select * from jsonb_to_recordset($1::jsonb) as x(id text, genre text, sigle text, nom text, ville text, tutelles text[], numeros text[], domaines text[], site text, cle text)
    on conflict (id) do update set genre = excluded.genre, sigle = excluded.sigle, nom = excluded.nom, ville = excluded.ville, tutelles = excluded.tutelles,
      numeros = excluded.numeros, domaines = excluded.domaines, site = excluded.site, cle = excluded.cle, maj_le = now()`, [JSON.stringify(b)]);
}
// Organismes devenus des doublons d'un établissement : retirés.
await c.query("delete from app.structures where id like 'org:%' and not (id = any($1))", [tout.filter(l => l.id.startsWith('org:')).map(l => l.id)]);
const n = (await c.query('select genre, count(*)::int n from app.structures group by 1 order by 1')).rows;
console.log(tout.length, 'lignes envoyées ;', n.map(r => `${r.genre} ${r.n}`).join(', '));
await c.end();
