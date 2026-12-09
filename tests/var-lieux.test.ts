// Lieux de départ du Var (09/12/2026) : quartiers OpenStreetMap ajoutés (L'Ayguade manquait au premier passage), noms
// de rues de la BAN retirés, « Vouliez-vous dire… ? » pour un nom mal tapé.
// Usage : npx tsx tests/var-lieux.test.ts (code de sortie 1 au moindre écart ; aucune lecture de la base, aucun réseau).
import { chercherLieux, lieuDuTexte, lieuxProches, libelle, LIEUX } from '../src/lib/var-lieux';
import { departDuTexte, departsProches } from '../src/lib/var-profil';

let echecs = 0;
const ok = (c: boolean, m: string) => { console.log((c ? 'ok    ' : 'ÉCHEC ') + m); if (!c) echecs++; };

// Texte tapé, nom attendu (début), commune attendue : trouvé en suggestion (premier) ET retenu à l'envoi sans script.
const attendus: [string, RegExp, string][] = [
  ['ayguade', /^L'Ayguade$/, 'Hyères'],
  ["l'ayguade", /^L'Ayguade$/, 'Hyères'],
  ['L’Ayguade', /^L'Ayguade$/, 'Hyères'],
  ['giens', /^Giens$/, 'Hyères'],
  ['porquerolles', /Porquerolles$/, 'Hyères'],
  ['les borrels', /Borrels$/, 'Hyères'],
  ['la capte', /^La Capte$/, 'Hyères'],
  ['le pradet', /^Le Pradet$/, 'Le Pradet'],
  ['83400', /^Hyères$/, 'Hyères'],
  ['port-cros', /Port-Cros$/, 'Hyères'],
  ['levant', /Levant|Héliopolis/, 'Hyères'],
];
for (const [q, nom, commune] of attendus) {
  const p = chercherLieux(q, 8)[0];
  ok(!!p && nom.test(p.nom) && p.commune === commune, `« ${q} » propose d'abord ${p ? libelle(p) : 'rien'}`);
  const l = lieuDuTexte(q);
  ok(!!l && l.commune === commune, `« ${q} » envoyé sans script : ${l ? libelle(l) : 'rien'}`);
}
ok(departDuTexte("L'Ayguade, Hyères")?.nom === "L'Ayguade", '« L\'Ayguade, Hyères » (libellé choisi dans la liste) est retenu');

// Plus de noms de voies ni d'équipements
const voie = /^(rue|avenue|av|bd|boulevard|impasse|chemin|allée|allee|route|place|square|traverse|montée|résidence|residence|lotissement|parking|aire|za|zi|zac|rond[- ]point|quai|cours|passage|hlm|villa)\b/i;
ok(!chercherLieux('rue st pierre', 8).some(l => voie.test(l.nom)), '« rue st pierre » ne propose plus de rue');
ok(lieuDuTexte('rue st pierre') === null, '« rue st pierre » envoyé : refusé');
ok(!LIEUX.some(l => l.genre === 'l' && voie.test(l.nom)), 'aucun lieu-dit ne commence par un mot de voie ou d\'équipement');
ok(!LIEUX.some(l => /^(Impasse des Peirins|Residence les Parcs de la Fouasse|Aire du Lac)$/i.test(l.nom)), 'exemples de la BAN bruitée retirés');

// Vouliez-vous dire… ? : des lieux réels, jamais rien d'inventé
const proches: [string, RegExp][] = [['porquerole', /Porquerolles/], ['porqerolles', /Porquerolles/], ['aiguade', /Ayguade/],
  ['ayguad', /Ayguade/], ['borels', /Borrels/], ['hieres', /^Hyères/], ['la cappte', /La Capte/], ['giennes', /Giens/]];
for (const [q, re] of proches) {
  const l = lieuDuTexte(q) ? [lieuDuTexte(q)!] : lieuxProches(q);
  ok(l.some(x => re.test(x.nom)), `« ${q} » : trouvé ou proposé (${l.map(libelle).join(' ; ') || 'rien'})`);
}
ok(departsProches('aiguade').length > 0 && departsProches('aiguade').every(t => LIEUX.some(l => libelle(l) === t)), 'les propositions sont des libellés de la liste');
ok(lieuxProches('xqzwvk').length === 0, '« xqzwvk » : aucune proposition');
ok(lieuxProches('ab').length === 0, 'moins de 3 lettres : aucune proposition');

process.exit(echecs ? 1 : 0);
