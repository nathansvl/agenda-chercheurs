// Base Neon tenue éveillée le lundi, jour du mail des chercheurs (28/12/2026, choix de Nathan : environ 0,35 $ par lundi).
// cadrage/reprise-24-12/lenteurs-28-12.md, point 0 : les inscrits cliquent des heures après le mail, quand Neon s'est
// rendormi (veille après 5 min sans requête), et le premier clic attend 2,7 s le réveil.
// Moyen retenu : une requête « select 1 » toutes les 4 minutes, du passage du mail (7 h en hiver, 8 h en été, comme
// mail-semaine.yml) à 20 h, heure de Paris. Le réglage de Neon n'est jamais touché (suspend_timeout_seconds = 0, soit la veille
// par défaut après 5 min, relevé le 28/12/2026 par l'API) : si une étape échoue, la base se rendort d'elle-même au bout de
// 5 minutes. Aucun chemin ne la laisse allumée en permanence : ce script s'arrête à 20 h, au plus tard après 285 minutes,
// et la tâche qui le lance est coupée par GitHub au bout de 300 minutes. Les autres jours, il ne fait rien.
// Décision D6 du 22/12 (pas d'Always-on) maintenue.
// Usage : node collecte/neon-eveil.mjs            (mêmes variables que collecte/budget.mjs : rôle role_collecte)
//         node collecte/neon-eveil.mjs --essai N  (N requêtes à 5 s d'écart, n'importe quel jour, pour vérifier)
//         node collecte/neon-eveil.mjs --plan     (dit seulement ce qu'il ferait maintenant, sans se connecter)
import { pathToFileURL } from 'node:url';
import { connexion } from './budget.mjs';

const INTERVALLE_MS = 4 * 60_000, DUREE_MAX_MIN = 285, FIN_H = 20, JOUR_ENVOI = 1; // lundi
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const essai = arg('--essai') ? Math.max(1, Math.min(5, Number(arg('--essai')) || 1)) : 0;

/** Heure décimale et jour (0 = dimanche) à Paris. */
export function aParis(t) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(f.formatToParts(t).map((x) => [x.type, x.value]));
  return { jour: new Date(`${p.year}-${p.month}-${p.day}T00:00:00Z`).getUTCDay(), heure: Number(p.hour) + Number(p.minute) / 60 };
}
/** Minutes à tenir la base éveillée à partir de maintenant (0 : rien à faire). */
export function minutesAEveiller(t) {
  const { jour, heure } = aParis(t);
  if (jour !== JOUR_ENVOI || heure >= FIN_H || heure < 5) return 0;
  return Math.min(DUREE_MAX_MIN, Math.floor((FIN_H - heure) * 60));
}

async function ping() {
  const c = connexion();
  const t0 = Date.now();
  try { await c.connect(); await c.query('select 1'); return `${Date.now() - t0} ms`; }
  catch (e) { return `échec (${e.message})`; }
  finally { try { await c.end(); } catch {} }
}

const horo = () => new Date().toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris' });
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (essai) {
    for (let i = 1; i <= essai; i++) { console.log(`${horo()} essai ${i}/${essai} : ${await ping()}`); if (i < essai) await new Promise((r) => setTimeout(r, 5000)); }
    process.exit(0);
  }
  const min = minutesAEveiller(new Date());
  if (process.argv.includes('--plan') || !min) {
    console.log(min ? `${horo()} : base tenue éveillée ${min} min` : `${horo()} : pas un lundi entre 5 h et 20 h (Paris), rien à faire`);
    process.exit(0);
  }
  const fin = Date.now() + min * 60_000;
  console.log(`${horo()} : base tenue éveillée jusqu'à ${new Date(fin).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris' })} (une requête toutes les 4 min)`);
  let n = 0, echecs = 0;
  while (Date.now() < fin) {
    const r = await ping(); n++;
    if (r.startsWith('échec')) { echecs++; console.log(`${horo()} : ${r}`); } else if (n % 15 === 1) console.log(`${horo()} : requête ${n}, ${r}`);
    const attente = Math.min(INTERVALLE_MS, fin - Date.now());
    if (attente > 0) await new Promise((r) => setTimeout(r, attente));
  }
  console.log(`${horo()} : fin, ${n} requêtes dont ${echecs} en échec ; Neon se remet en veille 5 min après la dernière.`);
}
