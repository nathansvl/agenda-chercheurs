// F4 et F9 (passe à l'aveugle C3, 24/12/2026) : lieux faux et doublons. Cas réels des testeurs (Z1-08 Tulle pour
// Jacob-Bellecombette, Z6-07 Versailles pour Guyancourt, Z7-08 tout Paris au même point, Z1 et Z7 le même événement de
// deux sources, Z2-10 un cycle et sa séance), puis ce qui ne doit pas bouger. Sans base ; --reseau interroge aussi la Base
// adresse nationale (gratuite, sans clé).
// Lancer : npx tsx tests/c3-lieux-doublons.test.ts [--reseau]
import { codePostal, adresseDe, coordsAdresse, pointAdresse } from '../collecte/geocoder-fr.mjs';
import { villeDuBloc } from '../collecte/listes/extraire.mjs';
import { memeEvenement, trouverDoublons, type Candidat } from '../src/lib/doublons';

let echecs = 0;
const ok = (cond: unknown, quoi: string, vu?: unknown) => { if (!cond) echecs++; console.log((cond ? 'ok    ' : 'ÉCHEC ') + quoi + (cond || vu === undefined ? '' : ' => ' + JSON.stringify(vu))); };

// ---------------------------------------------------------------- F4 : codes postaux
ok(codePostal('Campus Jacob-Bellecombette, Amphithéâtre 19000 73000 JACOB BELLECOMBETTE') === '73000', 'Z1-08 : l’amphithéâtre 19000 n’est pas un code postal (Tulle)', codePostal('Campus Jacob-Bellecombette, Amphithéâtre 19000 73000 JACOB BELLECOMBETTE'));
ok(codePostal('Salle 13001, 13001 Marseille') === '13001', 'salle et code postal identiques');
ok(codePostal('BP 42023, 10 rue Tréfilerie, 42100 Saint-Étienne') === '42100', 'boîte postale écartée');
ok(codePostal('Bureau 75012, 75005 Paris') === '75005', 'numéro de bureau écarté');
ok(codePostal('INHA, 2 rue Vivienne, Paris, 75002') === '75002', 'code postal après la ville');
ok(codePostal('3052, IRIF, bâtiment Sophie-Germain, 8 place Aurélie-Nemours, 75013 Paris') === '75013', 'IRIF : 75013');
ok(codePostal('Tél. 04 77 42 13 00') === '', 'un téléphone n’est pas un code postal');
ok(codePostal('Le Havre, 25 Rue Philippe Lebon, Le havre, France, 76600, France') === '76600', 'code postal nu');
// ---------------------------------------------------------------- F4 : adresse précise
ok(adresseDe('3052, IRIF, bâtiment Sophie-Germain, 8 place Aurélie-Nemours, 75013 Paris') === '8 place Aurélie-Nemours', 'Z7-08 : adresse de l’IRIF', adresseDe('3052, IRIF, bâtiment Sophie-Germain, 8 place Aurélie-Nemours, 75013 Paris'));
ok(adresseDe('LIP6, Sorbonne Université, 4 place Jussieu, 75005 Paris') === '4 place Jussieu', 'adresse du LIP6');
ok(adresseDe('Amphithéâtre 19000 73000 JACOB BELLECOMBETTE') === '', 'pas de voie : pas d’adresse');
ok(adresseDe('Salle 3, bâtiment A') === '', 'une salle n’est pas une adresse');
// ---------------------------------------------------------------- F4 : ville d'un nom d'université
ok(villeDuBloc('en salle 434  à l’université Versailles Saint Quentin en Yvelines') === '', 'Z6-07 : « université Versailles Saint Quentin » ne dit pas Versailles');
ok(villeDuBloc('Séminaire à Versailles, salle 3') === 'Versailles', 'Versailles écrit pour lui-même reste');
ok(villeDuBloc('Journée à Lyon, Université Lyon 2') === 'Lyon', 'la ville écrite à part reste, même avec une université du même nom');

// ---------------------------------------------------------------- F9 : doublons à la collecte
const c = (x: Partial<Candidat>): Candidat => ({ id: 'x', titre: '', type: 'conference', source: 'agendas-france', lien: '', date_debut: '2027-01-08', date_limite: null, ville: '', lieu: '', heure_debut: '', en_ligne: false, ...x });
const stEt = c({ id: 'frag-d70c384ccbc5b3', titre: 'Conférence "Pour un statut juridique des déplacés environnementaux et climatiques"', lieu: "Université Jean Monnet, Maison de l'Université, Salle des spectacles - RdC, 10 rue Tréfilerie, 42023 Saint-Etienne", ville: 'Saint-Etienne', heure_debut: '14:30', lat: 45.43, lon: 4.37, lien: 'https://cercrid.univ-st-etienne.fr/x.html' });
const lyon = c({ id: 'frag-753db7b52fa85c', titre: 'Pour un statut juridique des déplacés environnementaux et climatiques', ville: 'Lyon', heure_debut: '14:30', lat: 45.758, lon: 4.835, lien: 'https://www.msh-lse.fr/agenda/pour-un-statut-juridique/' });
ok(memeEvenement(stEt, lyon), 'Z1 : déplacés climatiques, Saint-Étienne avec adresse et Lyon sans adresse : même événement');
ok(trouverDoublons([stEt, lyon]).get('frag-753db7b52fa85c') === 'frag-d70c384ccbc5b3', 'Z1 : la fiche qui donne l’adresse est gardée');
ok(!memeEvenement(stEt, { ...lyon, heure_debut: '18:00' }), 'même titre à une autre heure : pas le même');
ok(!memeEvenement(stEt, { ...lyon, lieu: 'MSH Lyon Saint-Étienne, 14 avenue Berthelot, 69007 Lyon' }), 'deux adresses dans deux villes : pas le même');
ok(!memeEvenement(c({ id: 'a', titre: 'Séminaire du laboratoire', ville: 'Lyon', heure_debut: '14:00' }), c({ id: 'b', titre: 'Séminaire du laboratoire', ville: 'Grenoble', heure_debut: '14:00', lieu: '1 rue X, 38000 Grenoble' })), 'titre court dans deux villes : pas le même');
const b1 = c({ id: 'icaleu-d0c53a8f935f7e', source: 'labos-rnsr', type: 'colloque', titre: 'Colloquium du Loria : Emily M. Bender', lieu: 'Amphithéâtre du Loria', ville: 'Vandœuvre-lès-Nancy', heure_debut: '13:30', date_debut: '2027-01-12', lat: 48.6616, lon: 6.1626, lien: 'https://www.loria.fr/event/colloquium-du-loria-emily-m-bender/' });
const b2 = c({ id: '2027-01-12-loria-colloquium-bender-38f8e2', source: 'agenda-surveille', titre: 'Loria Colloquium : Emily M. Bender', lieu: 'Amphithéâtre du Loria', ville: 'Nancy', heure_debut: '13:30', date_debut: '2027-01-12', lat: 48.6881, lon: 6.1713, lien: 'https://www.loria.fr/event/colloquium-du-loria-emily-m-bender/' });
ok(memeEvenement(b1, b2), 'Z7 : colloquium Bender à Nancy et à Vandœuvre-lès-Nancy : même événement');
ok(!memeEvenement(b1, { ...b2, titre: 'Colloquium du Loria : Agnieszka Rusinowska', lien: 'https://www.loria.fr/event/colloquium-du-loria-agnieszka-rusinowska/' }), 'deux colloquiums du Loria le même jour : pas le même');
ok(!memeEvenement({ ...b1, lat: 43.6, lon: 1.44 }, { ...b2, lien: '' }), 'villes éloignées sans adresse commune : pas le même');

// ---------------------------------------------------------------- --reseau : Base adresse nationale
if (process.argv.includes('--reseau')) {
  const p = await coordsAdresse('3052, IRIF, bâtiment Sophie-Germain, 8 place Aurélie-Nemours, 75013 Paris', '75013', { lat: 48.859, lon: 2.347 });
  ok(p && Math.abs(p.lat - 48.827) < 0.005 && Math.abs(p.lon - 2.381) < 0.005, 'Z7-08 : IRIF au 8 place Aurélie-Nemours (Paris 13e), pas au centre de Paris', p);
  const q = await coordsAdresse('4 place Jussieu, 75005 Paris', '75005', { lat: 48.859, lon: 2.347 });
  ok(q && Math.abs(q.lat - 48.846) < 0.005, 'LIP6 place Jussieu', q);
  ok((await coordsAdresse('8 place Aurélie-Nemours, 75013 Paris', '75013', { lat: 45.76, lon: 4.83 })) === null, 'un point d’adresse à plus de 15 km de la commune est refusé');
  const ihp = await pointAdresse('Amphithéâtre Hermite (Institut Henri Poincaré)', 'Paris', { lat: 48.859, lon: 2.347 });
  ok(ihp && Math.abs(ihp.lat - 48.845) < 0.005, 'IHP sans adresse écrite : 11 rue Pierre et Marie Curie', ihp);
  ok((await pointAdresse('Institut du monde arabe', 'Tourcoing', { lat: 50.72, lon: 3.16 })) === null, 'IMA à Tourcoing : pas l’adresse parisienne');
  const v = await pointAdresse('ENS, 45 rue d’Ulm', 'Paris', { lat: 48.859, lon: 2.347 });
  ok(v && Math.abs(v.lat - 48.842) < 0.005, 'voie sans code postal, avec la commune de la fiche', v);
}
console.log(echecs ? `\n${echecs} échec(s)` : '\nTous les cas passent.');
process.exit(echecs ? 1 : 0);
