// @ts-check
import { defineConfig } from 'astro/config';
import vercel from '@astrojs/vercel';
import fs from 'node:fs';

// Instantané de l'agenda (01/12/2026, alerte Neon) : téléchargé du Blob par collecte/instantane-telecharger.mjs avant le
// build, puis embarqué dans la fonction ; sans lui, le site relit l'agenda dans Neon (src/lib/instantane.ts).
const INSTANTANE = 'instantane/agenda.bin.gz';

export default defineConfig({
  output: 'server',
  adapter: vercel({ includeFiles: fs.existsSync(INSTANTANE) ? [`./${INSTANTANE}`] : [] }),
  security: { checkOrigin: true },
  devToolbar: { enabled: false },
});
