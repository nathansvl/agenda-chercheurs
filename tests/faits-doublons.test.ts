// E6 et E13 (passe à l'aveugle C2, 21/12/2026) : faits pratiques relevés par règles (src/lib/faits-pratiques.ts) et
// dédoublonnage (src/lib/doublons.ts). Cas tirés des vraies fiches où la règle a été prise en défaut pendant sa mise au point.
// Lancer : npx tsx tests/faits-doublons.test.ts
import { lireFaits, type Source } from '../src/lib/faits-pratiques';
import { memeEvenement, trouverDoublons, titreNu, type Candidat } from '../src/lib/doublons';

let echecs = 0;
const ok = (cond: unknown, quoi: string, vu?: unknown) => { if (!cond) echecs++; console.log((cond ? 'ok    ' : 'ÉCHEC ') + quoi + (cond || vu === undefined ? '' : ' => ' + JSON.stringify(vu))); };
const ev = (x: Partial<Source>): Source => ({ titre: 'Séminaire', type: 'seminaire', date_debut: '2027-01-13', texte_source: '', ...x });

// ------------------------------------------------------------------ inscription
let f = lireFaits(ev({ texte_source: 'Tout public, sur inscription obligatoire (plan Vigipirate).' }));
ok(f.inscription === 'obligatoire', 'sur inscription obligatoire', f);
f = lireFaits(ev({ texte_source: 'Le cours et le séminaire sont gratuits, en accès libre, sans inscription préalable.' }));
ok(f.inscription === 'libre', '« sans inscription préalable » est libre, jamais obligatoire', f);
f = lireFaits(ev({ texte_source: 'Keine Anmeldung erforderlich. Barrierefrei erreichbar.' }));
ok(f.inscription === 'libre', '« Keine Anmeldung erforderlich » est libre', f);
f = lireFaits(ev({ texte_source: 'Entrée libre sur inscription : https://framaforms.org/journee-123' }));
ok(f.inscription === 'obligatoire' && f.inscription_lien === 'https://framaforms.org/journee-123', 'entrée libre sur inscription, avec le formulaire', f);
f = lireFaits(ev({ texte_source: 'La participation nécessite une inscription auprès de marie.dupont@univ-exemple.fr.' }));
ok(f.inscription === 'obligatoire' && f.inscription_lien === 'mailto:marie.dupont@univ-exemple.fr', 'inscription par mail', f);
f = lireFaits(ev({ texte_source: 'Résumé de la séance sans rien sur l’accès.' }));
ok(!f.inscription && !f.inscription_lien, 'rien dit, rien relevé', f);
f = lireFaits(ev({ type: 'appel', date_limite: '2027-01-10', texte_source: 'Les propositions doivent s’inscrire dans l’un des axes. Inscription obligatoire.' }));
ok(!f.inscription, 'un appel ne reçoit pas d’inscription (elle parle des propositions)', f);

// ------------------------------------------------------------------ prix
f = lireFaits(ev({ texte_source: 'Registration fee for participants: 70 euros; post-doc fellows and students 40 euros.' }));
ok(f.gratuit === false && f.prix === 'Registration fee for participants: 70 euros', 'frais d’inscription cités', f);
f = lireFaits(ev({ texte_source: 'Le cinéma Fiction Réserver Tarif plein : 7,50€, réduit : 6€ Samedi 09 janvier 2027 à 19h30' }));
ok(f.prix === 'Tarif plein : 7,50€, réduit : 6€', 'citation du prix sans la date qui suit', f);
f = lireFaits(ev({ texte_source: 'Il défend une éducation gratuite et démocratique.' }));
ok(f.gratuit === undefined, '« éducation gratuite » n’est pas un prix', f);
f = lireFaits(ev({ texte_source: 'Le corpus offre un accès libre et gratuit à 202 textes édités.' }));
ok(f.gratuit === undefined, '« accès gratuit à 202 textes » n’est pas un prix', f);
f = lireFaits(ev({ texte_source: 'This event is free and open to the public.' }));
ok(f.gratuit === true, 'free and open to the public', f);
f = lireFaits(ev({ texte_source: 'Entrée libre.', gratuit: false, prix: '10 €' }));
ok(f.gratuit === undefined, 'le prix de la source n’est jamais remplacé', f);

// ------------------------------------------------------------------ visio
f = lireFaits(ev({ en_ligne: true, texte_source: 'Lien de connexion : https://univ-reunion-fr.zoom.us/j/86527546059 Contact' }));
ok(f.visio_lien === 'https://univ-reunion-fr.zoom.us/j/86527546059', 'lien Zoom relevé', f);
f = lireFaits(ev({ en_ligne: true, lien: 'https://meet.google.com/abc-defg-hij', texte_source: 'https://meet.google.com/abc-defg-hij' }));
ok(!f.visio_lien, 'pas de doublon quand le lien de la fiche est déjà la salle', f);

// ------------------------------------------------------------------ horaire
f = lireFaits(ev({ texte_source: 'Mittwoch, 13.01.2027, 17 Uhr, Willers-Bau. Vor dem Vortrag findet ab 16:30 Uhr ein Kaffeetrinken statt.' }));
ok(f.heure_debut === '17:00', 'heure du vortrag, pas celle du café', f);
f = lireFaits(ev({ date_debut: '2027-01-10', texte_source: 'Projection à 15h30. Film également programmé le Samedi 6 février à 20h30.' }));
ok(f.heure_debut === '15:30', 'une heure d’un autre jour est écartée', f);
f = lireFaits(ev({ date_debut: '2027-03-17', texte_source: 'Atelier 2027-03-17T14:00:00+00:00 2027-03-17T17:30:00+00:00 CIIMAR' }));
ok(f.heure_debut === '14:00' && f.heure_fin === '17:30', 'heures ISO d’un agenda', f);
f = lireFaits(ev({ date_debut: '2027-03-05', seances: ['2027-03-05', '2027-04-02', '2027-05-07'], texte_source: '5 mars, 15h-17h. 2 avril, 15h-17h. 7 mai, 15h-17h.' }));
ok(f.heure_debut === '15:00' && f.heure_fin === '17:00', 'séances : la plage la plus fréquente', f);
f = lireFaits(ev({ source: 'localist', texte_source: 'Doors open at 6:00 pm.' }));
ok(!f.heure_debut, 'Localist : aucune heure lue dans la description', f);
f = lireFaits(ev({ heure_debut: '10:00', texte_source: 'de 14h à 16h' }));
ok(!f.heure_debut, 'l’heure de la source n’est jamais remplacée', f);

// ------------------------------------------------------------------ journée d'un appel
const ap = (x: Partial<Source>) => ev({ type: 'appel', date_limite: '2027-01-20', date_debut: '2027-01-20', ...x });
f = lireFaits(ap({ texte_source: 'Date limite de soumission des résumés : 20 janvier 2027. Notification aux auteurs : 11 février 2027. Tenue de la journée d’étude : 24 avril 2027' }));
ok(f.journee_debut === '2027-04-24', 'date de la journée, pas celle de la notification', f);
f = lireFaits(ap({ texte_source: 'au plus tard le 20 janvier et le texte de la communication de 5 pages minimum le 01 février 2027.' }));
ok(!f.journee_debut, 'date d’envoi du texte écartée', f);
f = lireFaits(ap({ texte_source: 'Programme définitif : 30 janvier 2027. Tenue de la journée d’études : Février 2027' }));
ok(!f.journee_debut, '« Programme définitif » n’est pas la journée', f);
f = lireFaits(ap({ texte_source: 'La journée d’Études se tiendra le 27 septembre 2027, à la Faculté des Lettres.' }));
ok(f.journee_debut === '2027-09-27', 'se tiendra le …', f);
f = lireFaits(ap({ titre: 'Bauhüttennetzwerke im 19. und 20. Jahrhundert (Munich, 31 Mar-2 Apr 27)', source: 'ical-europe', texte_source: '' }));
ok(f.journee_debut === '2027-03-31' && f.journee_fin === '2027-04-02' && f.journee_lieu === 'Munich', 'titre arthist sur deux mois', f);
f = lireFaits(ap({ titre: 'Fashion and Care (Ghent, 8-10 Nov 27)', source: 'ical-europe' }));
ok(f.journee_debut === '2027-11-08' && f.journee_fin === '2027-11-10', 'titre arthist', f);
f = lireFaits(ap({ texte_source: 'Colloque international, Université de Pau, 18‑19 novembre 2027.' }));
ok(f.journee_debut === '2027-11-18' && f.journee_fin === '2027-11-19', 'tiret insécable', f);
f = lireFaits(ap({ titre: 'Hybridations (revue Regards)', source: 'fabula' }));
ok(!f.journee_lieu, 'une revue entre parenthèses n’est pas un lieu', f);
f = lireFaits(ap({ titre: 'Nouveaux chantiers (RUCHE)', source: 'fabula' }));
ok(!f.journee_lieu, 'un sigle seul n’est pas un lieu', f);
f = lireFaits(ap({ titre: 'Les figures d’autorité (Montauban)', source: 'fabula' }));
ok(f.journee_lieu === 'Montauban', 'ville en fin de titre Fabula', f);

// ------------------------------------------------------------------ doublons
const c = (x: Partial<Candidat>): Candidat => ({ id: 'x', titre: '', type: 'seminaire', source: 's', lien: '', date_debut: '2027-01-21', date_limite: null, ville: '', lieu: '', heure_debut: '', en_ligne: false, ...x });
ok(titreNu('H-Announce: CFP: Global Futures of Work [Announcement]') === 'Global Futures of Work', 'préfixes et suffixes des listes retirés', titreNu('H-Announce: CFP: Global Futures of Work [Announcement]'));
const m5 = c({ id: 'a', titre: 'Penser le maritime | 5', ville: 'Le Havre', heure_debut: '10:00', source: 'agendas-france' });
const m5b = c({ id: 'b', titre: 'Penser le maritime | 5 : Les rites de mort et de sociabilité en mer', ville: 'Le Havre', heure_debut: '10:00', source: 'recherche-web' });
ok(memeEvenement(m5, m5b), 'Penser le maritime 5 avec et sans sous-titre');
ok(!memeEvenement(m5, { ...m5b, id: 'c', date_debut: '2027-02-11', titre: 'Penser le maritime | 6' }), 'deux séances d’un cycle ne fusionnent jamais');
ok(!memeEvenement(m5, { ...m5b, id: 'd', heure_debut: '14:00', titre: 'Penser le maritime | 5' }), 'même titre le même jour à 4 h d’écart : deux séances');
ok(!memeEvenement(c({ id: 'e', titre: 'Research Colloquium: Law and Climate', ville: 'Oxford' }), c({ id: 'f', titre: 'Research Colloquium: Law and Climate', ville: 'Leeds' })), 'même titre dans deux villes : deux événements');
const a1 = c({ id: 'g', type: 'appel', date_limite: '2027-01-15', titre: 'Global Futures of Work: Reimagining Labor and Life', source: 'hnet' });
const a2 = c({ id: 'h', type: 'appel', date_limite: '2027-01-15', titre: 'H-Announce: CFP: Global Futures of Work: Reimagining Labor and Life [Announcement]', source: 'listes-diffusion' });
ok(memeEvenement(a1, a2), 'appel H-Net et H-Announce');
ok(!memeEvenement(a1, { ...a2, date_limite: '2027-02-15' }), 'deux dates limites : deux appels');
ok(!memeEvenement(c({ id: 'i', type: 'appel', date_limite: '2027-01-15', titre: 'International Political Sociology in global disorder', lien: 'https://absp.be/appels' }),
  c({ id: 'j', type: 'appel', date_limite: '2027-01-15', titre: 'Ethnographie de l’écologisation des industries', lien: 'https://absp.be/appels' })), 'une même page pour deux appels différents');
const film = c({ id: 'k', titre: 'Le Robot sauvage', source: 'culture-c04', oeuvre: 'film', ville: 'Paris', lieu: 'Forum des images', heure_debut: '15:00', lien: 'https://forumdesimages.fr/a' });
ok(memeEvenement(film, { ...film, id: 'l', heure_debut: '', lien: 'https://forumdesimages.fr/a' }), 'même séance sous deux identifiants');
ok(!memeEvenement(film, { ...film, id: 'm', lieu: 'Cinéma Le Grand Action', lien: 'https://legrandaction.com/b' }), 'même film dans deux salles : deux séances');
// Titre chapeau : ressemble à deux panels qui ne se ressemblent pas : il reste, et les panels aussi.
const chap = [
  c({ id: 'p0', type: 'appel', date_limite: '2027-01-25', titre: 'Rural History 2027 (EURHO, Koper)', source: 'recherche-themes' }),
  c({ id: 'p1', type: 'appel', date_limite: '2027-01-25', titre: 'Between City and Countryside: Urban Agriculture in Europe (Rural History 2027, EURHO, Koper)', source: 'listes-diffusion' }),
  c({ id: 'p2', type: 'appel', date_limite: '2027-01-25', titre: 'Beyond the Model Farm: Livestock Buildings (Rural History 2027, EURHO, Koper)', source: 'listes-diffusion' }),
];
const rc = trouverDoublons(chap);
ok(rc.size === 0, 'un titre chapeau ne fond pas les panels d’un congrès', [...rc]);
const r = trouverDoublons([m5, m5b, a1, a2]);
ok(r.get('a') === 'b' && r.get('h') === 'g', 'la fiche la plus riche est gardée (sous-titre, source)', [...r]);

console.log(echecs ? `\n${echecs} échec(s)` : '\nTout est bon.');
process.exit(echecs ? 1 : 0);
