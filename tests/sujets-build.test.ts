// Sujets des inscrits calculés au build (22/12/2026, décision D5 ; cadrage/reprise-22-12/build.md). Sans base : relit l'état
// préparé de instantane/ (npx tsx collecte/etat-prepare.ts d'abord) et vérifie, sur toutes les fiches :
//  1. pour chaque sujet rangé dans l'état, la réponse reprise de l'état est celle que le calcul donne (fiche copiée, donc
//     inconnue de l'état : calcul habituel) ;
//  2. un sujet absent de l'état (nouvel inscrit, sujet ajouté) retombe sur le calcul, avec la même réponse qu'avant ;
//  3. similarités : reprises pour une empreinte connue (mêmes octets), recalculées pour une empreinte modifiée.
// Usage : npx tsx tests/sujets-build.test.ts   (code 1 au moindre écart)
import fs from 'node:fs';
import path from 'node:path';

const { empreinteEtat } = await import('../collecte/empreinte-code.mjs');
process.env.EMPREINTE_ETAT = empreinteEtat();
const tri = await import('../src/lib/tri');
const et = await import('../src/lib/etat-prepare');

let echecs = 0;
const verifier = (ok: boolean, nom: string, detail = '') => { if (!ok) echecs++; console.log((ok ? 'ok    ' : 'ÉCHEC ') + nom + (detail ? ' : ' + detail : '')); };

const manif = JSON.parse(fs.readFileSync('instantane/etat.json', 'utf8')) as Record<string, string>;
const etat = et.decoderEtat(fs.readFileSync(path.join('instantane', manif[tri.aujourdhui()] ?? Object.values(manif)[0])));
verifier(etat.version === et.VERSION_ETAT && !!etat.sujets && etat.sujets.corr.size > 0, 'état préparé avec les sujets des inscrits', `${etat.sujets?.corr.size ?? 0} formes, ${etat.sujets?.sens.size ?? 0} empreintes`);
if (!etat.sujets) process.exit(1);

await tri.preparerAuDemarrage();
const d = tri.donneesPreparees();
verifier(!!d && d.prep.length === etat.prep.length, 'état repris par l\'instance', `${d?.prep.length} fiches`);
if (!d) process.exit(1);
// Fiches copiées : mêmes contenus, objets inconnus de l'état, donc calcul habituel.
const copies = d.prep.map(x => ({ ...x, champs: structuredClone(x.champs) }));
const comparer = (s: tri.Sujet) => {
  let diff = 0, trouves = 0;
  d.prep.forEach((x, i) => { const a = tri.correspond(s, x.champs), b = tri.correspond(s, copies[i].champs); if (a) trouves++; if (JSON.stringify(a) !== JSON.stringify(b)) diff++; });
  return { diff, trouves };
};

// 1. Sujets de l'état, reconstruits depuis leur clé (sujets simples : ni domaine ni traduction tirée des étiquettes).
let vus = 0, diffs = 0, tous = 0;
for (const k of etat.sujets.corr.keys()) {
  const [mot, , affichage, , proches, prochesTr, , domaine] = JSON.parse(k);
  if (domaine || prochesTr) continue;
  const exp = (affichage as [string, string][]).slice(1).map(([, t]) => t);
  const s = tri.construireSujet(mot, exp, (proches as { brut: string }[]).map(p => p.brut));
  if (tri.cleContenuSujet(s) !== k) continue;
  const r = comparer(s); vus++; diffs += r.diff; tous += r.trouves;
}
verifier(vus >= 10 && diffs === 0, 'réponses reprises de l\'état identiques au calcul', `${vus} sujets, ${tous} correspondances, ${diffs} écarts`);

// 2. Sujet absent de l'état : calcul habituel, même réponse.
const nouveau = tri.construireSujet('histoire du droit', ['legal history', 'histoire juridique du test zq'], ['histoire des institutions']);
verifier(!etat.sujets.corr.has(tri.cleContenuSujet(nouveau)), 'sujet de test absent de l\'état');
const rn = comparer(nouveau);
verifier(rn.diff === 0 && rn.trouves > 0, 'sujet absent : repli sur le calcul, réponses identiques', `${rn.trouves} correspondances`);
const domaine = tri.domainesDe('discipline imaginaire du test', [])[0];
verifier(comparer(domaine).diff === 0, 'domaine absent : repli sur le calcul');

// 3. Similarités.
const [cle, attendues] = etat.sujets.sens.entries().next().value!;
const b = Buffer.from(cle, 'base64'); const vec = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
let ecarts = 0;
d.prep.forEach((x, i) => { const a = tri.similarite(vec, x), c = tri.similarite(vec, copies[i]); if (a !== c || (a != null && a !== attendues[i])) ecarts++; });
verifier(ecarts === 0, 'similarités reprises de l\'état identiques au calcul', `${d.prep.length} fiches`);
const autre = Float32Array.from(vec); autre[0] = autre[0] === 0 ? 1 / 127 : 0;
const x0 = d.prep.find(x => x.vec)!;
let s0 = 0; for (let k = 0; k < x0.vec!.length; k++) s0 += x0.vec![k] * autre[k];
verifier(tri.similarite(autre, x0) === s0 / 127, 'empreinte modifiée : similarité recalculée');
const r0 = tri.rangSens(d, vec, tri.similarite(vec, x0)!);
verifier(r0 >= 0 && r0 < d.prep.length, 'rang par le sens', String(r0));

console.log(echecs ? `${echecs} échec(s)` : 'tout est bon');
process.exit(echecs ? 1 : 0);
