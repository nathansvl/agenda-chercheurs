// Réveil de la base avant une tâche planifiée (03/12/2026).
// Neon met la base en veille quand personne ne s'en sert ; au réveil, il lui arrive de répondre
// « The endpoint is taking longer than expected to become active » au premier essai (ia-themes du 03/12 à 18 h :
// échec en 1 min 15 avant le moindre appel d'IA, alors que les six passages précédents avaient réussi).
// Cette étape se connecte et réessaie (6 fois, 20 s d'écart) ; les étapes suivantes trouvent la base éveillée.
// Usage : node collecte/reveil-base.mjs   (mêmes variables que collecte/budget.mjs)
import { connexion } from './budget.mjs';

const ESSAIS = 6, ATTENTE_MS = 20_000;
for (let i = 1; i <= ESSAIS; i++) {
  const c = connexion();
  try {
    await c.connect();
    await c.query('select 1');
    await c.end();
    console.log(`Base éveillée (essai ${i}/${ESSAIS}).`);
    process.exit(0);
  } catch (e) {
    try { await c.end(); } catch {}
    console.log(`Essai ${i}/${ESSAIS} : ${e.message}`);
    if (i < ESSAIS) await new Promise((r) => setTimeout(r, ATTENTE_MS));
  }
}
console.error('La base ne répond toujours pas après 6 essais.');
process.exit(1);
