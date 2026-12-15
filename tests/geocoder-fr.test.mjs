// E7 (passe C2, 15/12/2026) : la Sorbonne placée dans les Ardennes, le LIP6 en Gironde, un séminaire du Havre rangé à Caen.
//   node tests/geocoder-fr.test.mjs           (règles seules, sans réseau)
//   node tests/geocoder-fr.test.mjs --reseau  (et la Base adresse nationale)
import { nomCompatible, lieuConnu, distanceKm, coordsFrance, webinaireSansLieu } from '../collecte/geocoder-fr.mjs';
let echecs = 0;
const verifier = (ok, quoi) => { if (!ok) echecs++; console.log((ok ? 'ok    ' : 'ÉCHEC ') + quoi); };

verifier(nomCompatible('Lyon', 'Lyon 7e'), 'Lyon 7e donne Lyon');
verifier(nomCompatible('Lyon 7e Arrondissement', 'Lyon 7e'), 'Lyon 7e donne Lyon 7e Arrondissement');
verifier(nomCompatible('Saint-Étienne', 'St Etienne'), 'St Etienne donne Saint-Étienne');
verifier(!nomCompatible('Sorbon', 'Sorbonne'), 'Sorbonne ne donne pas Sorbon');
verifier(!nomCompatible('Salles', 'Salle 105'), 'Salle 105 ne donne pas Salles');
verifier(!nomCompatible('La Vallée', 'Marne-La-Vallée'), 'Marne-la-Vallée ne donne pas La Vallée (Charente-Maritime)');
verifier(!nomCompatible('Saint-Martin-la-Plaine', 'La Plaine-Saint-Denis'), 'La Plaine-Saint-Denis ne donne pas Saint-Martin-la-Plaine (Loire)');
verifier(!nomCompatible('Porto-Vecchio', 'Porto'), 'Porto ne donne pas Porto-Vecchio');
verifier(nomCompatible('Annecy', 'Annecy-Le-Vieux'), 'Annecy-le-Vieux donne Annecy');
verifier(nomCompatible('Saint-Paul-lès-Durance', 'Saint-Paul-Lez-Durance'), 'Lez et lès');
verifier(lieuConnu('Sorbonne, Bibliothèque Boutruche')?.ville === 'Paris', 'Sorbonne : Paris');
verifier(lieuConnu('Salle 105, LIP6, 4 place Jussieu')?.ville === 'Paris', 'Jussieu : Paris');
verifier(lieuConnu('Campus Condorcet, bâtiment nord')?.ville === 'Aubervilliers', 'Campus Condorcet : Aubervilliers');
verifier(lieuConnu('Université Paris-Saclay') === null, 'un lieu inconnu ne donne rien');
verifier(Math.abs(distanceKm({ lat: 48.85, lon: 2.35 }, { lat: 45.76, lon: 4.84 }) - 392) < 5, 'Paris-Lyon : environ 392 km');
verifier(webinaireSansLieu('From collaborative projects to an ERC Synergy Grant webinar', ''), 'webinaire sans lieu : en ligne');
verifier(webinaireSansLieu('Webinaire du GDR', 'Zoom'), 'webinaire sur Zoom : en ligne');
verifier(!webinaireSansLieu('Webinaire hybride', 'Salle 2, 12 rue de la Paix'), 'webinaire avec une salle : pas en ligne seul');
verifier(!webinaireSansLieu('Séminaire de webinarisation', ''), 'mot plus long : non');

if (process.argv.includes('--reseau')) {
  const pres = (p, lat, lon) => !!p && distanceKm(p, { lat, lon }) < 15;
  const cas = [
    ['Sorbonne', 'Sorbonne Université (Paris)', 48.85, 2.34, 'Fabula « Sorbonne » : Paris, pas Sorbon (Ardennes)'],
    ['Salle 105', 'Salle 105, LIP6, 4 place Jussieu', 48.85, 2.35, 'Sciencesconf « Salle 105 » au LIP6 : Paris, pas Salles (Gironde)'],
    ['Caen', 'Le Havre, Université Le Havre Normandie, 25 Rue Philippe Lebon, Le havre, France, 76600, France', 49.49, 0.11, 'lieu au Havre (76600) rangé à Caen : Le Havre'],
    ['Lyon 7e', '', 45.76, 4.84, 'Lyon 7e : Lyon'], ['Lyon', '14 avenue Berthelot, Lyon 7e', 45.75, 4.84, 'Lyon : Lyon'],
    ['Saint-Denis', 'MSH Paris Nord', 48.93, 2.36, 'Saint-Denis : la métropole'],
    ['Montpellier', '', 43.61, 3.87, 'Montpellier : Montpellier'],
  ];
  for (const [ville, lieu, lat, lon, quoi] of cas) {
    const p = await coordsFrance(ville, lieu, '');
    verifier(pres(p, lat, lon), `${quoi} => ${JSON.stringify(p)}`);
  }
  verifier(await coordsFrance('Salle 105', '', '') === null, 'Salle 105 seule : aucun point');
  for (const v of ['Marne-La-Vallée', 'Toronto', 'Londres', 'Rabat']) { const p = await coordsFrance(v, '', ''); verifier(!p || nomCompatible(p.ville, v), `${v} : pas de commune voisine par le nom => ${JSON.stringify(p)}`); }
}
console.log(echecs ? `${echecs} échec(s)` : 'tout est bon');
process.exit(echecs ? 1 : 0);
