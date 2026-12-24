// Étiquetage des sorties du Var : les faux thèmes relevés par les testeurs V1 à V7 (09/12/2026), recopiés tels que la
// source les donne (titre, type, catégories, descriptif). Chaque cas dit le thème qui ne doit plus sortir et, quand il
// y en a un, celui qui doit rester. Sans réseau ni instantané.
// Lancer : npx tsx tests/var-etiquetage.test.ts   (code de sortie 1 au moindre écart)
import { themesParRegles, themesValides, sousDe, type Entree } from '../src/lib/var-themes';

let echecs = 0;
const ok = (cond: unknown, quoi: string) => { if (!cond) echecs++; console.log((cond ? 'ok    ' : 'ÉCHEC ') + quoi); };
const a = (codes: string[], p: string) => codes.some(c => sousDe(c, p));

const CAS: { e: Entree; interdit: string[]; attendu?: string[] }[] = [
  { e: { titre: 'Concours de la plus belle lettre au Père Noël', type: 'fete', categories: ['Concours / Tournois', 'famille:enfants'] }, interdit: ['sport'], attendu: ['fetes.noel'] },
  { e: { titre: 'Fête de Noël au TMO', type: 'fete', categories: ['Compétition sportive'] }, interdit: ['sport'], attendu: ['fetes.noel'] },
  { e: { titre: "Vertical'Art : Tournois Mario Kart", type: 'exposition', categories: ['famille:expos', 'famille:sport'] }, interdit: ['sport', 'arts'], attendu: ['jeux.video'] },
  { e: { titre: 'Spectacle de danse  - Les Étoiles de Noël', type: 'spectacle', categories: ['CulturalEvent', 'ShowEvent', 'TheaterEvent'],
    resume: 'Le 13 décembre à 15h à l’Oustau Calendal de Cassis, les enfants sont invités au spectacle LES ETOILES DE NOËL.' },
    interdit: ['sciences.astronomie', 'terroir.gastronomie'], attendu: ['scene.danse'] },
  { e: { titre: 'Tiwayo et Betsy Rose', type: 'concert', categories: ['Concert'] }, interdit: ['terroir'], attendu: ['musique'] },
  { e: { titre: 'POP HOP BAZAAR', type: 'marche', categories: ['Apéro, Brocante, Marché'] }, interdit: ['terroir.vin', 'musique'], attendu: ['terroir.brocante'] },
  { e: { titre: 'Concert live de Noël au Château de Chausse', type: 'concert', categories: ['SportsEvent'],
    resume: "Le Château de Chausse célèbre Noël avec un concert piano-voix du duo Miss Jake, au cœur de sa cuverie. Prolongez ce moment musical autour d'un apéritif festif accompagné des vins du domaine et des gourmandises des Gamelles de Papa." },
    interdit: ['terroir.vin', 'sport', 'patrimoine', 'musique.classique'], attendu: ['musique'] },
  { e: { titre: 'Cinéma - Opéra National de Paris "Le Lac des Cygnes "', type: 'projection', categories: ['Projection'] }, interdit: ['musique.lyrique'], attendu: ['cinema', 'scene.danse.ballet'] },
  { e: { titre: "Ciné-concert - 11e Prov'Oc : T'as perdu ta langue ? & Bastien Psaïla", type: 'concert', categories: ['Concert, Projection'] }, interdit: ['musique.classique'], attendu: ['cinema'] },
  { e: { titre: 'Marché Provençal - Centre-ville - La Londe les Maures', type: 'marche', categories: ['Market', 'SaleEvent'],
    resume: 'Chaque dimanche matin le marché Provençal de La Londe Les Maures vous invite à la flânerie et la gourmandise.' }, interdit: ['nature'], attendu: ['terroir.producteurs'] },
  { e: { titre: 'Noël à La Londe les Maures', type: 'fete', categories: ['Fête traditionnelle'] }, interdit: ['nature'], attendu: ['fetes.noel'] },
  { e: { titre: 'Le marché du vendredi au Pradet', type: 'marche', categories: ['Market', 'SaleEvent', 'SportsEvent'],
    resume: "Grand marché Horaires : 8h 13h. Lieu : Parkings du centre ville, Parc Cravéro, Parking A d'Afrique.." }, interdit: ['sport', 'musique', 'nature'], attendu: ['terroir.producteurs'] },
  { e: { titre: 'Challenge Marche Nordique', type: 'sport', categories: ['SPORTS'], resume: 'Organisé par les Randonneurs Seynois' }, interdit: ['terroir'], attendu: ['nature.randonnee.nordique'] },
  { e: { titre: "Récré kid's de Noël", type: 'sport', categories: ['SportsEvent', 'famille:enfants'],
    resume: 'La Récré Kids de Noël invite les enfants à vivre un moment magique ! Jeux, animations, rires et surprises seront au rendez-vous pour célébrer les fêtes dans la joie et la bonne humeur.' },
    interdit: ['sport'], attendu: ['fetes.noel'] },
  { e: { titre: 'Portes ouvertes de Noël', type: 'fete', categories: ['Animation dans les commerces, Apéro, Dégustation'] }, interdit: ['sport'], attendu: ['fetes.noel'] },
  { e: { titre: 'Théâtre/Marionnettes - Nocturne (Parade) - Théma #53', type: 'spectacle', categories: ['Théâtre', 'famille:enfants'] }, interdit: ['fetes.soirees'], attendu: ['scene.conte.marionnettes'] },
  { e: { titre: 'Loto de Noël du Carqueiranne Var Basket', type: 'fete', categories: ['Loto'] }, interdit: ['sport'], attendu: ['jeux.loto'] },
  { e: { titre: 'Visite guidée : Découverte de Cassis en français / anglais', type: 'visite', categories: ['Dans le village', 'Product', 'Visit'] }, interdit: ['langues'], attendu: ['patrimoine.visites'] },
  { e: { titre: 'Exposition de  peinture de Danielle Ommeval au Château de l\'Aumérade', type: 'exposition', categories: ['Exposition'] }, interdit: ['patrimoine'], attendu: ['arts.peinture'] },
  { e: { titre: 'NATURE MORTE', type: 'spectacle', resume: 'CIRQUE LE ROUX - Création 2026 Tout public, dès 7 ans / 1h20 Billetterie' }, interdit: ['nature'], attendu: ['scene.cirque'] },
  { e: { titre: 'Conférence environnement : "Acrobate de la nuit : La Pipistrelle commune"', type: 'conference', categories: ['Conférence / Débat / Rencontre'] }, interdit: ['scene'], attendu: ['idees.conferences'] },
  { e: { titre: "Cérémonie : Journée Nationale d'hommage aux Harkis et aux autres membres des formations supplétives", type: 'fete', categories: ['Commémoration'] }, interdit: ['pro'], attendu: ['fetes.commemorations'] },
  { e: { titre: 'Concert de Noël : Trompette et orgue', type: 'concert', categories: ['Concert', 'CulturalEvent', 'En ville', 'MusicEvent', 'Quartier Historique'] }, interdit: ['patrimoine'], attendu: ['musique.sacree.orgue'] },
  { e: { titre: 'Trail des Maures', type: 'sport', categories: ['Compétition sportive'] }, interdit: ['nature.randonnee'], attendu: ['sport.course.trail'] },
  // Ce qui doit continuer de marcher
  { e: { titre: 'Randonnée dans le massif des Maures', type: 'nature' }, interdit: [], attendu: ['nature.randonnee'] },
  { e: { titre: 'Soirée observation des étoiles au télescope', type: 'conference' }, interdit: [], attendu: ['sciences.astronomie'] },
  { e: { titre: 'Dégustation de vins au domaine', type: 'visite' }, interdit: [], attendu: ['terroir.vin'] },
  { e: { titre: 'Tournoi de rugby à 7', type: 'sport' }, interdit: [], attendu: ['sport.collectifs.rugby'] },
  { e: { titre: 'Opéra : La Traviata', type: 'concert' }, interdit: [], attendu: ['musique.lyrique'] },
  { e: { titre: 'Marché de Noël des créateurs', type: 'marche' }, interdit: [], attendu: ['terroir.noel'] },
];

for (const { e, interdit, attendu } of CAS) {
  const t = themesParRegles(e);
  ok(interdit.every(p => !a(t, p)) && (attendu ?? []).every(p => a(t, p)), `${e.titre} => ${t.join(', ') || '(rien)'}`);
}
// Les thèmes « par le sens » passent les mêmes garde-fous
ok(!themesValides(['nature.randonnee.massif'], { titre: 'Noël à La Londe les Maures', type: 'fete' }).length, 'par le sens : pas de randonnée pour une fête de La Londe-les-Maures');
ok(themesValides(['scene.danse'], { titre: 'Gala de fin d\'année', type: 'spectacle' }).length === 1, 'par le sens : un thème cohérent reste');

// 24/12/2026 : les collectes de déchets de Retrace (Surfrider) sont des nettoyages citoyens, pas des collectes de dons ;
// « Nettoyages citoyens » est un nœud de contexte, qui ne passe que par le titre : « collecte de déchets » y est un synonyme.
{
  const r = themesParRegles({ titre: '1ère collecte de déchets 2027 – Toulon – Port St-Louis et Plage de la Mitre', type: 'nature', categories: ['Environnement', 'Nettoyage de plage'] });
  ok(r.includes('nature.environnement.nettoyage') && !r.includes('solidarite.collectes'), `collecte de déchets => ${r.join(', ')}`);
  const d = themesParRegles({ titre: 'Collecte de jouets au profit du Secours populaire', type: 'fete' });
  ok(d.includes('solidarite.collectes') && !d.includes('nature.environnement.nettoyage'), `collecte de jouets => ${d.join(', ')}`);
}

if (echecs) { console.log(`\n${echecs} écart(s).`); process.exit(1); }
console.log('\nTout est bon.');
