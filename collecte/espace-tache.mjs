// Espace d'une tâche (28/12/2026, étanchéité stricte, décision de Nathan ; audit cadrage/audit-organisation-28-12.md, F1).
// Une tâche, un script de collecte ou un envoi nomme son espace par la variable ESPACE (chercheurs, var…). Absent ou
// inconnu, la tâche s'arrête AVANT toute lecture ou écriture, avec un message clair : jamais de repli silencieux sur
// « chercheurs ». La base fait la même chose de son côté (068_espace_obligatoire.sql : app.espace() lève une erreur
// quand le réglage manque). Seules les pages déduisent l'espace du nom d'hôte (src/lib/espace.ts, espaceDeHote).
import fs from 'node:fs';

const CONFIG = JSON.parse(fs.readFileSync(new URL('../src/data/espaces.json', import.meta.url), 'utf8'));
/** Espaces déclarés dans src/data/espaces.json. */
export const ESPACES_CONNUS = Object.keys(CONFIG).filter(k => !k.startsWith('_'));

/** Espace nommé par la variable ESPACE ; lève une erreur s'il est absent ou inconnu. */
export function espaceTache(valeur = process.env.ESPACE) {
  const e = String(valeur ?? '').trim();
  const liste = ESPACES_CONNUS.map(x => `ESPACE=${x}`).join(' ou ');
  if (!e) throw new Error(`ESPACE absent : une tâche doit nommer son espace (${liste}). Rien n'a été lu ni écrit.`);
  if (!ESPACES_CONNUS.includes(e)) throw new Error(`ESPACE « ${e} » inconnu (espaces de src/data/espaces.json : ${ESPACES_CONNUS.join(', ')}). Rien n'a été lu ni écrit.`);
  return e;
}

/** Pose l'espace de la tâche sur la session (app.espace, règles par ligne de 049). attendu : la tâche ne sert que cet
 *  espace, et refuse de tourner dans un autre. Renvoie l'espace posé, relu dans la base. */
export async function poserEspace(c, attendu) {
  const e = espaceTache();
  if (attendu && e !== attendu) throw new Error(`cette tâche ne sert que l'espace « ${attendu} » (ESPACE=${e}). Rien n'a été lu ni écrit.`);
  const r = await c.query("select set_config('app.espace', $1, false) e", [e]);
  if (r.rows[0]?.e !== e) throw new Error(`app.espace vaut « ${r.rows[0]?.e} » au lieu de « ${e} » : arrêt.`);
  return e;
}
