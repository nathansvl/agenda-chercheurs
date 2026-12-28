// Règles des fiches du Var (V3, 28/12/2026, src/lib/var-regles-fiches.ts) : exclusions, heure cohérente avec le texte,
// heures à la minute près, jours des marchés, séances du jour, une séance de cinéma par salle et par jour.
// Lancer : npx tsx tests/var-regles-fiches.test.ts
import { exclusionVar, heureCoherente, heurePlausible, joursDuTexte, joursDits, joursDeGabarit, horaireDuJour, uneSeanceParSalle, autresFilmsDit } from '../src/lib/var-regles-fiches';

let echecs = 0;
const ok = (cond: unknown, quoi: string) => { if (!cond) echecs++; console.log((cond ? 'ok    ' : 'ÉCHEC ') + quoi); };

// Exclusions : chaque cas mesuré le 28/12/2026, et des voisins qui restent des sorties.
for (const t of ['Appel à candidature Marché des créateurs édition spéciale Saint-Valentin', 'Ce mois-ci, au cinéma Francis Veber',
  'Au cinéma Francis Veber, ce mois-ci…', 'JANVIER 2027 À LA BIBLIOTHÈQUE', 'ANNULE Feu d\'artifice Pierrefeu du Var', 'PERMANENCE ADECCO',
  'Webinaire Marque ESS "l\'économie en mieux"', 'Concert de Noël - annulé',
  'Besoin d\'informations sur votre future retraite ? Venez rencontrer l\'AGIRC ARRCO dans votre agence France Travail',
  'La CARSAT vous reçoit à la mairie', 'Info retraite à la Maison France Services',
  'Concours de crèches et de couronnes de Noël', '28ème édition du concours de décoration de sapins de Noël',
  'Concours de crèches provençales', 'Concours des maisons illuminées'])
  ok(exclusionVar({ titre: t }), `écartée : ${t} (${exclusionVar({ titre: t })})`);
for (const t of ['Commémoration de l\'appel du 18 juin 1940', 'Marché des créateurs édition spéciale Saint-Valentin', 'Concert : Folmer Club - Janvier',
  'Ciné-club : Le Plaisir', 'Mardi Liberté : Avril 2027', 'Les Fermes ouvertes',
  'Retraite aux flambeaux', 'Noël dans le village préféré des Français : retraite aux flambeaux et animation musicale',
  'Exposition de 130 crèches de Noël du monde', 'Crèche vivante pastorale', 'Concours Jeu Provençal National',
  'Concours de Jumping international de Gassin - Mai 2027', 'Ce soir, on soupe !', 'Décor de Noël à l\'Office de Tourisme de Cassis',
  'Les illuminations du Sarranier'])
  ok(!exclusionVar({ titre: t }), `gardée : ${t}`);

// Heure : Aire de Noël (flux à 10 h, texte « À 16h »), ouverture des portes, plage écrite, durée ignorée.
const aire = heureCoherente('10:00', '', '• À 16h : Spectacle « Saltimbanque » (durée 1h15) - Magie / humour');
ok(aire.corrigee && aire.h0 === '16:00', `Aire de Noël : 16 h et non 10 h (${aire.h0})`);
ok(!heureCoherente('20:00', '', 'Ouverture au public à 19h30').corrigee, 'ouverture des portes une demi-heure avant : heure gardée');
ok(!heureCoherente('10:00', '', '• De 10h à 12h30 et de 13h30 à 16h : Atelier. • À 17h30 : Boum').corrigee, 'heure écrite dans le texte : gardée');
ok(!heureCoherente('14:00', '', 'Exposition ouverte de 10 h à 18 h').corrigee, 'heure dans une plage écrite : gardée');
ok(!heureCoherente('08:00', '', 'Grand marché Horaires : 8h 13h.').corrigee, '« 8h 13h » : deux heures, pas 8 h 13');
ok(!heureCoherente('20:30', '', 'Spectacle (durée 1h20), tout public').corrigee, 'une durée n\'est pas une heure');
ok(!heurePlausible('14:48') && heurePlausible('17:25') && heurePlausible(''), 'heure à la minute près écartée, 17 h 25 gardée');

// Jours des marchés.
ok(joursDuTexte('Le marché provençal anime le centre-ville les mardis et samedis matin') === 'Le mardi et le samedi', 'mardis et samedis');
ok(joursDuTexte('Du jeudi 7 janvier au dimanche 1er décembre inclus') === '', 'une date n\'est pas un jour de marché');
ok(joursDuTexte('Retrouvez tous les jours le marché') === 'Tous les jours', 'tous les jours');
ok(joursDits({ titre: 'Le marché du Brusc', type: 'marche', continu: true, joursSemaine: ['jeudi'] }) === 'Le jeudi', 'jours donnés par la source');
ok(joursDits({ titre: 'Exposition Sempé', type: 'exposition', continu: true, resume: 'du mardi au dimanche' }) === '', 'pas de jour pour une expo');
const g = joursDeGabarit(['a', 'b', 'c'].map(id => ({ id, ville: 'Toulon', dit: 'Le lundi', origine: 'source' })).concat([{ id: 'd', ville: 'La Garde', dit: 'Le lundi', origine: 'source' }]));
ok(g.size === 3 && !g.has('d'), 'même jour copié sur trois marchés d\'une commune : écarté');

// Séances du jour et regroupement des films.
ok(horaireDuJour({ horaires: { '2027-01-02': ['20:30', '17:25'] } }, '2027-01-02') === '17 h 25 et 20 h 30', 'séances du jour en ordre');
const film = (id: string, lieu = 'Cinémas Olbia, 4 rue du Soldat Bellon, 83400 Hyères') => ({ id, titre: id, type: 'projection', source: 'culture-c37', lieu, ville: 'Hyères', lien: 'https://x/' + id });
const l = uneSeanceParSalle([film('A'), { id: 'm', titre: 'Marché', type: 'marche', ville: 'Hyères' }, film('B'), film('C'), film('R', 'Cinéma Le Royal, Toulon')], '2027-01-02');
ok(l.map(s => s.id).join(',') === 'A,m,R', `une séance par salle, ordre gardé (${l.map(s => s.id).join(',')})`);
ok(l[0].autresFilms?.map(f => f.titre).join(',') === 'B,C', 'les autres films rattachés au premier');
ok(autresFilmsDit(l[0]) === 'Et 2 autres films à « Cinémas Olbia » ce jour-là', autresFilmsDit(l[0]));
ok(!l[2].autresFilms, 'salle seule : rien de rattaché');

console.log(echecs ? `${echecs} échec(s)` : 'Tout est bon.');
if (echecs) process.exit(1);
