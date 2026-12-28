// Situe les événements « lieu à préciser » dont la ville est écrite dans le titre ou le résumé (test en personas du
// 29/11/2026 : Caen, Mulhouse, Melle entraient dans l'agenda de Saint-Étienne faute de lieu). Liste officielle des communes
// (geo.api.gouv.fr, Licence ouverte), villes de 15 000 habitants et plus, nom repéré avec sa majuscule et en mot entier.
// Rien n'est inventé : sans ville nommée, l'événement reste « lieu à préciser ». Gratuit, sans IA.
//   node collecte/localiser.mjs [--essai]
import pg from 'pg';
import { poserEspace } from './espace-tache.mjs';
const essai = process.argv.includes('--essai');
const r = await fetch('https://geo.api.gouv.fr/communes?fields=nom,centre,population,codeDepartement&format=json', { headers: { 'User-Agent': 'aux-aguets/1.0' } });
const communes = (await r.json()).filter(x => x.population >= 15000 && x.centre);
// Noms trop ambigus dans un texte (mots courants, prénoms, noms d'autres pays) : jamais retenus seuls.
const AMBIGUS = new Set(['Tours', 'Orange', 'Sens', 'Vienne', 'Nice', 'Grasse', 'Bastia', 'Lens', 'Meaux', 'Marcq-en-Barœul', 'Agde', 'Gap', 'Laval', 'Montréal', 'Salon-de-Provence', 'Dole', 'Vertou', 'Bron', 'Rosny-sous-Bois', 'Valence', 'Cholet']);
const parNom = new Map();
// Passe 3 (01/12/2026, P3-17) : à nom égal, la métropole passe devant l'outre-mer (« Saint-Denis » désignait La Réunion,
// plus peuplée que Saint-Denis en Seine-Saint-Denis) ; l'outre-mer n'est retenu que s'il est seul à porter ce nom.
const outreMer = x => String(x.codeDepartement ?? '').startsWith('97');
for (const x of communes) if (!AMBIGUS.has(x.nom)) { const y = parNom.get(x.nom); if (!y || (outreMer(y) && !outreMer(x)) || (outreMer(y) === outreMer(x) && y.population < x.population)) parNom.set(x.nom, x); }
const noms = [...parNom.keys()].sort((a, b) => b.length - a.length);
const echap = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const motif = new RegExp(`(?<![\\p{L}-])(${noms.map(echap).join('|')})(?![\\p{L}-])`, 'u');
const c = new pg.Client({ connectionString: `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect(); await poserEspace(c);
const evts = (await c.query(`select id, titre, resume, lieu from app.evenements where not masque and lat is null and not en_ligne and coalesce(ville, '') = ''
  and type not in ('appel', 'financement') and coalesce(pays, 'FR') = 'FR' and coalesce(date_fin, date_debut) >= current_date`)).rows;
let n = 0;
for (const e of evts) {
  // Dans le résumé, une ville citée après « Université » ou « Paris » (affiliations) ne dit pas où a lieu l'événement.
  let m = `${e.lieu ?? ''} ${e.titre}`.match(motif);
  if (!m) {
    const res = (e.resume ?? '').match(motif);
    const avant = res ? (e.resume ?? '').slice(Math.max(0, res.index - 25), res.index) : '';
    if (res && res[1] !== 'Paris' && !/(universit[ée]|university|sorbonne|campus)\s*(de|of|d['’])?\s*$/i.test(avant)) m = res;
  }
  if (!m) continue;
  const x = parNom.get(m[1]);
  const [lon, lat] = x.centre.coordinates;
  console.log(`${x.nom.padEnd(18)} ${e.titre.slice(0, 70)}`);
  if (!essai) await c.query('update app.evenements set ville = $2, lat = $3, lon = $4 where id = $1 and lat is null', [e.id, x.nom, Math.round(lat * 100) / 100, Math.round(lon * 100) / 100]);
  n++;
}
console.log(`${n} événements situés sur ${evts.length} sans lieu${essai ? ' (essai, rien écrit)' : ''}.`);
await c.end();
