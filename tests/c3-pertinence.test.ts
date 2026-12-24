// Lot c3-pertinence (24/12/2026) : constats F2, F6, F7 et F11 de la passe à l'aveugle C3, sur les cas réels des testeurs.
// Données fabriquées, sans base ni réseau ni modèle.   npx tsx tests/c3-pertinence.test.ts (code de sortie 1 en cas d'échec)
import { champsDe, construireSujet, trieBrut, rubriquesListe, dansLaListe, appelLoinAuCoeur, estLointain, sansTitreExpose, aujourdhui, jourPlus,
  type Donnees, type Evenement, type Sujet, type Trie } from '../src/lib/tri';
import { profilVide } from '../src/lib/profil';
import { rechercher, sansPostes } from '../src/lib/recherche';
import { rechercherPourProfil } from '../src/lib/recherche-profil';
import { horsRecherche } from '../src/lib/hors-recherche';
import { heureMail } from '../envoi/contenu-semaine';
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
const p: any = { ...profilVide('test'), discipline: 'informatique', mots: [] };
const titres = (l: { titre: string }[]) => l.map(e => e.titre);

// ---------------------------------------------------------------- F2 : recherche
{
  // Z7-11 : « assistants de preuve » donnait en tête une conférence sur le Cambodge (« Assistant Professor » dans le résumé,
  // « Evidence » dans le titre). Ici sans traduction : « assistant evidence ».
  const cambodge = ev('Opposition Participation in Local Autocratic Governance: Evidence from Cambodia',
    { resume: 'Talk by Jane Doe, Assistant Professor of Political Science at the University of Chicago.', intervenants: 'Jane Doe, Assistant Professor' });
  const verif = ev('Mathematical AI Seminar: What Cannot Be Verified', { resume: 'Proof assistant and evidence of correctness for machine learning.' });
  const d = donnees([cambodge, verif]);
  const r = titres(rechercher(d, p, 'assistant evidence'));
  ok(!r.includes(cambodge.titre), 'F2 : « Assistant Professor » d\'un intervenant ne fait pas trouver « assistant » (Z7-11)', r);
  ok(r.includes(verif.titre), 'F2 : le mot « assistant » du résumé reste trouvé hors d\'un intitulé de poste', r);
  ok(sansPostes('Marie Curie, maîtresse de conférences, et Paul Dupont, Research Fellow').match(/conf[ée]rences|fellow/i) === null, 'F2 : intitulés de poste retirés du texte cherché (français et anglais)');
  ok(/assistants? de preuve/.test(sansPostes('Les assistants de preuve et la vérification')), 'F2 : « assistants de preuve » n\'est pas un intitulé de poste');
}
{
  // Mots épars : dès qu'un résultat a les mots côte à côte, celui qui ne les a que dans deux champs différents n'en est plus un.
  const expr = ev('Le droit américain des contrats');
  const titre2 = ev('Droit et société américaine');
  const epars = ev('Les fondements du droit', { resume: 'Une journée accueillie par une université américaine partenaire.' });
  const r = titres(rechercher(donnees([expr, titre2, epars]), p, 'droit américain'));
  ok(r.includes(expr.titre) && r.includes(titre2.titre), 'F2 : l\'expression et les mots du titre restent trouvés', r);
  ok(!r.includes(epars.titre), 'F2 : un mot dans le titre et l\'autre dans le résumé ne sont plus un résultat quand l\'expression existe', r);
  const seul = titres(rechercher(donnees([ev('Les fondements du droit', { resume: 'Une université américaine partenaire.' })]), p, 'droit américain'));
  ok(seul.length === 1, 'F2 : sans meilleure correspondance, les mots épars restent trouvés', seul);
}
{
  // Z3-09 et Z4 : une requête hors sujets (« mitochondria », « marché du carbone ») montrait, au titre du sujet voisin, des
  // événements que ce sujet ne touchait que comme voisins (séminaires LBMC sans titre, conférence du centre Capital humain).
  const evs = [ev('Prix du CO2 et politique climatique européenne'), ev('Les quotas d\'émission en Europe'), ev('Séminaire du centre Capital humain'), ev('Séance de gestion')];
  const d = donnees(evs, [[0, 0, 127], [0, 0, 127], [0, 60, 60], [10, 100, 40]]);
  const tarif: Sujet = construireSujet('tarification du carbone', ['carbon pricing']); tarif.vec = Float32Array.from([0, 0, 1]);
  const tries: Trie[] = d.prep.map(x => trieBrut(d, p, x.e));
  tries[0].raisons = [{ genre: 'mot', libelle: 'tarification du carbone', ou: 'titre', terme: 'carbone' } as any];
  tries[1].raisons = [{ genre: 'mot', libelle: 'tarification du carbone', ou: 'juge', terme: '', jv: 'P' } as any];
  tries[2].raisons = [{ genre: 'mot', libelle: 'tarification du carbone', ou: 'sens', terme: '', voisin: true } as any];
  const r = rechercherPourProfil(d, p, 'marché du carbonique', {}, { sujets: [tarif], tries });
  ok(r.voisin === tarif, 'F2 : « marché du carbonique » renvoie au sujet voisin « tarification du carbone »', r.voisin?.mot);
  ok(titres(r.liste).includes(evs[0].titre) && titres(r.liste).includes(evs[1].titre), 'F2 : les événements que le sujet voisin touche franchement sont proposés', titres(r.liste));
  ok(!titres(r.liste).includes(evs[2].titre), 'F2 : un événement que le sujet voisin ne touche que comme voisin n\'est pas proposé (Z4, Capital humain)', titres(r.liste));
}

// ---------------------------------------------------------------- F6 : appels lointains
const tr = (id: string, j: number, x: Partial<Trie> = {}): Trie => ({
  id, titre: id, type: 'seminaire', date_debut: jourPlus(ajd, j), date_fin: null, heure_debut: '', heure_fin: '', lieu: '', ville: 'Lyon', pays: 'FR',
  intervenants: '', resume: '', lien: 'https://exemple.org', source: 'essai', en_ligne: false, lat: 45.7, lon: 4.8, seances: [], date_limite: null,
  score: 1, raisons: [{ genre: 'mot', libelle: 'économie' }], minutes: 60, minutesMax: 60, zone: 'proche', exceptionnel: false, cercle: '', avis: null,
  prochaine: jourPlus(ajd, j), ...x,
} as unknown as Trie);
{
  // Z4-08 : l'appel AFSE 2027 (Strasbourg, à 4 h 45 de Toulouse), retenu « à côté » par Opus, était caché parmi les lointains.
  const afse = tr('appel-afse', 170, { type: 'appel', date_limite: jourPlus(ajd, 53), zone: 'loin', voisin: true, minutes: 285, minutesMax: 285, choix: { rang: 9, pourquoi: '', bande: 'cote' } });
  const aaea = tr('appel-aaea', 210, { type: 'appel', date_limite: jourPlus(ajd, 20), zone: 'loin', coeur: true, avion: true, minutes: 600 });
  const vu = tr('appel-vu', 90, { type: 'appel', date_limite: jourPlus(ajd, 30), zone: 'loin', voisin: true, nonRetenu: true });
  const a2 = tr('appel-a2', 90, { type: 'appel', date_limite: jourPlus(ajd, 30), zone: 'loin', voisin: true });
  const colloque = tr('colloque-loin-choix', 40, { zone: 'loin', voisin: true, minutes: 400, choix: { rang: 3, pourquoi: '', bande: 'cote' } });
  ok(appelLoinAuCoeur(afse) && dansLaListe(afse) && !estLointain(afse), 'F6 : un appel lointain retenu par Opus « à côté » est dans la liste, hors des lointains (Z4-08, AFSE)');
  ok(appelLoinAuCoeur(aaea), 'F6 : un appel lointain au cœur le reste (AAEA, en avion)');
  ok(!appelLoinAuCoeur(vu) && !appelLoinAuCoeur(a2), 'F6 : un appel vu sans être retenu, ou à côté pour la seule note A2, reste parmi les lointains');
  ok(!appelLoinAuCoeur(colloque) && !dansLaListe(colloque), 'F6 : un événement lointain « à côté » qui n\'est pas un appel ne change pas (règle E4)');
  const r = rubriquesListe([afse, aaea, vu, a2, colloque], 120, ajd, 8 * 60, 'interet');
  ok(r.echeances.map(e => e.id).join(',') === 'appel-aaea,appel-afse', 'F6 : les deux appels vont dans « À préparer », par date limite', r.echeances.map(e => e.id));
}

// ---------------------------------------------------------------- F7 : voisins hors sujet
{
  const hors = ['Salon INFOSUP', 'Webinaire TSE Master of Science', 'Galette des rois du LIP6', 'Semaine d\'accueil des stagiaires de 3ème',
    'Cérémonie de remise des diplômes - promotion 2026 [Brest]', 'Salon Studyrama des Études Supérieures', 'Cérémonie des voeux 2027'];
  const garder = ['Accelerators of Pro-Environmental Behaviors Workshop', 'From collaborative projects to an ERC Synergy Grant webinar',
    'Information session: MSCA Postdoctoral Fellowships 2027', 'Fête de la science : la recherche en biologie', 'Salon du livre d\'histoire',
    'Workshop: Grant Proposal Writing', 'Le pot commun : économie des biens publics', 'Master class : économétrie des panels'];
  for (const t of hors) ok(horsRecherche({ titre: t }), `F7 : « ${t} » n'est pas un événement de recherche (Z4-10, Z7-12)`);
  for (const t of garder) ok(!horsRecherche({ titre: t }), `F7 : « ${t} » reste un événement de recherche`);
}
{
  // Z3-07 : six séminaires LBMC sans titre d'exposé ouvraient la bande « À côté ».
  const lbmc = { titre: 'Séminaire LBMC : Simone Köhler', intervenants: 'Simone Köhler, EMBL, Germany', resume: 'Séminaire externe du Laboratoire de Biologie et Modélisation de la Cellule.' };
  ok(sansTitreExpose(lbmc), 'F7 : « Séminaire LBMC : Simone Köhler » n\'a pas de titre d\'exposé');
  ok(sansTitreExpose({ titre: '[Séminaire MoVe]' }) && sansTitreExpose({ titre: 'Séminaire IRIF Picube : François Bobot, CEA', intervenants: 'François Bobot, CEA' }), 'F7 : série seule, ou série et orateur avec son affiliation');
  for (const t of ['Séminaire LAMA (géométrie) : Théo Jaudon, « Pôles des fonctions zêta motiviques »', 'Conférence « La santé au travail. Droit et pratique »',
    'Séminaire : Sécurité des protocoles cryptographiques', 'Mathematical AI Seminar : What Cannot Be Verified', 'Guardians of Cellular Health: Ubiquitin and Autophagy networks'])
    ok(!sansTitreExpose({ titre: t }), `F7 : « ${t} » dit son sujet`);
  ok(!sansTitreExpose({ ...lbmc, resume: 'Simone Köhler présentera ses travaux sur la recombinaison méiotique et la cohésine, avec des approches de microscopie à haute résolution et de génétique chez le nématode.' }), 'F7 : un résumé qui dit le sujet suffit');
  const c = (id: string, rang: number, titre: string) => tr(id, 30 + rang, { titre, voisin: true, choix: { rang, pourquoi: '', bande: 'cote' } });
  const r = rubriquesListe([c('lbmc1', 1, 'Séminaire LBMC : Tineke Lenstra'), c('atelier', 2, 'Workshop: Grant Proposal Writing'), c('lbmc2', 3, 'Séminaire LBMC : Guillermo Orsi'), c('ecole', 4, 'ACME Virtual Proposal Writing School')], 120, ajd, 8 * 60, 'interet');
  ok(r.choixCote.map(e => e.id).join(',') === 'atelier,ecole,lbmc1,lbmc2', 'F7 : dans « À côté », les choix titrés passent devant les séances sans titre, dans l\'ordre d\'Opus', r.choixCote.map(e => e.id));
}

// ---------------------------------------------------------------- F11 : heure du mail
{
  // Z7-12 : « Le séminaire en ligne du 8 janvier est annoncé à 11 h sans mention de fuseau ; l'agenda précise 17:00 à Paris ».
  const seminaire = { pays: 'US', ville: 'New York', lat: 40.7, lon: -74, lien: '', heure_debut: '11:00', prochaine: '2027-01-08' } as any;
  ok(heureMail(seminaire).heure_paris === '17:00', 'F11 : 11 h à New York donne 17 h à Paris', heureMail(seminaire));
  ok(JSON.stringify(heureMail({ ...seminaire, pays: 'FR', ville: 'Paris' })) === '{}', 'F11 : une heure de Paris reste telle quelle');
  ok(JSON.stringify(heureMail({ ...seminaire, pays: 'DE', ville: 'Berlin' })) === '{}', 'F11 : même heure qu\'à Paris (Berlin), rien à préciser');
  ok(heureMail({ ...seminaire, ville: '', lat: null, lon: null }).fuseau_inconnu === true, 'F11 : fuseau introuvable, aucune heure');
  ok(heureMail({ ...seminaire, pays: 'US', ville: 'Los Angeles', lat: 34, lon: -118, heure_debut: '17:30' }).jour_paris === '2027-01-09', 'F11 : jour de Paris quand il change (17 h 30 à Los Angeles)');
  const evt = { id: 'x', titre: 'Mathematical AI Seminar : What Cannot Be Verified', type: 'seminaire', prochaine: '2027-01-08', heure_debut: '11:00', en_ligne: true, ...heureMail(seminaire) };
  const paris = { id: 'y', titre: 'GTMFS 2027', type: 'colloque', prochaine: '2027-01-12', heure_debut: '09:30', ville: 'Paris' };
  const blanc = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');
  const m = rendreMailSemaine({ langue: 'fr', semaine: '2027-01-04', site: 'https://auxaguets.org', rendezVous: [], nouveaux: [evt, paris], aPreparer: [] } as any)!;
  m.texte = blanc(m.texte);
  ok(m.texte.includes('17 h à Paris') && !/11 h/.test(m.texte), 'F11 : le mail donne l\'heure de Paris et le dit (Z7-12)', m.texte.split('\n').filter(l => /h/.test(l)).slice(0, 6));
  ok(m.texte.includes('9 h 30') && !m.texte.includes('9 h 30 à Paris'), 'F11 : un événement à Paris garde son heure, sans mention');
  const en = rendreMailSemaine({ langue: 'en', semaine: '2027-01-04', site: 'https://auxaguets.org', rendezVous: [], nouveaux: [evt], aPreparer: [] } as any)!;
  ok(blanc(en.texte).includes('17:00 in Paris'), 'F11 : en anglais aussi');
}
