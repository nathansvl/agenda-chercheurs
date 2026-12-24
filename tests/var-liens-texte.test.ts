// AFF20 généralisé (reprise du 24/12/2026) : un lien du Var pris dans une phrase porte la classe « dans-texte », qui le
// garde en ligne. Sans elle, .lien-var est un inline-flex de 44 px : le lien part seul à la ligne et écarte sa ligne des
// autres (constat sur /reglages, « Voir le mail de cette semaine », et sur six autres phrases).
// Même famille (AFF16) : ponctuation haute jamais seule en début de ligne, dans les fiches (titres des sources, insecables)
// et dans la phrase du mail du jeudi des réglages (« d'intérêt : un coup de cœur » cassait avant les deux-points à 1280 px et plus).
// Lancer : npx tsx tests/var-liens-texte.test.ts   (code de sortie 1 au moindre écart)
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { insecables } from '../src/lib/var-sorties';

let echecs = 0;
const ok = (cond: unknown, quoi: string) => { if (!cond) echecs++; console.log((cond ? 'ok    ' : 'ÉCHEC ') + quoi); };

const fichiers = (d: string): string[] => readdirSync(d).flatMap(n => {
  const f = join(d, n);
  return statSync(f).isDirectory() ? fichiers(f) : f.endsWith('.astro') ? [f] : [];
});
// Un paragraphe dont le texte (une lettre au moins) précède un lien ou un bouton .lien-var sur la même ligne de source.
const phrase = /<p[^>]*>[^<]*\p{L}[^<]*<(?:a|button) class="lien-var(?: [^"]*)?"/gu;
let vus = 0;
for (const f of fichiers('src')) {
  for (const m of readFileSync(f, 'utf8').matchAll(phrase)) {
    vus++;
    ok(/\bdans-texte\b/.test(m[0]), `${f.replace(/\\/g, '/')} : lien dans une phrase en « dans-texte »`);
  }
}
ok(vus >= 7, `au moins 7 liens dans une phrase relevés (${vus})`);
const css = readFileSync('src/styles/var.css', 'utf8');
ok(/\.lien-var\.dans-texte\s*\{[^}]*display:\s*inline;[^}]*min-height:\s*0/.test(css), 'var.css : .lien-var.dans-texte en ligne, sans hauteur minimale');

const NB = '\u00a0';
ok(insecables('Entre Mer et mémoire : Une exploration') === `Entre Mer et mémoire${NB}: Une exploration`, 'insecables : deux-points accrochés au mot');
ok(insecables('Jazz ! Quoi ? Oui ; non') === `Jazz${NB}! Quoi${NB}? Oui${NB}; non`, 'insecables : ! ? ; accrochés');
ok(insecables('« Brassens »') === `«${NB}Brassens${NB}»`, 'insecables : guillemets français');
ok(insecables('10:00 et https://x.fr') === '10:00 et https://x.fr' && insecables('') === '', 'insecables : heure, lien et texte vide intacts');
ok(/insecables\(s\.titre\)/.test(readFileSync('src/components/var/CarteSortie.astro', 'utf8')), 'CarteSortie : titre passé par insecables');
ok(/insecables\(phrase\)/.test(readFileSync('src/components/var/CarteSortie.astro', 'utf8')) && /insecables\(resume\)/.test(readFileSync('src/components/var/CarteSortie.astro', 'utf8')), 'CarteSortie : phrase et résumé passés par insecables');
{ const c = readFileSync('src/components/var/CarteSortie.astro', 'utf8');
  ok(/insecables\(lieu\)/.test(c) && /insecables\(faits\)/.test(c) && /insecables\(infos\.join/.test(c) && c.includes(`Pour vous${NB}:`), 'CarteSortie : lieu, faits, infos pratiques et « Pour vous : » insécables'); }
ok(/insecables\(\(s\.phrase/.test(readFileSync('src/lib/var-mail-semaine.ts', 'utf8')), 'mail du jeudi : phrase passée par insecables');
ok(readFileSync('src/pages/var/reglages.astro', 'utf8').includes(`centres d'intérêt${NB}:`), 'reglages : « d\'intérêt : » insécable');
for (const f of ['src/lib/var-mail.ts', 'src/lib/var-mail-semaine.ts']) {
  const t = readFileSync(f, 'utf8');
  ok(!/h\((?:s|phare)\.titre\)/.test(t) && /h\(insecables\(/.test(t), `${f} : titres du mail passés par insecables`);
}

if (echecs) { console.log(`\n${echecs} échec(s)`); process.exit(1); }
console.log('\nTout est bon.');
