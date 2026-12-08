// @ts-check
import { defineConfig } from 'astro/config';
import vercel from '@astrojs/vercel';
import fs from 'node:fs';

// Instantané de l'agenda (01/12/2026, alerte Neon) : téléchargé du Blob par collecte/instantane-telecharger.mjs avant le
// build, puis embarqué dans la fonction ; sans lui, le site relit l'agenda dans Neon (src/lib/instantane.ts).
// 049 (espaces, 08/12/2026) : un fichier par espace (agenda.bin.gz pour les chercheurs, agenda-<espace>.bin.gz sinon).
const INSTANTANES = fs.existsSync('instantane') ? fs.readdirSync('instantane').filter(f => /^agenda(-[a-z0-9-]+)?\.bin\.gz$/.test(f)).map(f => `./instantane/${f}`) : [];

export default defineConfig({
  output: 'server',
  adapter: vercel({ includeFiles: INSTANTANES }),
  security: { checkOrigin: true },
  devToolbar: { enabled: false },
});
