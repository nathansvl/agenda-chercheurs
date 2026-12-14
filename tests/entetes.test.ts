// SEC06 (revue du 14/12/2026) : les en-têtes de sécurité de vercel.json (fichiers statiques, sw.js, coque prérendue de
// l'agenda) sont exactement ceux du middleware (src/lib/entetes.ts). Une valeur différente donnerait deux politiques selon
// la page. Usage : npx tsx tests/entetes.test.ts (code de sortie 1 en cas d'échec).
import fs from 'node:fs';
import { ENTETES } from '../src/lib/entetes';

const v = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const ok = (c: unknown, m: string) => { console.log(`${c ? 'OK ' : 'ÉCHEC'} ${m}`); if (!c) process.exitCode = 1; };
const bloc = (v.headers ?? []).find((h: any) => h.source === '/(.*)');
ok(bloc, 'vercel.json a un bloc headers pour tout le site');
const poses = Object.fromEntries((bloc?.headers ?? []).map((h: any) => [h.key, h.value]));
for (const [k, val] of Object.entries(ENTETES)) ok(poses[k] === val, `${k} identique au middleware`);
ok(Object.keys(poses).length === Object.keys(ENTETES).length, 'aucun en-tête de plus dans vercel.json');
ok(/frame-ancestors 'none'/.test(poses['Content-Security-Policy'] ?? ''), "frame-ancestors 'none' posé");
