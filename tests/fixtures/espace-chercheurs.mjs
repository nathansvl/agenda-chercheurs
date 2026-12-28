// 28/12/2026 (étanchéité stricte) : un test qui exerce le code des chercheurs hors requête nomme son espace, comme une
// tâche (ESPACE obligatoire, src/lib/espace.ts et collecte/espace-tache.mjs). À importer EN PREMIER : les modules qui lisent
// ESPACE à leur chargement (collecte/budget.mjs) le trouvent alors posé.
process.env.ESPACE = 'chercheurs';
