// Trajets, profil et filtres de l'espace Var (09/12/2026). Sans réseau ni base : la matrice des trajets
// (src/data/var-trajets.json) et l'instantané du Var (instantane/agenda-var.bin.gz, s'il est présent).
//  1. trajets : depuis La Seyne-sur-Mer et Le Lavandou, le temps est lu dans la matrice OSRM, pas estimé ;
//     le Lavandou est loin de Toulon (les Maures), la Seyne en est proche ; repli « environ » hors matrice ;
//  2. communes : saisie libre (accents, code postal, code INSEE, préfixe unique) ;
//  3. profil : cookie nettoyé (valeurs inconnues écartées), formulaire des réglages ;
//  4. filtres : enfants, gratuit, durée de trajet, envies, jour ;
//  5. sorties depuis une autre commune : aucune au-delà de 60 min, trajets comptés depuis cette commune.
// Lancer : npx tsx tests/var-trajets.test.ts   (code de sortie 1 au moindre écart)
import fs from 'node:fs';
import { COMMUNES, HYERES, communeDuNom, communeDe, trajetDepuis, depuisNom } from '../src/lib/var-trajets';
import { nettoyer, depuisFormulaire, DEFAUT } from '../src/lib/var-profil';
import { passeProfil, contenuSemaine } from '../src/lib/var-mail-semaine';
import { sortiesVar, trajetLong, duJour, familles, type SortieVue } from '../src/lib/var-sorties';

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
const p1 = nettoyer({ commune: '99999', trajet: 999, jours: [6, 9, 'xx'], enfants: 'oui', familles: ['<script>'] });
ok(p1.commune === HYERES && p1.trajet === 60, 'cookie abîmé : commune et trajet par défaut');
ok(p1.jours.join() === '6' && p1.enfants === false && p1.familles.length === 0, 'valeurs inconnues écartées');
const f = new FormData();
f.set('commune', LAVANDOU); f.set('trajet', '45'); f.set('jours-envoyes', '1'); f.append('jours', '6'); f.append('jours', '0');
f.set('familles-envoyees', '1'); f.set('enfants', '1'); f.set('gratuit', '1');
const p2 = depuisFormulaire(f, DEFAUT);
ok(p2.commune === LAVANDOU && p2.trajet === 45 && p2.enfants && p2.gratuit, 'réglages : commune, trajet, enfants, gratuit');
ok(p2.jours.join() === '0,6', 'réglages : samedi et dimanche cochés');

// 4. Filtres
const s = (x: Partial<SortieVue>) => ({ enfants: false, gratuit: null, trajet: 30, familles: ['concert'], ...x }) as SortieVue;
const tout = { enfants: false, gratuit: false, trajet: 60, familles: [] as string[] };
const F1 = familles().find(x => x.code !== 'enfants')!.code;
ok(passeProfil({ ...tout, enfants: true })(s({ enfants: true })) && !passeProfil({ ...tout, enfants: true })(s({})), 'filtre « avec des enfants »');
ok(passeProfil({ ...tout, gratuit: true })(s({ gratuit: true })) && !passeProfil({ ...tout, gratuit: true })(s({ gratuit: null })), 'filtre « gratuit » (prix inconnu écarté)');
ok(passeProfil({ ...tout, trajet: 20 })(s({ trajet: 20 })) && !passeProfil({ ...tout, trajet: 20 })(s({ trajet: 25 })), 'filtre durée de trajet (20 min)');
ok(passeProfil({ ...tout, familles: [F1] })(s({ familles: [F1] })) && !passeProfil({ ...tout, familles: [F1] })(s({ familles: ['zz'] })), `filtre envies (${F1})`);

// 5. Sorties réelles (instantané du Var)
if (fs.existsSync('instantane/agenda-var.bin.gz')) {
  const h = sortiesVar(31, HYERES), l = sortiesVar(31, LAVANDOU), sy = sortiesVar(31, SEYNE);
  ok(h.liste.length > 100, `sorties depuis Hyères : ${h.liste.length}`);
  ok([h, l, sy].every(r => r.liste.every(x => x.trajet == null || x.trajet <= 60)), 'aucune sortie au-delà de 60 min, quelle que soit la commune');
  const toulonL = l.liste.find(x => x.ville === 'Toulon'), toulonS = sy.liste.find(x => x.ville === 'Toulon');
  ok(!toulonS || toulonS.trajet! <= 20, `Toulon depuis La Seyne : ${toulonS?.trajet ?? 'absent'} min`);
  ok(!toulonL || toulonL.trajet! >= 35, `Toulon depuis Le Lavandou : ${toulonL?.trajet ?? 'hors rayon'} min`);
  const lavLocal = l.liste.filter(x => x.ville === 'Le Lavandou' || x.ville === 'Bormes-les-Mimosas');
  ok(lavLocal.every(x => x.trajet != null && x.trajet <= 15), `sorties du Lavandou et de Bormes à moins de 15 min (${lavLocal.length})`);
  ok(l.liste.length !== h.liste.length || l.liste.some((x, i) => x.trajet !== h.liste[i]?.trajet), 'la liste change avec la commune');
  const j = h.jour; const jx = duJour(h.liste, j);
  ok(jx.every(x => x.jours.includes(j)), 'filtre jour : seulement les sorties de ce jour');
  const c = contenuSemaine({ ...DEFAUT, commune: LAVANDOU, trajet: 30, fait: true });
  ok(!c.phare || (c.phare.trajet ?? 0) <= 30, 'mail : coup de cœur dans le trajet choisi');
} else console.log('—     instantané du Var absent : partie 5 sautée');

console.log(echecs ? `\n${echecs} ÉCHEC(S)` : '\nTout est bon.');
process.exit(echecs ? 1 : 0);
