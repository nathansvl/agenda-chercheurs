// Lot c4-defauts (25/12/2026) : constats G3, G4 et G7 de la passe à l'aveugle C4, sur les cas réels des testeurs.
// Données fabriquées, sans base ni réseau ni modèle.   npx tsx tests/c4-defauts.test.ts (code de sortie 1 en cas d'échec)
// G2 (ordre des enregistrements du profil) a son propre test, avec la base : tests/c4-profil-ordre.test.ts.
import { champsDe, construireSujet, trieBrut, trajetEntre, horsEuropeSansLieu, aujourdhui, jourPlus, type Donnees, type Evenement, type Sujet, type Trie } from '../src/lib/tri';
import { profilVide } from '../src/lib/profil';
import { rechercherPourProfil } from '../src/lib/recherche-profil';
import { rendreMailSemaine } from '../envoi/gabarit-semaine';

const ok = (c: unknown, m: string, d?: unknown) => { console.log(`${c ? 'OK ' : 'ÉCHEC'} ${m}${!c && d !== undefined ? ' : ' + JSON.stringify(d) : ''}`); if (!c) process.exitCode = 1; };
const ajd = aujourdhui();
let n = 0;
const ev = (titre: string, o: Partial<Evenement> = {}): Evenement => ({
  id: 'e' + (++n), titre, type: 'seminaire', date_debut: jourPlus(ajd, 20 + n), heure_debut: '', heure_fin: '', date_fin: null,
  date_limite: null, lieu: '', ville: 'Paris', pays: 'FR', lat: null, lon: null, en_ligne: false, intervenants: '', resume: '', themes: [], disciplines: [],
  acces: '', lien: '', verifie_le: null, etiquettes: [], langue: 'fr', seances: [], prix: '', gratuit: null, jauge: '', visio: null, source: 's', ...o,
});
const donnees = (evs: Evenement[], vecs?: number[][]): Donnees => ({
  prep: evs.map((e, i) => ({ e, champs: champsDe(e), ...(vecs ? { vec: Int8Array.from(vecs[i]) } : {}) })) as any,
  avis: new Map(), ponts: [], trains: null, jugements: new Map(),
});
const p: any = { ...profilVide('test'), discipline: 'biologie', mots: [] };
const titres = (l: { titre: string }[]) => l.map(e => e.titre);

// ---------------------------------------------------------------- G3 : « Voici les événements de ton sujet » suivi de rien
{
  // Z3-08 : « mitochondrie » renvoyait au sujet voisin « dynamique mitochondriale », qui n'avait rien à proposer.
  const evs = [ev('Séance de gestion du laboratoire'), ev('Conférence sur les plantes')];
  const d = donnees(evs, [[10, 100, 40], [0, 60, 60]]);
  const dyn: Sujet = construireSujet('dynamique mitochondriale', ['mitochondrial dynamics']); dyn.vec = Float32Array.from([0, 0, 1]);
  const tries: Trie[] = d.prep.map(x => trieBrut(d, p, x.e));
  const r = rechercherPourProfil(d, p, 'mitochondrie', {}, { sujets: [dyn], tries });
  ok(r.liste.length === 0, 'G3 : rien à proposer, aucune fiche inventée', titres(r.liste));
  ok(r.voisin === null && r.voisinVide === dyn && r.voisinN === 0, 'G3 : le sujet voisin sans événement n\'est plus annoncé comme trouvé (Z3-08)', { voisin: r.voisin?.mot, vide: r.voisinVide?.mot });
}
{
  // Z3 en production : « mitophagy » donnait le seul événement d'« autophagie » ; la page doit dire qu'il n'y en a qu'un.
  const evs = [ev('Guardians of Cellular Health: Ubiquitin and Autophagy networks'), ev('Séance de gestion')];
  const d = donnees(evs, [[0, 0, 127], [10, 100, 40]]);
  const auto: Sujet = construireSujet('autophagie', ['autophagy']); auto.vec = Float32Array.from([0, 0, 1]);
  const tries: Trie[] = d.prep.map(x => trieBrut(d, p, x.e));
  tries[0].raisons = [{ genre: 'mot', libelle: 'autophagie', ou: 'titre', terme: 'autophagy' } as any];
  const r = rechercherPourProfil(d, p, 'mitophagie', {}, { sujets: [auto], tries });
  ok(r.voisin === auto && r.voisinN === 1 && r.directs === 0, 'G3 : le sujet voisin apporte un seul événement, compté comme tel', { voisin: r.voisin?.mot, n: r.voisinN, directs: r.directs });
}
{
  // Z4-11 : « marché du carbone » : un résultat trouvé par les mots, et le sujet voisin « tarification du carbone » n'ajoutait
  // rien ; la page annonçait quand même « Voici les événements de ton sujet tarification du carbone ».
  const evs = [ev('Comptabilité carbone et savoirs des firmes', { resume: 'Le marché du carbone vu par les entreprises.' }), ev('Séance de gestion')];
  const d = donnees(evs, [[0, 60, 60], [10, 100, 40]]);
  const tarif: Sujet = construireSujet('tarification du carbone', ['carbon pricing']); tarif.vec = Float32Array.from([0, 0, 1]);
  const tries: Trie[] = d.prep.map(x => trieBrut(d, p, x.e));
  const r = rechercherPourProfil(d, p, 'marché du carbone', {}, { sujets: [tarif], tries });
  ok(r.directs === 1 && r.voisinN === 0 && r.voisin === null, 'G3 : un résultat par les mots, rien du sujet voisin : pas de « Voici les événements de ton sujet » (Z4-11)', { directs: r.directs, n: r.voisinN, voisin: r.voisin?.mot });
  ok(r.porteur === 'carbone', 'G3 : mot porteur commun proposé pour élargir', r.porteur);
}

// ---------------------------------------------------------------- G4 : trajets faux ou inutiles
{
  // Z5-08 : Marbourg sans coordonnées était rangé « sans lieu », au milieu de la liste. Une fois situé, depuis Marseille, en
  // train : bien au-delà de 2 h.
  const t = trajetEntre(null as any, 'train', { lat: 43.2965, lon: 5.3698 }, { lat: 50.809, lon: 8.77, pays: 'DE' });
  ok(t.minutes != null && (t.minutesMax ?? t.minutes) > 120, 'G4 : Marbourg situé est au-delà de 2 h de Marseille (vol, 4 h 15)', t);
  // Hors d'Europe et sans coordonnées : jamais « sans lieu » au cœur de la liste.
  ok(horsEuropeSansLieu(ev('Seminar', { ville: 'Massachusetts', pays: 'US' })), 'G4 : un séminaire sur place aux États-Unis sans coordonnées va avec les lointains');
  ok(!horsEuropeSansLieu(ev('Call for papers', { ville: 'Massachusetts', pays: 'US', type: 'appel', date_limite: jourPlus(ajd, 10) })), 'G4 : un appel garde sa place (on y répond à distance)');
  ok(!horsEuropeSansLieu(ev('Seminario', { ville: 'Rome (réseau national)', pays: 'IT' })), 'G4 : en Europe, un lieu à préciser reste « à préciser »');
  ok(!horsEuropeSansLieu(ev('Seminar', { ville: 'Pittsburgh', pays: 'US', lat: 40.43, lon: -79.96 })), 'G4 : situé, il suit le calcul du trajet (avion)');
  const pitt = trajetEntre(null as any, 'train', { lat: 45.1885, lon: 5.7245 }, { lat: 40.43, lon: -79.96, pays: 'US' });
  ok(pitt.avion === true, 'G4 : Grenoble-Pittsburgh est un vol (la fiche ne propose plus d\'itinéraire en train ni en voiture)', pitt);
}
{
  // Z1-10 : « Appel, avant le 17 janvier 2027, Le Havre (11 h 35) » : un appel se prépare à distance.
  const base = { prochaine: jourPlus(ajd, 30), en_ligne: false };
  const appel = { ...base, id: 'a1', titre: 'Droits de la Seine et communs', type: 'appel', date_limite: '2027-01-17', ville: 'Le Havre', minutes: 695, minutesMax: 695 };
  const colloque = { ...base, id: 'c1', titre: 'Colloque sur le contentieux climatique', type: 'colloque', ville: 'Lyon', minutes: 50, minutesMax: 50 };
  const m = rendreMailSemaine({ langue: 'fr', semaine: '2027-01-04', site: 'https://auxaguets.org', rendezVous: [], nouveaux: [colloque], aPreparer: [appel] } as any)!;
  const texte = m.texte.replace(/\u202f|\u00a0/g, ' ');
  ok(/Le Havre/.test(texte) && !/Le Havre \(/.test(texte) && !/11 h 35/.test(texte), 'G4 : l\'appel garde son lieu, sans temps de trajet (Z1-10)', texte.split('\n').filter(l => /Havre/.test(l)));
  ok(/Lyon \(≈? ?50 min\)/.test(texte), 'G4 : une rencontre garde son temps de trajet', texte.split('\n').filter(l => /Lyon/.test(l)));
}
