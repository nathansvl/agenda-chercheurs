// F5 (passe à l'aveugle C3, 24/12/2026) : le compteur du trajet des réglages se contredisait (« à 3 h, 44, autant qu'avec
// 2 h ; à 1 h, 43 ; en revenant à 2 h, 48 », Z6 ; « 17 à 1 h, 38 à 3 h », Z7). Cause : les réglages s'enregistrent à chaque
// clic ; selon que l'enregistrement passait avant ou après le compteur, le classement d'Opus était jugé à jour ou périmé.
// Le compteur garde le classement tant que seul le trajet diffère. Mesure complète sur les profils C3 (instantané du
// 24/12) : travail-c3/sonde-trajet.ts du lot c3-interface. Ici, sans base ni réseau.
//   npx tsx tests/compteur-trajet.test.ts (code de sortie 1 en cas d'échec)
import { empreinteProfil, classementAJour, classementAJourHorsTrajet } from '../src/lib/classement';
import { profilVide } from '../src/lib/profil';

const ok = (c: unknown, m: string, d?: unknown) => { console.log(`${c ? 'OK ' : 'ÉCHEC'} ${m}${!c && d !== undefined ? ' : ' + JSON.stringify(d) : ''}`); if (!c) process.exitCode = 1; };
const p = { ...profilVide('essai'), discipline: 'informatique', mots: ['vérification formelle', 'Coq'], depart_libelle: 'Paris', transport: 'train', temps_max_min: 120, temps_exception_min: 120, suivies: ['Xavier Leroy'], langue: 'fr' } as any;
const emp = empreinteProfil(p);

ok(classementAJour(p, emp) && classementAJourHorsTrajet(p, emp), 'F5 : même profil, classement à jour');
for (const [lib, x] of [
  ['1 h', { temps_max_min: 60, temps_exception_min: 60 }],
  ['3 h, exceptionnel 5 h', { temps_max_min: 180, temps_exception_min: 300 }],
  ['voiture', { transport: 'voiture' }],
  ['les deux', { transport: 'les_deux', temps_max_min: 420, temps_exception_min: 420 }],
  ['sans TGV', { sans_tgv: true }],
] as const) {
  const q = { ...p, ...x };
  ok(!classementAJour(q, emp), `F5 : ${lib} : l'empreinte stricte change (le classement est à refaire pour l'agenda)`);
  ok(classementAJourHorsTrajet(q, emp), `F5 : ${lib} : pour le compteur, le classement reste valable`);
}
// Dans l'autre sens : un classement fait à 3 h sans TGV vaut pour le compteur à 2 h avec tous les trains.
const fait3h = empreinteProfil({ ...p, temps_max_min: 180, temps_exception_min: 240, sans_tgv: true });
ok(classementAJourHorsTrajet(p, fait3h), 'F5 : quel que soit le trajet pour lequel le classement a été fait');
for (const [lib, x] of [
  ['un sujet de plus', { mots: [...p.mots, 'théorie des types'] }],
  ['une autre personne', { suivies: ['Gérard Huet'] }],
  ['un autre domaine', { discipline: 'mathématiques' }],
  ['une autre ville de départ', { depart_libelle: 'Lyon' }],
] as const) ok(!classementAJourHorsTrajet({ ...p, ...x }, emp), `F5 : ${lib} : le classement reste périmé`);
ok(!classementAJourHorsTrajet(p, null) && !classementAJourHorsTrajet(p, 'abcdef0123456789'), 'F5 : sans classement ou empreinte inconnue : périmé');
