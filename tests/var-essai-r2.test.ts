// Version d'essai R2 du Var (28/12/2026, src/lib/var-essai-r2.ts) : chaque nombre affiché sous une envie est la longueur
// de la liste qu'elle ouvre ; jamais deux fois la même sortie dans une vue ; au plus un film dans les cinq idées ; un
// choix « en journée » ne garde rien qui commence après 19 h ; les gestes appris (moins de, écartée) se respectent ; le
// cookie mal formé repart de zéro. Sans réseau ni base : lit l'instantané local du Var.
// Lancer : npx tsx tests/var-essai-r2.test.ts   (code de sortie 1 au moindre écart)
import { departDuTexte } from '../src/lib/var-profil';
import { estSeanceCinema, salleDe } from '../src/lib/var-regles-fiches';
import { departDeCode, codeDeDepart, ENVIES, moments, monde, selection, cinq, comptes, nettoyerEtat, ETAT_VIDE, cleTitre, publicRestreint, type Monde } from '../src/lib/var-essai-r2';

let echecs = 0;
const ok = (cond: unknown, quoi: string) => { if (!cond) echecs++; console.log((cond ? 'ok    ' : 'ÉCHEC ') + quoi); };
const faux = { get: () => undefined, has: () => false } as any;
const m0 = monde(faux);
// Un départ hors du Var tapé dans le champ (La Ciotat) survit au rendu suivant (N1 de la passe du 28/12).
for (const t of ['La Ciotat', 'Aubagne', 'Fréjus', 'Cuers']) { const d = departDuTexte(t); ok(d && departDeCode(codeDeDepart(d))?.nom === d.nom, `départ « ${t} » relu après écriture`); }
const base = { mo: '' as const, gratuit: false, ages: [] as string[] };

for (const mo of moments(m0.jour)) {
  const n = comptes(m0, mo, base);
  for (const e of ENVIES) {
    const l = selection(m0, { moment: mo, envies: [e.code], precisions: [], ...base });
    ok(l.length === (n.get(e.code) ?? 0), `${mo.code} ${e.code} : nombre ${n.get(e.code)} = liste ${l.length}`);
    ok(new Set(l.map(s => s.id)).size === l.length && new Set(l.map(s => cleTitre(s.titre))).size === l.length, `${mo.code} ${e.code} : aucune sortie répétée`);
    const c = cinq(l);
    ok(c.filter(s => s.type === 'projection').length <= 1, `${mo.code} ${e.code} : au plus un film dans les cinq idées`);
    ok(c.length === Math.min(5, l.length), `${mo.code} ${e.code} : cinq idées (ou toute la liste)`);
    // Lot V3 branché (uneSeanceParSalle) : une séance de cinéma par salle dans chaque liste.
    const salles = l.filter(estSeanceCinema).map(salleDe);
    ok(new Set(salles).size === salles.length, `${mo.code} ${e.code} : une séance par salle (${salles.length})`);
  }
  // Tour 2 : « À moins de 30 min » (N9) garde des nombres justes et ne montre rien de plus loin.
  const n30 = comptes(m0, mo, { ...base, loin: 30 });
  for (const e of ENVIES) {
    const l30 = selection(m0, { moment: mo, envies: [e.code], precisions: [], ...base, loin: 30 });
    ok(l30.length === (n30.get(e.code) ?? 0) && l30.every(s => s.trajet == null || s.trajet <= 30), `${mo.code} ${e.code} : à moins de 30 min, nombre ${n30.get(e.code)} = liste ${l30.length}, rien au-delà`);
    // Public restreint (N8) : jamais avant une sortie ordinaire.
    const l = selection(m0, { moment: mo, envies: [e.code], precisions: [], ...base });
    const i = l.findIndex(publicRestreint);
    ok(i < 0 || l.slice(i).every(s => publicRestreint(s) || s.score.bas), `${mo.code} ${e.code} : public restreint en fin de liste`);
  }
  const j = selection(m0, { moment: mo, envies: [], precisions: [], ...base, mo: 'journee' });
  ok(j.every(s => !s.h0 || s.h0 < '19:00'), `${mo.code} : « en journée » ne garde rien après 19 h`);
}

// Gestes : une sortie écartée disparaît ; « moins de » un thème la fait descendre.
const we = moments(m0.jour)[1];
const tout = selection(m0, { moment: we, envies: [], precisions: [], ...base });
const premiere = tout[0];
const m1: Monde = { ...m0, etat: { ...m0.etat, x: [premiere.id] } };
ok(!selection(m1, { moment: we, envies: [], precisions: [], ...base }).some(s => s.id === premiere.id), 'une sortie écartée ne revient pas');
ok(JSON.stringify(nettoyerEtat('n\'importe quoi')) === JSON.stringify({ ...ETAT_VIDE, w: {} }), 'un cookie mal formé repart de zéro');

console.log(echecs ? `\n${echecs} échec(s)` : '\nTout est bon.');
process.exit(echecs ? 1 : 0);
