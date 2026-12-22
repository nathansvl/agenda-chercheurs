// D1 (22/12/2026, constat E12 de la passe C2) : en ordre « par intérêt », la liste ouvre sur « Dans les deux prochaines
// semaines » (au cœur et choix d'Opus des 14 jours, par date ; un appel compte par sa date limite), puis « Plus tard, le plus
// utile pour toi d'abord » (choix d'Opus plus lointains, dans son ordre), puis les mois. L'ordre par date ne change pas.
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
// ---------- par date : inchangé (7 jours, puis les mois, aucun choix en tête) ----------
{
  const r = rubriquesListe(liste, 180, ajd, 8 * 60, 'date');
  ok(r.choixCoeur.length === 0, 'D1 : par date, aucun choix d\'Opus en tête', ids(r.choixCoeur));
  ok(JSON.stringify(ids(r.semaine)) === JSON.stringify(['coeur-j2', 'choix2-j5']), 'D1 : par date, la bande reste celle des 7 jours', ids(r.semaine));
  ok(ids(r.principaux).join() === 'coeur-j10,coeur-j40,choix3-j60,choix1-avril', 'D1 : par date, le reste par date', ids(r.principaux));
}
