// Coûts et dons de la page Qui est derrière (14/12/2026) : mois affichés, repli sans chiffre, jamais de 0 inventé, bornes
// du mois à l'heure de Paris, abonnements fixes. Sans réseau ni base.
// Usage : npx tsx tests/couts-dons.test.ts   (code de sortie 1 au moindre écart)
import './fixtures/espace-chercheurs.mjs';  // espace nommé (28/12/2026)
import { moisAAfficher, paragrapheCoutsDons, type CoutsDons } from '../src/lib/couts-dons';
import { debutMoisParis, moisAConsiderer, fixesUsd, versEuros } from '../collecte/couts-dons.mjs';
import { traduire } from '../src/i18n';
import fs from 'node:fs';

let echecs = 0;
const ok = (cond: boolean, msg: string) => { console.log((cond ? 'ok    ' : 'ÉCHEC ') + msg); if (!cond) echecs++; };

const d14 = new Date('2026-12-14T20:00:00Z');
const base: CoutsDons = { genere_le: '2026-12-14T18:40:00Z', mois: [
  { mois: '2026-12', complet: false, couts_eur: 108, dons_eur: 0 },
  { mois: '2026-11', complet: true, couts_eur: 64, dons_eur: 0 },
] };
ok(moisAAfficher(base, d14).map(m => m.mois).join() === '2026-12', 'décembre 2026 : mois en cours seul (novembre avant le compte Stripe)');
ok(moisAAfficher(null, d14).length === 0, 'sans fichier : rien');
ok(moisAAfficher(base, new Date('2026-12-18T20:00:00Z')).length === 0, 'fichier de plus de 3 jours : rien');
ok(moisAAfficher({ ...base, mois: [{ ...base.mois[0], dons_eur: null }] }, d14).length === 0, 'dons inconnus : aucun chiffre');
const fev: CoutsDons = { genere_le: '2027-02-03T18:40:00Z', mois: [
  { mois: '2027-02', complet: false, couts_eur: 12, dons_eur: 5 }, { mois: '2027-01', complet: true, couts_eur: 70, dons_eur: 30 }] };
ok(moisAAfficher(fev, new Date('2027-02-03T20:00:00Z')).map(m => m.mois).join() === '2027-02,2027-01', 'février 2027 : janvier complet ajouté');

const fr = paragrapheCoutsDons(traduire('fr'), 'fr', base, d14);
ok(/décembre 2026/.test(fr) && /108\s€/.test(fr) && /0\s€/.test(fr) && fr.includes('href="/soutenir"'), `phrase fr : ${fr.replace(/<[^>]+>/g, '')}`);
const repli = paragrapheCoutsDons(traduire('en'), 'en', null, d14);
ok(!/\d/.test(repli.replace(/<[^>]+>/g, '')) && repli.includes('/soutenir'), `repli en sans chiffre : ${repli.replace(/<[^>]+>/g, '')}`);
for (const l of ['de', 'es', 'it'] as const) {
  const p = paragrapheCoutsDons(traduire(l), l, base, d14);
  ok(!p.includes('couts.') && /108/.test(p), `phrase ${l} : ${p.replace(/<[^>]+>/g, '')}`);
}

ok(debutMoisParis(2026, 12).toISOString() === '2026-11-30T23:00:00.000Z', 'début de décembre à Paris (hiver)');
ok(debutMoisParis(2027, 7).toISOString() === '2027-06-30T22:00:00.000Z', 'début de juillet à Paris (été)');
const m = moisAConsiderer(new Date('2027-01-01T00:30:00Z'));
ok(m[0].mois === '2027-01' && m[1].mois === '2026-12', 'le 1er janvier à 1 h 30 de Paris : janvier en cours, décembre précédent');
const config = JSON.parse(fs.readFileSync('collecte/couts-fixes.json', 'utf8'));
ok(Math.abs(fixesUsd(config) - (20 + 10.99 / 12)) < 1e-9, 'abonnements fixes : Vercel 20 $ + domaine 10,99 $ / 12');
// Taux de la BCE du 14/12/2026 (0,93 € pour 1 $) : 125,37 $ en tout.
ok(versEuros(104.45 + fixesUsd(config)) === 117, 'décembre : 104,45 $ d\'IA + fixes = 117 €');

console.log(echecs ? `${echecs} écart(s)` : 'tout est bon');
process.exit(echecs ? 1 : 0);
