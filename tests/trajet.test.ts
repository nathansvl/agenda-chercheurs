// Lot trajet (22/12/2026), décisions D2, D3 et D4 de Nathan : case « Sans TGV », tolérance de 5 min, retour le soir même.
// Partie sans base (données fabriquées) :   npx tsx tests/trajet.test.ts
// Avec la vraie table des trains (lecture seule, quelques requêtes) :   npx tsx --env-file=.env.local tests/trajet.test.ts --base
import { dansTrajet, dansExceptionnel, retourPossible, trieBrut, limiteExceptionnelle, TOLERANCE_TRAJET, tempsTrainDepuis, trajetEntre, champsDe, type Donnees, type Evenement, type Trie } from '../src/lib/tri';
import { appliquerClassement } from '../src/lib/classement';
import { contenuMailSemaine } from '../envoi/contenu-semaine';
import type { Profil } from '../src/lib/profil';

let echecs = 0;
const ok = (cond: boolean, msg: string) => { if (!cond) echecs++; console.log((cond ? 'ok     ' : 'ÉCHEC  ') + msg); };
const LYON = { lat: 45.76, lon: 4.84 }, LILLE = { lat: 50.63, lon: 3.06 };
const ev = (p: Partial<Evenement> & { id: string }): Evenement => ({
  titre: p.id, type: 'seminaire', date_debut: '2030-03-20', date_fin: null, heure_debut: '', heure_fin: '', en_ligne: false, visio: null,
  lieu: '', ville: 'Lille', pays: 'FR', lat: LILLE.lat, lon: LILLE.lon, resume: '', themes: [], disciplines: [], etiquettes: [], intervenants: '',
  seances: [], langue: 'fr', ...p,
} as unknown as Evenement);
/** Table des trains factice : un temps fixe partout, et un dernier départ du soir. */
const trainsFixes = (minutes: number, dernier?: number) => Object.assign(() => minutes, { gares: [], retour: dernier == null ? undefined : () => dernier }) as unknown as Donnees['trains'];
const donnees = (trains: Donnees['trains']) => ({ prep: [], avis: new Map(), ponts: [], trains, jugements: new Map() }) as unknown as Donnees;
const profil = (p: Partial<Profil>) => ({ user_id: 'x', depart_lat: LYON.lat, depart_lon: LYON.lon, transport: 'train', temps_max_min: 120, temps_exception_min: 120,
  format: 'les_deux', mots: [], suivies: [], ...p }) as unknown as Profil;

// ---------- D3 : tolérance de 5 min, une seule fonction
ok(TOLERANCE_TRAJET === 5, 'tolérance de 5 min');
ok(dansTrajet(125, 120) && !dansTrajet(130, 120), 'dansTrajet : 2 h 05 compte pour 2 h, 2 h 10 non');
// Agenda (trieBrut, même calcul de zone que le tri) : Paris à 2 h 05 de Caen pour un réglage de 2 h.
const a125 = trieBrut(donnees(trainsFixes(125)), profil({}), ev({ id: 'paris' }));
ok(a125.zone === 'proche' && a125.minutes === 125, `2 h 05 pour un réglage de 2 h : dans la liste, temps affiché 2 h 05 (${a125.zone}, ${a125.minutes} min)`);
ok(trieBrut(donnees(trainsFixes(130)), profil({}), ev({ id: 'x' })).zone === 'loin', '2 h 10 pour un réglage de 2 h : au-delà');
// D3 révisée (Nathan, 23/12) : pas de tolérance sur le trajet exceptionnel, qui a déjà sa marge de 35 %.
ok(dansExceptionnel(180, 180) && !dansExceptionnel(185, 180), 'trajet exceptionnel : 3 h compte pour 3 h, 3 h 05 non');
const ex185 = trieBrut(donnees(trainsFixes(185, 17 * 60)), profil({ temps_exception_min: 180 }), ev({ id: 'aix', heure_debut: '19:00' }));
ok(ex185.zone === 'loin' && ex185.sansRetour === true, `3 h 05 pour un exceptionnel de 3 h : au-delà, sans tolérance (${ex185.zone}, ${ex185.sansRetour})`);
// Mail de la semaine : même règle (aPortee de envoi/contenu-semaine.ts).
const t = (id: string, minutes: number) => ({ ...ev({ id, date_debut: '2030-03-20' }), prochaine: '2030-03-20', zone: 'proche', raisons: [{ genre: 'mot', libelle: 'droit' }], score: 1,
  minutes, minutesMax: minutes, exceptionnel: false, cercle: '', avis: null }) as unknown as Trie;
const mail = contenuMailSemaine([t('a-125', 125), t('a-130', 130)], donnees(null), profil({ curiosite: 0 } as any), new Set(), '2030-03-04', 8 * 60).nouveaux.map(e => e.id);
ok(mail.includes('a-125') && !mail.includes('a-130'), `mail : 2 h 05 dedans, 2 h 10 dehors (${mail.join(', ')})`);

// ---------- D4 : heure de fin et retour le soir même
const z6 = profil({ temps_max_min: 120, temps_exception_min: 180 });
const lilleSoir = ev({ id: 'lille-mercredi-19h', date_debut: '2030-03-20', heure_debut: '19:00' });
ok(!retourPossible(trainsFixes(190, 19 * 60 + 39), 'train', lilleSoir, 190), 'Z6 : Lille à 3 h 10, mercredi 19 h, dernier train 19 h 39 : pas de retour');
ok(retourPossible(trainsFixes(190, 19 * 60 + 39), 'train', ev({ id: 'jour', heure_debut: '10:00', heure_fin: '16:00' }), 190), 'Lille de 10 h à 16 h : retour possible');
ok(retourPossible(trainsFixes(190, 19 * 60 + 39), 'train', ev({ id: 'fin', heure_debut: '14:00', heure_fin: '19:00' }), 190), 'fin à 19 h, dernier départ (accès compris) à 19 h 39 : possible');
ok(!retourPossible(trainsFixes(190, 19 * 60 + 39), 'train', ev({ id: 'fin-tard', heure_debut: '18:00', heure_fin: '19:45' }), 190), 'fin à 19 h 45 : trop tard');
ok(retourPossible(trainsFixes(315, 17 * 60), 'train', ev({ id: 'p7-strasbourg', heure_debut: '16:30', heure_fin: '18:00' }), 315), 'P7 : Strasbourg 16 h 30 à 18 h, sans retour le soir mais en journée : gardé (jugé pertinent)');
ok(!retourPossible(trainsFixes(190, 17 * 60), 'train', ev({ id: 'soir-18h', heure_debut: '18:00' }), 190), 'début à 18 h pile : une soirée, critère appliqué');
ok(retourPossible(trainsFixes(190, 19 * 60 + 39), 'train', ev({ id: 'colloque', heure_debut: '19:00', date_fin: '2030-03-22' }), 190), 'colloque de trois jours : on dort sur place, rien ne change');
ok(retourPossible(trainsFixes(190, 19 * 60 + 39), 'train', ev({ id: 'sans-heure' }), 190), 'sans heure de début : rien ne change');
ok(!retourPossible(trainsFixes(190), 'train', lilleSoir, 190), 'sans donnée de retour : règle simple (21 h + 3 h 10 après minuit)');
ok(retourPossible(trainsFixes(190), 'voiture', ev({ id: 'midi', heure_debut: '12:00' }), 190), 'voiture, midi + 2 h + 3 h 10 avant minuit : possible');
// Le drapeau du tri, et la bande des 35 % : refusé au soir, gardé en journée.
const bSoir = trieBrut(donnees(trainsFixes(190, 19 * 60 + 39)), z6, lilleSoir);
const bJour = trieBrut(donnees(trainsFixes(190, 19 * 60 + 39)), z6, ev({ id: 'lille-jour', heure_debut: '10:00', heure_fin: '17:00' }));
ok(bSoir.sansRetour === true && !bJour.sansRetour, `drapeau sansRetour : soir ${bSoir.sansRetour}, journée ${bJour.sansRetour}`);
ok(!trieBrut(donnees(trainsFixes(175, 19 * 60)), z6, lilleSoir).sansRetour, 'dans le trajet exceptionnel (2 h 55 pour 3 h) : jamais de drapeau');
const choix = (id: string) => ({ id, rang: 1, bande: 'coeur', pourquoi: '' });
const cl = { items: [choix('lille-mercredi-19h'), choix('lille-jour')], vus: [] } as any;
const r = appliquerClassement([bSoir, bJour], [], cl, undefined, 180, limiteExceptionnelle(z6));
ok(!r.find(e => e.id === 'lille-mercredi-19h')!.coeur && !!r.find(e => e.id === 'lille-jour')!.coeur, 'choix « au cœur » d\'Opus à 3 h 10 : montré en journée, plus le mercredi soir');

// ---------- D2 : sans TGV (vraie table, lecture seule)
if (process.argv.includes('--base')) {
  const { commeUtilisateur } = await import('../src/lib/db');
  const villes: Record<string, { lat: number; lon: number }> = {
    Lyon: LYON, Grenoble: { lat: 45.19, lon: 5.72 }, Toulouse: { lat: 43.6, lon: 1.44 }, Bordeaux: { lat: 44.84, lon: -0.58 },
    'Saint-Étienne': { lat: 45.44, lon: 4.39 }, Caen: { lat: 49.18, lon: -0.37 }, Paris: { lat: 48.86, lon: 2.35 }, Lille: LILLE,
  };
  const temps = async (de: string, a: string, sans: boolean) => {
    const f = await commeUtilisateur(null, c => tempsTrainDepuis(c, villes[de], sans));
    return { m: trajetEntre(f, 'train', villes[de], { ...villes[a], pays: 'FR' }).minutes!, retour: f?.retour?.(villes[a].lat, villes[a].lon) };
  };
  const hm = (m: number | undefined) => m == null ? '-' : `${Math.floor(m / 60)} h ${String(Math.round(m) % 60).padStart(2, '0')}`;
  for (const [de, a, attendu] of [['Lyon', 'Grenoble', 'égal'], ['Toulouse', 'Bordeaux', 'plus long'], ['Saint-Étienne', 'Lyon', 'au moins égal'],
    ['Caen', 'Paris', 'égal'], ['Lyon', 'Lille', 'plus long']] as const) {
    const tous = await temps(de, a, false), sans = await temps(de, a, true);
    const bon = attendu === 'égal' ? Math.abs(sans.m - tous.m) <= 5 : attendu === 'au moins égal' ? sans.m >= tous.m : sans.m > tous.m;
    ok(bon, `${de} -> ${a} : tous trains ${hm(tous.m)}, sans TGV ${hm(sans.m)} (${attendu}) ; dernier départ de ${a} ${hm(tous.retour)} / sans TGV ${hm(sans.retour)}`);
  }
  // Retour : Lille vers Lyon, un mercredi à 19 h : aucun train n'arrive avant minuit.
  const lyon = await commeUtilisateur(null, c => tempsTrainDepuis(c, LYON, false));
  const dLille = lyon?.retour?.(LILLE.lat, LILLE.lon);
  ok(dLille != null && dLille < 21 * 60, `dernier départ de Lille pour Lyon avant minuit : ${hm(dLille)}`);
  ok(!retourPossible(lyon, 'train', lilleSoir, 190), 'Lille mercredi 19 h depuis Lyon : pas de retour (vraie table)');
  void champsDe;
}

console.log(echecs ? `\n${echecs} échec(s)` : '\nTout est bon');
process.exit(echecs ? 1 : 0);
