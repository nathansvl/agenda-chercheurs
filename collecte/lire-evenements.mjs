// Lecture stricte d'un fichier d'événements écrit par un agent (evenements.json, verifies.json).
// 30/11/2026 (C2) : un fichier au mauvais format passait pour vide (« rien à relire ») : ses pages étaient marquées analysées
// et ses thèmes faits pendant 30 jours, et les événements perdus. Désormais :
//   - {"evenements": [...]} ou une simple liste [...] sont acceptés (la liste seule est réécrite sous la forme attendue) ;
//   - un fichier absent ou vide de contenu compte comme « rien trouvé » ;
//   - tout autre contenu (JSON cassé, objet sans liste) est un échec.
//   node collecte/lire-evenements.mjs <fichier>
// Code de sortie : 0 au moins un événement (le nombre est affiché), 2 aucun (fichier absent, vide ou liste vide), 1 format
// inattendu.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function lireEvenements(fichier) {
  if (!fs.existsSync(fichier)) return { etat: 'absent', evenements: [] };
  const brut = fs.readFileSync(fichier, 'utf8');
  if (!brut.trim()) return { etat: 'absent', evenements: [] };
  let j;
  try { j = JSON.parse(brut); } catch (e) { return { etat: 'illisible', motif: 'JSON illisible : ' + e.message, evenements: [] }; }
  if (Array.isArray(j)) return { etat: 'ok', liste: true, evenements: j };
  if (j && typeof j === 'object' && Array.isArray(j.evenements)) return { etat: 'ok', liste: false, evenements: j.evenements };
  return { etat: 'illisible', motif: 'ni liste, ni {"evenements": [...]}', evenements: [] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const fichier = process.argv[2];
  const r = lireEvenements(fichier);
  if (r.etat === 'illisible') { console.error(`${fichier} : format inattendu (${r.motif}).`); process.exit(1); }
  // La liste seule est remise sous la forme attendue, pour l'agent de relecture et pour l'import.
  if (r.liste) fs.writeFileSync(fichier, JSON.stringify({ evenements: r.evenements }, null, 1));
  console.log(r.evenements.length);
  process.exit(r.evenements.length ? 0 : 2);
}
