// G2 (passe à l'aveugle C4, 25/12/2026, Z7-11) : « en changeant le temps de trajet plusieurs fois de suite, le réglage
// enregistré revient à une valeur précédente (30 min et 2 h au lieu de 1 h et 3 h affichés) ». Journaux de production du
// 24/12 (22:49) : quatre enregistrements à 3 s d'écart, puis un cinquième, 16 s plus tard depuis une page rouverte, qui
// remet 30 min. Le dernier choix doit gagner : un champ qu'une page n'a pas touché porte l'heure d'ouverture de la page, et
// la comparaison se fait champ par champ, sous le verrou de la ligne du profil.
//   npx tsx --env-file=.env.local tests/c4-profil-ordre.test.ts      (crée puis supprime le compte c4dqa-ordre-test)
//   npx tsx tests/c4-profil-ordre.test.ts --sans-base                (seulement les fonctions pures)
import './fixtures/espace-chercheurs.mjs';  // espace nommé (28/12/2026)
import { heuresChamps, retirerPerimes, groupeChamp } from '../src/lib/profil';

const ok = (c: unknown, m: string, d?: unknown) => { console.log(`${c ? 'OK ' : 'ÉCHEC'} ${m}${!c && d !== undefined ? ' : ' + JSON.stringify(d) : ''}`); if (!c) process.exitCode = 1; };
const fd = (o: Record<string, string | string[]>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) f.append(k, x); return f; };

// ------------------------------------------------------------------ fonctions pures
ok(groupeChamp('sans_tgv_present') === 'sans_tgv' && groupeChamp('labos_json') === 'labos' && groupeChamp('types_presents') === 'types' && groupeChamp('_seq') === null, 'groupes de champs');
{
  const h = heuresChamps(fd({ temps_max: '60', transport: 'train', _seq: '3000', _vu: '1000', _changes: 'transport' }));
  ok(h.get('transport') === 3000 && h.get('temps_max') === 1000, 'champ changé = heure de l\'envoi, champ intact = heure d\'ouverture', [...h]);
  const h2 = heuresChamps(fd({ temps_max: '60', transport: 'train', _seq: '3000' }));
  ok(h2.get('transport') === 3000 && h2.get('temps_max') === 3000, 'page d\'une version antérieure (sans _changes) : tout à l\'heure de l\'envoi');
  const g = retirerPerimes(fd({ temps_max: '120', transport: 'voiture', _seq: '3000', _vu: '1000', _changes: 'transport' }), h, { 'c:temps_max': 2000 });
  ok(g && !g.has('temps_max') && g.get('transport') === 'voiture', 'le temps écrit à 2000 par une autre page n\'est pas réécrit par une page ouverte à 1000');
  ok(retirerPerimes(fd({ temps_max: '30', _seq: '4000', _changes: 'temps_max', _vu: '100' }), heuresChamps(fd({ temps_max: '30', _seq: '4000', _changes: 'temps_max', _vu: '100' })), { 'c:temps_max': 5000 }) === null, 'envoi plus ancien que le dernier écrit : rien à écrire');
}

if (process.argv.includes('--sans-base')) process.exit();

// ------------------------------------------------------------------ avec la base (compte de test créé puis supprimé)
const pg = (await import('pg')).default;
const { enregistrerProfil, profilDe } = await import('../src/lib/profil');
const ID = 'c4dqa-ordre-test', EMAIL = 'c4d-ordre-test@exemple.org';
const url = (r: string) => `postgresql://${r}:${encodeURIComponent(process.env[r.toUpperCase() + '_MDP'] ?? '')}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full`;
const a = new pg.Client({ connectionString: url('role_auth') }), p = new pg.Client({ connectionString: url('role_app') });
await a.connect(); await p.connect();
async function supprimer() {
  if (!ID.startsWith('c4dqa-')) throw new Error('identifiant inattendu');
  await p.query('begin'); await p.query("select set_config('app.user_id',$1,true), set_config('app.espace', 'chercheurs', true)", [ID]);
  for (const t of ['usage', 'mots_cles', 'personnes', 'classements', 'classements_demandes', 'profils']) await p.query(`delete from ${t} where user_id = $1`, [ID]);
  await p.query('commit');
  await a.query('delete from "user" where id = $1', [ID]);
}
try {
  await supprimer();
  await a.query(`insert into "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") values ($1, '', $2, true, now(), now())`, [ID, EMAIL]);
  await p.query('begin'); await p.query("select set_config('app.user_id',$1,true), set_config('app.espace', 'chercheurs', true)", [ID]);
  await p.query(`insert into profils (user_id, langue, discipline, depart_libelle, depart_lat, depart_lon, transport, temps_max_min, temps_exception_min, curiosite, onboarding_fini)
    values ($1, 'fr', 'Informatique', 'Paris', 48.86, 2.35, 'train', 120, 120, 1, true)`, [ID]);
  await p.query('commit');
  const t0 = Date.now();
  const trajet = (temps: string, exc: string, transport: string, seq: number, vu: number, changes: string) =>
    fd({ transport, temps_max: temps, temps_exception: exc, sans_tgv_present: '1', _seq: String(seq), _vu: String(vu), _changes: changes });

  // 1. Clics rapides arrivés dans le désordre : le dernier clic gagne.
  await enregistrerProfil(ID, trajet('60', '180', 'train', t0 + 300, t0, 'temps_max,temps_exception'), { fini: true });
  await enregistrerProfil(ID, trajet('30', '120', 'train', t0 + 100, t0, 'temps_max'), { fini: true });
  let q = await profilDe(ID);
  ok(q?.temps_max_min === 60 && q?.temps_exception_min === 180, '1 h et 3 h choisis en dernier restent après un envoi plus ancien arrivé après', [q?.temps_max_min, q?.temps_exception_min]);

  // 2. Le cas de la passe : une page ouverte avant ces clics (30 min et 2 h à l'écran) change autre chose.
  await enregistrerProfil(ID, trajet('30', '120', 'voiture', t0 + 600, t0 - 5000, 'transport'), { fini: true });
  q = await profilDe(ID);
  ok(q?.temps_max_min === 60 && q?.temps_exception_min === 180 && q?.transport === 'voiture', 'une page restée ouverte avec 30 min ne remet pas 30 min ; son changement de transport passe', [q?.temps_max_min, q?.temps_exception_min, q?.transport]);

  // 3. Envois concurrents (deux requêtes qui se croisent) : l'ordre d'arrivée ne compte pas, le plus récent gagne.
  await Promise.all([
    enregistrerProfil(ID, trajet('300', '300', 'voiture', t0 + 900, t0, 'temps_max,temps_exception'), { fini: true }),
    enregistrerProfil(ID, trajet('180', '240', 'voiture', t0 + 800, t0, 'temps_max,temps_exception'), { fini: true }),
  ]);
  q = await profilDe(ID);
  ok(q?.temps_max_min === 300 && q?.temps_exception_min === 300, 'deux envois simultanés : le plus récent gagne', [q?.temps_max_min, q?.temps_exception_min]);

  // 4. Une autre rubrique (jour du mail) enregistrée avec une copie lue avant : le trajet n'est pas réécrit.
  await enregistrerProfil(ID, fd({ jour_mail: '3', recevoir_mail: 'oui', _seq: String(t0 + 1000), _vu: String(t0 + 950), _changes: 'jour_mail' }), { fini: true });
  q = await profilDe(ID);
  ok(q?.temps_max_min === 300 && q?.jour_mail === 3, 'la rubrique du mail ne touche pas au trajet', [q?.temps_max_min, q?.jour_mail]);

  // 5. Une page d'une version antérieure (sans _changes) garde l'ordre par heure d'envoi.
  await enregistrerProfil(ID, fd({ transport: 'train', temps_max: '60', temps_exception: '60', _seq: String(t0 + 2000) }), { fini: true });
  await enregistrerProfil(ID, fd({ transport: 'train', temps_max: '30', temps_exception: '60', _seq: String(t0 + 1500) }), { fini: true });
  q = await profilDe(ID);
  ok(q?.temps_max_min === 60, 'version antérieure de la page : l\'envoi plus ancien n\'écrit rien', q?.temps_max_min);
} finally {
  await supprimer();
  await a.end(); await p.end();
  const { pool } = await import('../src/lib/db');
  for (const r of ['role_app', 'role_auth']) { try { await (pool as any)(r).end(); } catch { /* pool déjà fermé */ } }
}
