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

export default defineConfig({
  output: 'server',
  adapter: vercel({ includeFiles: INSTANTANES }),
  security: { checkOrigin: true },
  devToolbar: { enabled: false },
  vite: { define: { __EMPREINTE_ETAT__: JSON.stringify(empreinteEtat()) } },
});
