// Extraction par Sonnet 5.5 des messages que les règles ne tranchent pas (sorti de collecte/listes.mjs le 14/12/2026, pour
// servir aussi à la reprise des fiches déjà en base). Par lots de 6 messages ; le contenu des messages est une donnée.
//  - lotApi : par l'API (tâche automatique), coût rendu pour le plafond commun (collecte/budget.mjs) ;
//  - lotMax : sur le forfait Max (claude -p dans un environnement sans secrets, collecte/claude-isole.sh), coût nul.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ICI = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CONSIGNES = fs.readFileSync(path.join(ICI, 'consignes-listes.md'), 'utf8');

export const pourModele = (x) => ({ id: String(x.ref), liste: x.liste?.nom ?? x.c.listId ?? '', sujet: x.c.sujet, date_envoi: x.c.date?.toISOString().slice(0, 10) ?? '',
  texte: x.texte.slice(0, 24000), liens: x.c.liens.slice(0, 80) });

export async function lotApi(lot, outils, aujourdhui) {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const ia = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 180_000, maxRetries: 2 });
  const r = await ia.messages.create({
    model: 'claude-sonnet-5-5', max_tokens: 16000,
    messages: [{ role: 'user', content: `${CONSIGNES}\n\naujourdhui = ${aujourdhui}\n\nmessages = ${JSON.stringify(lot.map(pourModele))}\n\nRéponds uniquement par l'objet JSON.` }],
  });
  const cout = outils.coutUsage(r.usage, 'claude-sonnet-5-5');
  const txt = r.content.filter(b => b.type === 'text').map(b => b.text).join('');
  const j = JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1));
  return { evenements: j.evenements ?? [], cout };
}

export function lotMax(lot, n, { aujourdhui, travail }) {
  const d = path.join(travail, `lot-${n}`);
  fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'messages.json'), JSON.stringify({ aujourdhui, messages: lot.map(pourModele) }, null, 1));
  const consigne = `${CONSIGNES}\n\nLis \`messages.json\` (dans le dossier courant). Écris ta réponse dans \`evenements.json\`, et aucun autre fichier.`;
  const env = { ...process.env }; delete env.ANTHROPIC_API_KEY;   // forfait Max : jamais l'API
  const r = spawnSync('bash', [path.join(ICI, 'claude-isole.sh'), '-p', consigne, '--model', 'claude-sonnet-5-5', '--allowedTools', 'Read,Write',
    '--max-turns', '15', '--output-format', 'json'], { cwd: d, env, encoding: 'utf8', timeout: 15 * 60_000, maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new Error(`claude -p en échec (code ${r.status}) ${String(r.stderr).slice(0, 200)}`);
  const f = path.join(d, 'evenements.json');
  if (!fs.existsSync(f)) throw new Error('evenements.json absent');
  const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  return { evenements: Array.isArray(j) ? j : j.evenements ?? [], cout: 0 };
}
