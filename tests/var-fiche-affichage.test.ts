// Fiche d'une sortie du Var (09/12/2026) : ligne pratique, lieu précis, prix, réservation, centres d'intérêt, libellé du
// lien vers la page. Une information inconnue est absente, jamais « non communiqué » ni « payant » par défaut.
// Lancer : npx tsx tests/var-fiche-affichage.test.ts
import { NOEUDS } from '../src/lib/var-themes';
import { pratique, lieuPrecis, lienPageDit, nomsThemes, prixDit, reservationDite, type SortieVue } from '../src/lib/var-sorties';

let echecs = 0;
const ok = (cond: unknown, quoi: string) => { if (!cond) echecs++; console.log((cond ? 'ok    ' : 'ÉCHEC ') + quoi); };

const base = {
  id: 'x', titre: 'Concert', type: 'concert', typeNom: 'Concert', familleNom: '', familles: [], ville: 'Hyères', lieu: '', resume: '',
  lien: 'https://exemple.org', debut: '2026-12-12', fin: null, heure: '', jours: ['2026-12-12'], continu: false, enfants: false,
  gratuit: null, prix: '', trajet: 10, approx: false, producteur: 'Office', source_maj: null, moment: '', weekEnd: true, source: 'ot',
  themes: [], public: 'tout', ages: null, lieuPrecis: '', reservation: null, phrase: '', phraseOrigine: '', themesNoms: [],
} as unknown as SortieVue;

// Fiche complète
const complete = { ...base, heure: '20 h 30', lieuPrecis: lieuPrecis('Église Saint-Louis, Place de la République, 83400 Hyères', 'Hyères'),
  prix: 'De 8 à 12 €', gratuit: false, reservation: { etat: 'reservation', lien: 'https://billets.exemple.org', tel: '04 94 00 00 00' } } as SortieVue;
ok(complete.lieuPrecis === 'Église Saint-Louis, Place de la République', `lieu précis sans code postal ni commune (${complete.lieuPrecis})`);
const p = pratique(complete);
ok(p.join(' | ') === '20 h 30 | Église Saint-Louis, Place de la République | De 8 à 12 € | Sur réservation au 04 94 00 00 00', `ligne pratique complète (${p.join(' | ')})`);
ok(lienPageDit(complete) === "Page de l'événement", 'fiche complète : lien « Page de l\'événement »');

// Fiche pauvre : rien de connu
ok(pratique(base).length === 0, 'fiche pauvre : ligne pratique vide (rien d\'inventé)');
ok(lienPageDit(base) === "Horaires et tarifs sur la page de l'événement", 'fiche pauvre : le lien prend le relais');
ok(prixDit(base) === '', 'prix inconnu : rien, ni « payant » ni « non communiqué »');
ok(!JSON.stringify(pratique(base)).includes('communiqu'), 'jamais « non communiqué »');

// Cas partiels
ok(lienPageDit({ ...base, heure: '14 h' } as SortieVue) === "Tarifs sur la page de l'événement", 'heure connue, prix inconnu');
ok(lienPageDit({ ...base, gratuit: true } as SortieVue) === "Horaires sur la page de l'événement", 'gratuit connu, heure inconnue');
ok(prixDit({ ...base, gratuit: true } as SortieVue) === 'Gratuit', 'gratuit selon la source : « Gratuit »');
ok(reservationDite({ reservation: { etat: 'libre', lien: '', tel: '' } }) === 'Sans réservation', 'libre sans prix connu : « Sans réservation », jamais « Entrée libre » à côté de « Tarifs sur la page » (W1)');
ok(reservationDite({ reservation: { etat: 'libre', lien: '', tel: '' }, gratuit: true }) === '', 'libre et gratuit : « Gratuit » suffit');
ok(reservationDite({ reservation: { etat: '', lien: 'https://b.org', tel: '' } }) === '', 'billetterie seule : aucun état affiché (le lien suffit)');
ok(lieuPrecis('Hyères', 'Hyères') === '' && lieuPrecis('83400 Hyères', 'Hyères') === '', 'lieu égal à la commune : rien');
ok(lieuPrecis('Salle Benoîte-Groult', 'Hyères') === 'Salle Benoîte-Groult', 'salle seule gardée');
ok(pratique({ ...complete }, { heure: false })[0] !== '20 h 30', 'heure retirée quand elle est déjà affichée');

// Centres d'intérêt : noms, plus précis d'abord, sans code inconnu
const noms = nomsThemes(['inconnu.zzz']);
ok(noms.length === 0, 'code de thème inconnu ignoré');
const fin = NOEUDS.find(n => n.niveau === 3) ?? NOEUDS.find(n => n.niveau === 2)!;
const n2 = nomsThemes([fin.parent!, fin.code]);
ok(n2.length === 1 && n2[0] === fin.nom, `parent couvert par l'enfant : seul « ${fin.nom} » affiché (${n2.join(', ')})`);

console.log(`\n${echecs} écart(s)`);
process.exit(echecs ? 1 : 0);
