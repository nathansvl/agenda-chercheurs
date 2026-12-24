// D1 (22/12/2026, constat E12 de la passe C2) : en ordre « par intérêt », la liste ouvre sur « Dans les deux prochaines
// semaines » (au cœur et choix d'Opus des 14 jours, par date ; un appel compte par sa date limite), puis « Plus tard, le plus
// utile pour toi d'abord » (choix d'Opus plus lointains, dans son ordre), puis les mois. F1 (C3) : par date, un seul fil.
// Sans base ni réseau.   npx tsx tests/ordre-utile.test.ts (code de sortie 1 en cas d'échec)
import { rubriquesListe, ordreListe, aujourdhui, jourPlus, type Trie } from '../src/lib/tri';

const ok = (c: unknown, m: string, d?: unknown) => { console.log(`${c ? 'OK ' : 'ÉCHEC'} ${m}${!c && d !== undefined ? ' : ' + JSON.stringify(d) : ''}`); if (!c) process.exitCode = 1; };
const ajd = aujourdhui();
const ev = (id: string, j: number, x: Partial<Trie> = {}): Trie => ({
  id, titre: id, type: 'seminaire', date_debut: jourPlus(ajd, j), date_fin: null, heure_debut: '', heure_fin: '', lieu: '', ville: 'Lyon', pays: 'FR',
  intervenants: '', resume: '', lien: 'https://exemple.org', source: 'essai', en_ligne: false, lat: 45.7, lon: 4.8, seances: [], date_limite: null,
  score: 1, raisons: [{ genre: 'mot', libelle: 'histoire' }], minutes: 60, minutesMax: 60, zone: 'proche', exceptionnel: false, cercle: '', avis: null,
  prochaine: jourPlus(ajd, j), ...x,
} as unknown as Trie);

const liste = [
  ev('choix1-avril', 110, { choix: { rang: 1 } as any }),          // premier choix d'Opus, dans près de 4 mois
  ev('choix2-j5', 5, { choix: { rang: 2 } as any }),
  ev('choix3-j60', 60, { choix: { rang: 3 } as any }),
  ev('coeur-j10', 10),                                              // au-delà de 7 jours, dans les 14
  ev('coeur-j2', 2),
  ev('coeur-j40', 40),
  ev('appel-choix-j12', 90, { type: 'appel', date_limite: jourPlus(ajd, 12), choix: { rang: 4 } as any }),
];
const ids = (l: Trie[]) => l.map(e => e.id);

// ---------- par intérêt ----------
{
  const r = rubriquesListe(liste, 180, ajd, 8 * 60, 'interet');
  ok(JSON.stringify(ids(r.semaine)) === JSON.stringify(['coeur-j2', 'choix2-j5', 'coeur-j10', 'appel-choix-j12']),
    'D1 : « Dans les deux prochaines semaines » réunit par date le cœur et les choix des 14 jours (appel par sa date limite)', ids(r.semaine));
  ok(JSON.stringify(ids(r.choixCoeur)) === JSON.stringify(['choix1-avril', 'choix3-j60']),
    'D1 : « Plus tard » garde les autres choix d\'Opus dans son ordre', ids(r.choixCoeur));
  const o = ids(ordreListe(liste, 180, ajd, 8 * 60, 'interet'));
  ok(o.slice(0, 6).join() === 'coeur-j2,choix2-j5,coeur-j10,appel-choix-j12,choix1-avril,choix3-j60',
    'D1 : la liste ouvre sur les 14 jours, puis les choix plus lointains, puis les mois', o);
  ok(o.indexOf('coeur-j10') < o.indexOf('choix1-avril'), 'D1 : un choix d\'avril ne passe plus devant ce qui a lieu dans 10 jours', o);
  ok(new Set(o).size === liste.length, 'D1 : rien ne se perd ni ne se double', o);
}
// ---------- par date : un seul fil (F1, passe C3 du 24/12/2026) ----------
{
  const avecAutres = [...liste,
    ev('suivie-j3', 3, { raisons: [{ genre: 'personne', libelle: 'Jeanne Martin' }] as any }),
    ev('appel-j20', 80, { type: 'appel', date_limite: jourPlus(ajd, 20) }),
    ev('sanslieu-j8', 8, { zone: 'sans_lieu', minutes: null, minutesMax: null, lat: null, lon: null } as any),
    ev('voisin-j1', 1, { voisin: true } as any),
    ev('loin-j4', 4, { zone: 'loin', coeur: true, minutes: 400, minutesMax: 400 } as any),
  ];
  const r = rubriquesListe(avecAutres, 180, ajd, 8 * 60, 'date');
  ok(r.choixCoeur.length === 0, 'F1 : par date, aucun choix d\'Opus en tête', ids(r.choixCoeur));
  ok(r.suivies.length === 0 && r.echeances.length === 0 && r.sansLieu.length === 0 && r.ailleurs.length === 0,
    'F1 : par date, plus de rubriques « personnes suivies », « appels », « sans lieu », « ailleurs »', [ids(r.suivies), ids(r.echeances), ids(r.sansLieu)]);
  ok(ids(r.semaine).join() === 'coeur-j2,suivie-j3,choix2-j5,sanslieu-j8,coeur-j10,appel-choix-j12',
    'F1 : « Dans les deux prochaines semaines » par date, personnes suivies, sans lieu et appels (par leur date limite) compris', ids(r.semaine));
  ok(ids(r.principaux).join() === 'appel-j20,coeur-j40,choix3-j60,choix1-avril', 'F1 : puis tout le reste par date, un appel à sa date limite', ids(r.principaux));
  const fil = [...r.semaine, ...r.principaux].map(e => e.date_limite && e.type === 'appel' ? e.date_limite : e.prochaine);
  ok(fil.every((d, i) => i === 0 || d >= fil[i - 1]), 'F1 : le fil est chronologique d\'un bout à l\'autre', fil);
  ok(ids(r.voisins).includes('voisin-j1') && !ids(r.semaine).includes('voisin-j1'), 'F1 : « À côté de tes sujets » reste à part', ids(r.voisins));
  ok(ids(r.coeur).includes('loin-j4') && !ids(r.semaine).includes('loin-j4'), 'F1 : « À plus de N h » reste à part', ids(r.coeur));
  const o = ordreListe(avecAutres, 180, ajd, 8 * 60, 'date');
  ok(new Set(ids(o)).size === avecAutres.length && o.length === avecAutres.length, 'F1 : par date, rien ne se perd ni ne se double', ids(o));
  // L'ordre par intérêt, lui, ne bouge pas avec ces fiches en plus.
  const ri = rubriquesListe(avecAutres, 180, ajd, 8 * 60, 'interet');
  ok(ids(ri.suivies).join() === 'suivie-j3' && ids(ri.echeances).join() === 'appel-j20' && ids(ri.sansLieu).join() === 'sanslieu-j8',
    'F1 : par intérêt, les rubriques restent', [ids(ri.suivies), ids(ri.echeances), ids(ri.sansLieu)]);
}
