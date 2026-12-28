// SEC06 (revue du 14/12/2026) : les en-têtes de sécurité de vercel.json (fichiers statiques, sw.js, coque prérendue de
// l'agenda) sont exactement ceux du middleware (src/lib/entetes.ts). Une valeur différente donnerait deux politiques selon
// la page. Usage : npx tsx tests/entetes.test.ts (code de sortie 1 en cas d'échec).
// N18 (28/12/2026) : la Permissions-Policy dépend de l'hôte. vercel.json pose geolocation=(self) sur les hôtes du Var
// (condition has) et geolocation=() partout ailleurs (condition missing) ; on recompose les en-têtes vus par chaque hôte.
import fs from 'node:fs';
import { ENTETES, ENTETES_VAR, entetesDe } from '../src/lib/entetes';
import espaces from '../src/data/espaces.json';

const v = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const ok = (c: unknown, m: string) => { console.log(`${c ? 'OK ' : 'ÉCHEC'} ${m}`); if (!c) process.exitCode = 1; };
const hotesVar: string[] = (espaces as any).var.hotes;
const hotesChercheurs: string[] = (espaces as any).chercheurs.hotes;

// En-têtes que Vercel pose pour un hôte : tous les blocs « /(.*) » dont les conditions d'hôte sont remplies, dans l'ordre.
function posesPour(hote: string) {
  const r: Record<string, string> = {};
  const vrai = (c: any) => c.type === 'host' && c.value === hote;
  for (const b of v.headers ?? []) {
    if (b.source !== '/(.*)') continue;
    if ((b.has ?? []).some((c: any) => c.type !== 'host') || (b.missing ?? []).some((c: any) => c.type !== 'host')) continue;
    if (b.has && !b.has.every(vrai)) continue;
    if (b.missing && b.missing.some(vrai)) continue;
    for (const h of b.headers) { ok(!(h.key in r), `${hote} : ${h.key} posé une seule fois`); r[h.key] = h.value; }
  }
  return r;
}
ok(hotesVar.length > 0, 'le Var a au moins un hôte');
for (const [hotes, attendu, nom] of [[hotesVar, ENTETES_VAR, 'Var'], [hotesChercheurs, ENTETES, 'chercheurs']] as const) {
  for (const hote of hotes) {
    const poses = posesPour(hote);
    for (const [k, val] of Object.entries(attendu)) ok(poses[k] === val, `${hote} (${nom}) : ${k} identique au middleware`);
    ok(Object.keys(poses).length === Object.keys(attendu).length, `${hote} : aucun en-tête de plus dans vercel.json`);
    ok(/frame-ancestors 'none'/.test(poses['Content-Security-Policy'] ?? ''), `${hote} : frame-ancestors 'none' posé`);
  }
}
ok(/geolocation=\(self\)/.test(ENTETES_VAR['Permissions-Policy']), 'Var : géolocalisation ouverte à la page elle-même');
ok(/geolocation=\(\)/.test(ENTETES['Permissions-Policy']), 'chercheurs : géolocalisation bloquée');
ok(entetesDe('var') === ENTETES_VAR && entetesDe('chercheurs') === ENTETES && entetesDe(undefined) === ENTETES, 'entetesDe suit l\'espace');
// Les conditions d'hôte de vercel.json sont exactement les hôtes du Var (un hôte ajouté au Var sans vercel.json resterait bloqué).
const conds = new Set((v.headers ?? []).flatMap((b: any) => [...(b.has ?? []), ...(b.missing ?? [])]).map((c: any) => c.value));
ok([...conds].every(h => hotesVar.includes(h as string)) && hotesVar.every(h => conds.has(h)), 'conditions d\'hôte = hôtes du Var');
