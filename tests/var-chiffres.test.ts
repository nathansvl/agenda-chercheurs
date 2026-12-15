// L'agenda du Var en chiffres (15/12/2026, src/lib/var-chiffres.ts) : le compte des sorties des 30 prochains jours suit la
// règle écrite (datées dans la fenêtre, longues qui ouvrent dans la fenêtre, une seule fois par titre, commune et jour), et
// l'arrondi est celui de l'accueil des chercheurs. Sans réseau ni base : lit l'instantané local du Var.
// Lancer : npx tsx tests/var-chiffres.test.ts   (code de sortie 1 au moindre écart)
import { chiffresVar, JOURS_CHIFFRES } from '../src/lib/var-chiffres';
import { sortiesVar, ajouter } from '../src/lib/var-sorties';
import { plancher } from '../src/lib/chiffres-accueil';

let echecs = 0;
const ok = (cond: unknown, quoi: string) => { if (!cond) echecs++; console.log((cond ? 'ok    ' : 'ÉCHEC ') + quoi); };

// Arrondi (même fonction que les chercheurs) : exact sous 100, plancher au-dessus.
ok(plancher(87).exact && plancher(87).n === 87, 'arrondi : 87 reste 87');
ok(!plancher(241).exact && plancher(241).n === 200, 'arrondi : 241 devient « plus de 200 »');
ok(plancher(250).exact && plancher(250).n === 250, 'arrondi : 250 reste exact');

const c = chiffresVar();
if (!c) { console.log('ÉCHEC pas d\'instantané du Var en local (instantane/agenda-var.bin.gz)'); process.exit(1); }
ok(c.sorties > 0 && c.communes > 0, `chiffres : ${c.sorties} sorties dans ${c.communes} communes`);
ok(chiffresVar() === c, 'calcul gardé tant que le jour et l\'instantané ne changent pas');

// Recompte indépendant sur la liste complète de l'agenda.
const jour = c.jour, fin = ajouter(jour, JOURS_CHIFFRES - 1);
const toutes = sortiesVar(60).liste;
const dedans = toutes.filter(s => (!s.continu && s.jours.some(j => j >= jour && j <= fin)) || (s.continu && s.debut >= jour && s.debut <= fin));
ok(c.sorties <= dedans.length && c.sorties >= dedans.length - 10, `recompte : ${dedans.length} sorties avant dédoublonnage, ${c.sorties} après`);
ok(!toutes.some(s => s.continu && s.debut < jour && dedans.includes(s)), 'une exposition ouverte avant aujourd\'hui ne compte pas');
ok(!dedans.some(s => !s.continu && s.jours.every(j => j > fin)), 'une sortie au-delà de 30 jours ne compte pas');

console.log(echecs ? `${echecs} écart(s)` : 'Tout est bon.');
process.exit(echecs ? 1 : 0);
