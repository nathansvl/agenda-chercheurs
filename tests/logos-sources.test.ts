// Logos des sources connues (28/12/2026, src/data/logos-sources.ts) : chaque logo a son fichier dans public/, léger, avec
// ses dimensions vraies et un texte alternatif ; la liste de retrait est respectée ; le Var n'a aucun logo ; les textes
// existent dans les cinq langues et ne disent jamais « partenaires ». Sans réseau ni base.
// Lancer : npx tsx tests/logos-sources.test.ts   (code de sortie 1 au moindre écart)
import fs from 'node:fs';
import path from 'node:path';
import { LOGOS_SOURCES, RETRAITS, logosDe, ADRESSE_RETRAIT } from '../src/data/logos-sources';

let echecs = 0;
const ok = (cond: unknown, quoi: string) => { if (!cond) echecs++; console.log((cond ? 'ok    ' : 'ÉCHEC ') + quoi); };
const racine = path.resolve(import.meta.dirname, '..');

const liste = LOGOS_SOURCES.chercheurs;
ok(liste.length >= 8 && liste.length <= 16, `chercheurs : ${liste.length} logos (8 à 16 attendus)`);
ok(new Set(liste.map(l => l.code)).size === liste.length, 'codes uniques');
ok((LOGOS_SOURCES.var ?? []).length === 0 && logosDe('var').length === 0, 'Var : aucun logo');
let poids = 0;
for (const l of liste) {
  ok(l.alt.trim().length > 3 && !/logo de logo/i.test(l.alt), `${l.code} : texte alternatif « ${l.alt} »`);
  ok(l.source_fichier.startsWith('https://') && l.charte.trim().length > 0, `${l.code} : source et charte notées`);
  for (const f of [l]) {
    const p = path.join(racine, 'public', f.fichier);
    const existe = fs.existsSync(p);
    ok(existe, `${l.code} : ${f.fichier} présent`);
    if (!existe) continue;
    const o = fs.statSync(p).size; poids += o;
    ok(o < 40_000, `${l.code} : ${f.fichier} léger (${o} octets)`);
    if (f.fichier.endsWith('.svg')) {
      const s = fs.readFileSync(p, 'utf8');
      ok(!/<script|on[a-z]+=|xlink:href="(?!#)|href="http/i.test(s), `${l.code} : ${f.fichier} sans script ni ressource externe`);
      const vb = /viewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(s);
      ok(vb && Math.abs(Number(vb[1]) / Number(vb[2]) - f.largeur / f.hauteur) < 0.02, `${l.code} : proportions déclarées = viewBox`);
    }
  }
}
ok(poids < 200_000, `poids total des logos : ${poids} octets`);
// Retrait : un code ajouté à RETRAITS disparaît de la page.
const code = liste[0].code;
RETRAITS.push(code);
ok(!logosDe('chercheurs').some(l => l.code === code), `retrait : ${code} absent une fois listé`);
RETRAITS.pop();
ok(/^[a-z0-9.+-]+@auxaguets\.org$/.test(ADRESSE_RETRAIT), `adresse de retrait : ${ADRESSE_RETRAIT}`);
// Textes : cinq langues, aucune formule de partenariat.
for (const lg of ['fr', 'en', 'de', 'es', 'it']) {
  const d = JSON.parse(fs.readFileSync(path.join(racine, `src/i18n/lots/logos.${lg}.json`), 'utf8')) as Record<string, string>;
  ok(['logos.f1', 'logos.f2', 'logos.f3', 'logos.retrait', 'logos.retrait_objet'].every(k => d[k]), `${lg} : cinq clés`);
  ok(d['logos.f2'].includes('{n}') && d['logos.retrait'].includes('{adresse}'), `${lg} : variables {n} et {adresse}`);
  ok(!/partenaire|partner|socio|soutien|support|confian|trust|vertrau|fiducia/i.test(Object.values(d).join(' ')), `${lg} : aucune formule de partenariat`);
}
if (echecs) { console.log(`${echecs} échec(s)`); process.exit(1); }
console.log('tout est bon');
