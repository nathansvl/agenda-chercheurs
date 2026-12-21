// @ts-check
import { defineConfig } from 'astro/config';
import vercel from '@astrojs/vercel';
import fs from 'node:fs';
import { empreinteEtat } from './collecte/empreinte-code.mjs';

// Instantané de l'agenda (01/12/2026, alerte Neon) : téléchargé du Blob par collecte/instantane-telecharger.mjs avant le
// build, puis embarqué dans la fonction ; sans lui, le site relit l'agenda dans Neon (src/lib/instantane.ts).
// 049 (espaces, 08/12/2026) : un fichier par espace (agenda.bin.gz pour les chercheurs, agenda-<espace>.bin.gz sinon).
// 14/12/2026 : agenda préparé au build (collecte/etat-prepare.ts, src/lib/etat-prepare.ts), des fichiers etat-<jour>.bin et etat.json
// (quel fichier pour quel jour), embarqués de même ; l'empreinte du code construit est posée dans le bundle pour que le site ignore un état préparé
// par un autre code.
const INSTANTANES = fs.existsSync('instantane') ? fs.readdirSync('instantane').filter(f => /^(agenda(-[a-z0-9-]+)?\.bin\.gz|etat-\d{4}-\d{2}-\d{2}\.bin|etat\.json)$/.test(f)).map(f => `./instantane/${f}`) : [];

// 21/12/2026 (lenteur du premier /agenda d'une instance neuve) : l'entrée de la fonction ne charge le middleware qu'à la
// première requête ; or c'est lui qui lance la relecture de l'agenda préparé (src/lib/demarrage.ts). Cette extension ajoute à
// l'entrée construite (entry.mjs) le chargement du middleware dès la naissance de l'instance, sur Vercel seulement, et fait
// attendre la fin de cette préparation au chargement (l'instance est gelée entre deux invocations : rien ne tourne en fond). Si la
// forme de l'entrée change (version d'Astro), elle ne touche à rien et le dit : le middleware se charge alors comme avant.
/** @type {import('vite').Plugin} */
const demarrageALaNaissance = {
  name: 'aux-aguets-demarrage',
  enforce: 'post',
  renderChunk(code, chunk) {
    if (chunk.fileName !== 'entry.mjs') return null;
    const m = code.match(/import\("(\.\/virtual_astro_middleware[^"]*\.mjs)"\)/);
    if (!m) { console.warn('[demarrage] entrée sans chargement du middleware reconnu : préparation à la première requête'); return null; }
    return { code: code + `\n// Aux aguets (21/12/2026) : middleware chargé dès la naissance de l'instance (src/lib/demarrage.ts).\nif (process.env.VERCEL === "1") { try { await import("${m[1]}"); await Promise.race([globalThis.__auxAguetsDemarrage, new Promise((ok) => setTimeout(ok, 8000).unref())]); } catch {} }\n`, map: null };
  },
};

export default defineConfig({
  output: 'server',
  adapter: vercel({ includeFiles: INSTANTANES }),
  security: { checkOrigin: true },
  devToolbar: { enabled: false },
  vite: { define: { __EMPREINTE_ETAT__: JSON.stringify(empreinteEtat()) }, plugins: [demarrageALaNaissance] },
});
