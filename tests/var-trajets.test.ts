// Trajets, profil et filtres de l'espace Var (09/12/2026). Sans réseau ni base : la matrice des trajets
// (src/data/var-trajets.json) et l'instantané du Var (instantane/agenda-var.bin.gz, s'il est présent).
//  1. trajets : depuis La Seyne-sur-Mer et Le Lavandou, le temps est lu dans la matrice OSRM, pas estimé ;
//     le Lavandou est loin de Toulon (les Maures), la Seyne en est proche ; repli « environ » hors matrice ;
//  2. communes : saisie libre (accents, code postal, code INSEE, préfixe unique) ;
//  3. profil : cookie nettoyé (valeurs inconnues écartées), formulaire des réglages (intérêts, passions, enfants, âges) ;
//  4. filtres : seulement pour les enfants, gratuit (plus de filtre de trajet ni d'envies depuis les retours R1 à R3b) ;
//  5. sorties depuis une autre commune : trajets comptés depuis cette commune, aucune sortie cachée pour son trajet.
// Lancer : npx tsx tests/var-trajets.test.ts   (code de sortie 1 au moindre écart)
import fs from 'node:fs';
import { COMMUNES, HYERES, communeDuNom, communeDe, trajetDepuis, depuisNom } from '../src/lib/var-trajets';
import { nettoyer, depuisFormulaire, departDuTexte, DEFAUT } from '../src/lib/var-profil';
import { passeProfil, contenuSemaine } from '../src/lib/var-mail-semaine';
import { sortiesVar, trajetLong, duJour, type SortieVue } from '../src/lib/var-sorties';
import { departDeCommune } from '../src/lib/var-trajets';

let echecs = 0;
const ok = (cond: unknown, quoi: string) => { if (!cond) echecs++; console.log((cond ? 'ok    ' : 'ÉCHEC ') + quoi); };

const SEYNE = '83126', LAVANDOU = '83070', TOULON = '83137';
const TOULON_CENTRE = { lat: 43.124, lon: 5.928 };   // place de la Liberté
const LAVANDOU_PORT = { lat: 43.138, lon: 6.369 };

// 1. Trajets
const matrice = JSON.parse(fs.readFileSync('src/data/var-trajets.json', 'utf8'));
const lieux = Object.keys(matrice.lieux);
ok(COMMUNES.length === 153, `153 communes du Var (${COMMUNES.length})`);
ok(matrice.communes.length === COMMUNES.length, 'la matrice couvre toutes les communes');
const vides = lieux.reduce((n, k) => n + matrice.lieux[k].filter((v: number | null) => v == null).length, 0);
ok(vides === 0, `aucune case vide dans la matrice (${vides})`);

// Les lieux réels de la matrice les plus proches des deux points de test
const proche = (p: { lat: number; lon: number }) => lieux.map(k => { const [a, b] = k.split(',').map(Number); return { k, a, b, d: Math.hypot(a - p.lat, b - p.lon) }; }).sort((x, y) => x.d - y.d)[0];
const lt = proche(TOULON_CENTRE), ll = proche(LAVANDOU_PORT);
const seyneToulon = trajetDepuis(SEYNE, lt.a, lt.b);
const lavToulon = trajetDepuis(LAVANDOU, lt.a, lt.b);
const lavLav = trajetDepuis(LAVANDOU, ll.a, ll.b);
const seyneLav = trajetDepuis(SEYNE, ll.a, ll.b);
ok(seyneToulon && !seyneToulon.estime && seyneToulon.min <= 20, `La Seyne vers Toulon : ${seyneToulon?.min} min, lu dans la matrice`);
ok(lavToulon && !lavToulon.estime && lavToulon.min >= seyneToulon!.min + 25, `Le Lavandou vers Toulon : ${lavToulon?.min} min (Maures), lu dans la matrice`);
ok(lavLav && lavLav.min <= 10, `Le Lavandou vers Le Lavandou : ${lavLav?.min} min`);
ok(seyneLav && !seyneLav.estime && seyneLav.min >= 45, `La Seyne vers Le Lavandou : ${seyneLav?.min} min, lu dans la matrice`);
const hors = trajetDepuis(SEYNE, 43.30, 5.40);   // Marseille, hors matrice
ok(hors && hors.estime && hors.min > 30, `hors matrice : estimation marquée (${hors?.min} min)`);
ok(trajetDepuis(SEYNE, null, null) === null, 'sans coordonnées : pas de trajet');
ok(depuisNom('Le Lavandou') === 'du Lavandou' && depuisNom('La Seyne-sur-Mer') === 'de La Seyne' && depuisNom('Hyères') === "d'Hyères", 'prépositions (du Lavandou, de La Seyne, d\'Hyères)');
const tl = trajetLong({ ville: 'Toulon', trajet: lavToulon!.min, trajetEstime: false }, LAVANDOU);
ok(tl.includes('du Lavandou') && !tl.includes('environ'), `phrase de trajet : « ${tl} »`);
ok(trajetLong({ ville: 'Marseille', trajet: 50, trajetEstime: true }, SEYNE).includes('environ'), 'trajet estimé dit « environ »');
ok(trajetLong({ ville: 'La Seyne-sur-Mer', trajet: 5 }, SEYNE) === 'dans votre commune', 'même commune : « dans votre commune »');

// 2. Communes
ok(communeDuNom('la seyne')?.code === SEYNE, '« la seyne » trouve La Seyne-sur-Mer');
ok(communeDuNom('HYERES')?.code === HYERES, '« HYERES » sans accent trouve Hyères');
ok(communeDuNom('83980')?.code === LAVANDOU, 'code postal 83980 : Le Lavandou');
ok(communeDuNom('83137')?.code === TOULON, 'code INSEE 83137 : Toulon');
ok(communeDuNom('Paris') === null, 'commune hors du Var refusée');
ok(communeDe('99999').code === HYERES, 'code inconnu : Hyères par défaut');

// 3. Profil
const p1 = nettoyer({ commune: '99999', trajet: 999, jours: [6, 9, 'xx'], enfants: 'oui', interets: ['<script>', 'musique', 'musique.jazz.manouche', 'zz.zz'], passions: ['kitesurf', '<b>', 'Kitesurf'] });
ok(p1.commune === HYERES && !('trajet' in p1), 'cookie abîmé : commune par défaut, plus de durée de trajet');
ok(p1.jours.join() === '6' && p1.enfants === null, 'valeurs inconnues écartées (enfants « oui » en texte : sans réponse)');
ok(p1.interets.join() === 'musique,musique.jazz.manouche', `intérêts : seulement les codes de la taxonomie (${p1.interets.join()})`);
ok(p1.passions.join() === 'kitesurf', `passions : doublons et balises retirés (${p1.passions.join()})`);
const beaucoup = nettoyer({ interets: Array.from({ length: 40 }, (_, i) => ['musique', 'nature', 'sport', 'arts', 'pro', 'mer', 'jeux', 'cinema'][i % 8]), passions: Array.from({ length: 15 }, (_, i) => 'passion ' + i) });
ok(beaucoup.passions.length === 15, 'quinze passions gardées (plus de limite à 8)');
const f = new FormData();
f.set('jours-envoyes', '1'); f.append('jours', '6'); f.append('jours', '0');
f.set('interets-envoyes', '1'); f.append('interets', 'musique.jazz'); f.append('interets', 'pro.salons');
f.set('passions-envoyees', '1'); f.append('passions', 'poterie'); f.set('passion_texte', 'kite, échecs');
f.set('enfants', 'oui'); f.set('ages-envoyes', '1'); f.append('ages', '4-7'); f.set('gratuit', '1');
const p2 = depuisFormulaire(f, DEFAUT);
ok(p2.enfants === true && p2.ages.join() === '4-7' && p2.gratuit, 'réglages : enfants (oui), âges, gratuit');
ok(p2.interets.join() === 'musique.jazz,pro.salons' && p2.passions.join() === 'poterie,kite,échecs', 'réglages : intérêts et passions');
ok(p2.jours.join() === '0,6', 'réglages : samedi et dimanche cochés');
// Rebouillon est à cheval sur Ampus et Châteaudouble : depuis l'ajout d'OpenStreetMap (09/12/2026), le hameau est
// rattaché à la commune de son point OSM (Châteaudouble), le doublon BAN à 250 m (Ampus) est écarté.
const borrels = departDuTexte('Rebouillon, Châteaudouble');
ok(borrels?.genre === 'l' && borrels.nom === 'Rebouillon' && borrels.commune === 'Châteaudouble', `lieu-dit : ${borrels?.nom}, ${borrels?.commune}`);
ok(departDuTexte('Hyères (83400)')?.code === HYERES, 'commune choisie dans la liste : Hyères (83400)');
ok(departDuTexte('zzzz') === null, 'texte inconnu refusé');

// 4. Filtres
const s = (x: Partial<SortieVue>) => ({ enfants: false, gratuit: null, trajet: 30, familles: ['concert'], ...x }) as SortieVue;
const tout = { seulEnfants: false, gratuit: false };
ok(passeProfil({ ...tout, seulEnfants: true })(s({ enfants: true })) && !passeProfil({ ...tout, seulEnfants: true })(s({})), 'filtre « seulement pour les enfants »');
ok(passeProfil({ ...tout, gratuit: true })(s({ gratuit: true })) && !passeProfil({ ...tout, gratuit: true })(s({ gratuit: null })), 'filtre « gratuit » (prix inconnu écarté)');
ok(passeProfil(tout)(s({ trajet: 75 })), 'aucun filtre de trajet : une sortie à 75 min passe');

// 5. Sorties réelles (instantané du Var)
// LOG18 (revue du 14/12/2026) : un instantané présent mais sans sortie à venir (ESSAI_JOUR trop tard) saute au lieu d'échouer.
const h = sortiesVar(31, HYERES);
if (!h.liste.length) console.log("saut  aucune sortie dans l'instantané local du Var : contrôles sur données réelles non testés");
else {
  const l = sortiesVar(31, LAVANDOU), sy = sortiesVar(31, SEYNE);
  ok(h.liste.length > 100, `sorties depuis Hyères : ${h.liste.length}`);
  ok(l.liste.length >= h.liste.length - 5 && sy.liste.length >= h.liste.length - 5, `aucune sortie cachée pour son trajet (Hyères ${h.liste.length}, Lavandou ${l.liste.length}, La Seyne ${sy.liste.length})`);
  const toulonL = l.liste.find(x => x.ville === 'Toulon'), toulonS = sy.liste.find(x => x.ville === 'Toulon');
  ok(!toulonS || toulonS.trajet! <= 20, `Toulon depuis La Seyne : ${toulonS?.trajet ?? 'absent'} min`);
  ok(!toulonL || toulonL.trajet! >= 35, `Toulon depuis Le Lavandou : ${toulonL?.trajet ?? 'absent'} min`);
  const lavLocal = l.liste.filter(x => x.ville === 'Le Lavandou' || x.ville === 'Bormes-les-Mimosas');
  ok(lavLocal.every(x => x.trajet != null && x.trajet <= 15), `sorties du Lavandou et de Bormes à moins de 15 min (${lavLocal.length})`);
  ok(l.liste.some((x, i) => x.trajet !== h.liste[i]?.trajet), 'les trajets changent avec la commune');
  const j = h.jour; const jx = duJour(h.liste, j);
  ok(jx.every(x => x.jours.includes(j)), 'filtre jour : seulement les sorties de ce jour');
  const c = contenuSemaine({ ...DEFAUT, depart: departDeCommune(COMMUNES.find(x => x.code === LAVANDOU)!), commune: LAVANDOU, interets: ['musique'], fait: true });
  // 10/12/2026 (P4) : le coup de cœur est pris parmi les sorties « pour vous » (une raison affichée), s'il y en a.
  ok(!c.phare || c.phare.score.pourquoi.length > 0 || !c.tout.some(x => x.score.pourquoi.length > 0), `mail : coup de cœur « pour vous » (${c.phare?.titre} : ${c.phare?.score.pourquoi.join(', ')})`);
  const g = contenuSemaine({ ...DEFAUT, fait: true });
  ok(!g.trie && (!g.phare || g.phare.score.pourquoi.length === 0), 'mail sans centre d\'intérêt : programme général, sans « pourquoi »');
}

console.log(echecs ? `\n${echecs} ÉCHEC(S)` : '\nTout est bon.');
process.exit(echecs ? 1 : 0);
