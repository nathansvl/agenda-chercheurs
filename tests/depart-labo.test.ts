// Départ par défaut tiré du laboratoire (11/12/2026, décision de Nathan). Mesuré le 10/12 : un professeur de droit sans
// départ mais avec un laboratoire à Malakoff voyait Chișinău, Rome et Buenos Aires mêlés à Paris dans son agenda.
// Trois cas : sans départ avec labo (Malakoff), sans départ sans labo (comportement d'avant, aucune limite), départ choisi
// (inchangé, même avec un labo ailleurs). Puis le tri réel sur l'instantané s'il est là (sans base : client factice).
// Usage : npx tsx tests/depart-labo.test.ts   (code 1 au moindre écart ; la Base adresse est interrogée une fois)
import './fixtures/espace-chercheurs.mjs';  // espace nommé (28/12/2026)
import { avecDepartLabo, departChoisi, profilVide, type Profil } from '../src/lib/profil';
import { labosDe, localiserLabo, laboDeDepart, type Labo } from '../src/lib/labo';
import { instantane } from '../src/lib/instantane';
import { chargerDonnees, classer, construireSujet, domainesDe, dansLaListe } from '../src/lib/tri';
import { distanceKm } from '../src/lib/lieux';

let echecs = 0;
const verifier = (ok: boolean, nom: string, detail = '') => { if (!ok) echecs++; console.log((ok ? 'ok    ' : 'ÉCHEC ') + nom + (detail ? ' : ' + detail : '')); };

const CMH: Labo = { libelle: 'CMH, CENTRE MAURICE HAURIOU POUR LA RECHERCHE EN DROIT PUBLIC (Malakoff)', id: 'rnsr:test', genre: 'labo', sigle: 'CMH',
  nom: 'CENTRE MAURICE HAURIOU POUR LA RECHERCHE EN DROIT PUBLIC', ville: 'Malakoff' };
const base = (x: Partial<Profil>): Profil => ({ ...profilVide('test-depart-labo'), discipline: 'droit public', mots: ['droit constitutionnel'], onboarding_fini: true, ...x });

// 1. Localisation de la commune du labo (Base adresse), puis lecture telle qu'en base (labosDe garde les coordonnées).
const loc = await localiserLabo([CMH], 4000);
const l0 = loc.labos[0];
verifier(loc.change && l0.lat != null && Math.abs(l0.lat - 48.82) < 0.03 && Math.abs(l0.lon! - 2.3) < 0.03, 'commune du labo localisée', JSON.stringify({ lat: l0.lat, lon: l0.lon, commune: l0.commune }));
const relu = labosDe(JSON.parse(JSON.stringify(loc.labos)));
verifier(relu[0].lat === l0.lat && relu[0].lon === l0.lon && relu[0].commune === l0.commune, 'coordonnées gardées à la relecture du profil');
verifier(labosDe([{ libelle: 'Labo libre', lat: 'x', lon: 3 }])[0].lat === undefined, 'coordonnées invalides ignorées');
verifier((await localiserLabo(loc.labos)).change === false, 'labo déjà localisé : rien à chercher');
verifier((await localiserLabo([{ libelle: 'Mon équipe' }])).change === false, 'labo sans ville : rien à chercher');
verifier(laboDeDepart([{ libelle: 'Saisie libre' }, CMH]) === CMH, 'plusieurs labos : le premier dont la ville est connue');

// 2. Les trois profils.
const sansDepartAvecLabo = avecDepartLabo(base({ labos: loc.labos }));
verifier(sansDepartAvecLabo.depart_origine === 'labo' && sansDepartAvecLabo.depart_lat === l0.lat && sansDepartAvecLabo.depart_libelle === 'Malakoff',
  'sans départ, avec labo : départ = Malakoff, origine labo', `${sansDepartAvecLabo.depart_libelle} ${sansDepartAvecLabo.depart_lat},${sansDepartAvecLabo.depart_lon}`);
verifier(!departChoisi(sansDepartAvecLabo), 'ce départ ne compte pas comme choisi');
const sansRien = base({ labos: [] });
verifier(avecDepartLabo(sansRien) === sansRien && sansRien.depart_lat == null, 'sans départ, sans labo : inchangé (aucun départ)');
const laboSansCoord = base({ labos: [CMH] });
verifier(avecDepartLabo(laboSansCoord).depart_lat == null, 'labo pas encore localisé : comportement actuel');
const choisi = base({ depart_libelle: 'Saint-Étienne', depart_lat: 45.43, depart_lon: 4.39, labos: loc.labos });
const choisiApres = avecDepartLabo(choisi);
verifier(choisiApres === choisi && choisiApres.depart_libelle === 'Saint-Étienne' && !choisiApres.depart_origine && departChoisi(choisiApres),
  'départ choisi : inchangé, même avec un labo ailleurs');

// 3. Tri réel sur l'instantané (si présent) : avec la ville du labo, plus aucun événement à plus de 1 500 km dans la liste.
const inst = instantane();
if (!inst) console.log('(instantané absent : tri réel non vérifié)');
else {
  const client: any = { query: async () => ({ rows: [] }) };   // aucune lecture de base : avis, ponts et trains vides
  const sujets = [construireSujet('droit constitutionnel'), construireSujet('droit administratif'), ...domainesDe('droit public', ['droit constitutionnel', 'droit administratif'])];
  const MALAKOFF = { lat: l0.lat!, lon: l0.lon! };
  const lointains = (p: Profil, liste: ReturnType<typeof classer>) => liste.filter(e => dansLaListe(e) && !e.en_ligne && e.lat != null && e.lon != null
    && distanceKm(MALAKOFF, { lat: e.lat!, lon: e.lon! }) > 1500);
  const mesurer = async (nom: string, p: Profil) => {
    const d = await chargerDonnees(client, p);
    const liste = classer(d, p, sujets);
    const loin = lointains(p, liste);
    console.log(`       ${nom} : ${liste.filter(dansLaListe).length} dans la liste, ${loin.length} à plus de 1 500 km (${loin.slice(0, 4).map(e => e.ville || e.lieu).join(', ')})`);
    return { liste, loin };
  };
  const a = await mesurer('sans départ, sans labo', sansRien);
  const b = await mesurer('sans départ, labo à Malakoff', sansDepartAvecLabo);
  const c = await mesurer('départ choisi Saint-Étienne', choisiApres);
  verifier(a.loin.length > 0, 'sans départ ni labo : aucune limite de distance (comportement d\'avant)', `${a.loin.length} lointains`);
  verifier(b.loin.length === 0, 'labo à Malakoff : plus aucun lointain dans la liste', `${b.loin.length} lointains`);
  const horsLimite = b.liste.filter(e => dansLaListe(e) && e.zone === 'proche' && !e.en_ligne && e.visio !== true && e.minutes != null && (e.minutesMax ?? e.minutes) > sansDepartAvecLabo.temps_exception_min);
  verifier(horsLimite.length === 0, 'labo à Malakoff : trajets calculés depuis Malakoff, dans la limite',
    horsLimite.slice(0, 3).map(e => `${e.ville} ${e.minutes}-${e.minutesMax} ${e.type} visio=${e.visio}`).join(' ; '));
  const st = { lat: 45.43, lon: 4.39 };
  verifier(c.liste.filter(e => dansLaListe(e) && e.zone === 'proche' && !e.en_ligne && e.lat != null).every(e => distanceKm(st, { lat: e.lat!, lon: e.lon! }) < 700),
    'départ choisi : la liste reste centrée sur Saint-Étienne');
}
process.exit(echecs ? 1 : 0);
