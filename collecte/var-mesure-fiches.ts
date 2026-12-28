// Mesure de complétude des fiches du Var (V3, 28/12/2026), lecture seule de l'instantané local (instantane/agenda-var.bin.gz).
// Les détecteurs sont écrits ici, indépendants des règles qu'ils contrôlent (src/lib/var-regles-fiches.ts) : la même mesure
// sert avant et après la correction. Toutes les sorties à venir (horizon de 400 jours), telles que le site les reçoit.
// Usage : ESPACE=var npx tsx collecte/var-mesure-fiches.ts [--detail]
import { sortiesVar, duJour, type SortieVue } from '../src/lib/var-sorties';

const detail = process.argv.includes('--detail');
const r = sortiesVar(400);
const l = r.liste;
let regles: Record<string, any> = {};
if (!process.env.MESURE_SANS_REGLES) try { regles = await import('../src/lib/var-regles-fiches'); } catch { /* avant la V3 : pas de règles partagées */ }

const pc = (n: number, t: number) => `${n}/${t} (${t ? Math.round(100 * n / t) : 0} %)`;
const sans = (t: string) => (t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Heures écrites dans le texte (« à 16h », « de 10h à 12h30 ») ; une durée (« 1h10 », « durée 50 min ») n'en est pas une.
function heuresTexte(t: string) {
  const out: string[] = []; const plages: [string, string][] = [];
  const re = /(\d{1,2})\s?[hH](?:\s?(\d{2})(?!\s?[hH\d]))?(?!\d)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    const avant = sans(t.slice(Math.max(0, m.index - 12), m.index));
    if (/dur[ee]e\s*:?\s*\(?$|pendant\s*$|environ\s*$|\(\s*$/.test(avant)) continue;
    const h = Number(m[1]); if (h < 6 || h > 23) continue;
    out.push(`${String(h).padStart(2, '0')}:${m[2] ?? '00'}`);
  }
  const rp = /(\d{1,2})\s?h\s?(\d{2})?\s*(?:à|a|-|–|jusqu'à)\s*(\d{1,2})\s?h\s?(\d{2})?/gi;
  while ((m = rp.exec(t))) plages.push([`${m[1].padStart(2, '0')}:${m[2] ?? '00'}`, `${m[3].padStart(2, '0')}:${m[4] ?? '00'}`]);
  return { heures: [...new Set(out)], plages };
}
const contradiction = (s: SortieVue) => {
  if (!s.h0) return false;
  const { heures, plages } = heuresTexte(`${s.phrase ?? ''} ${s.resume ?? ''}`);
  if (!heures.length) return false;
  const mn = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
  // Une heure écrite dans l'heure qui précède (ouverture des portes) n'est pas une contradiction.
  return !heures.some(h => mn(h) <= mn(s.h0) && mn(s.h0) - mn(h) <= 60) && !plages.some(([a, b]) => a <= s.h0 && s.h0 <= b);
};
// Fausses sorties : la liste à contrôler, écrite ici à part de la règle (src/lib/var-regles-fiches.ts, EXCLUSIONS).
const FAUSSES: [string, RegExp][] = [
  ['appel à candidatures', /\bappel (a|à) (candidature|projet|benevole|bénévole|exposant|artiste|participation)/i],
  ['programme du mois', /\bce mois-ci\b|^(janvier|fevrier|février|mars|avril|mai|juin|juillet|aout|août|septembre|octobre|novembre|decembre|décembre) \d{4} (a|à) la /i],
  ['annulé', /^\s*annul[ée]e?s?\b|[-–(:]\s*annul[ée]e?s?\s*\)?\s*$/i],
  ['permanence', /^\s*permanence\b/i],
  ['webinaire', /^\s*webinaire/i],
  ['fermeture', /^\s*fermeture\b/i],
  ['caisse de retraite', /carsat|agirc|arrco|assurance retraite|votre future retraite/i],
  ['concours de crèches ou de décorations', /concours (de |des )?(creche|crèche|decoration|décoration)/i],
];
const fausse = (s: SortieVue) => FAUSSES.find(([, re]) => re.test(s.titre))?.[0] ?? '';
const MARCHE = /\bmarchés?(?![a-zà-ÿ])|brocante|vide[- ]?grenier|puces|braderie|vide[- ]?dressing/i;
const JOURS = /lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|tous les jours|chaque jour/i;
const estMarche = (s: SortieVue) => MARCHE.test(s.titre);
// Ce que la liste affiche pour le quand d'une sortie en continu (règle de la V3 si elle existe, sinon la date seule).
const quandContinu = (s: SortieVue) => s.joursDits ?? '';

const datees = l.filter(s => !s.continu);
const prix = l.filter(s => s.gratuit != null || !!s.prix);
const prixMontant = l.filter(s => s.gratuit !== true && !!s.prix);
const heureD = datees.filter(s => !!s.h0 || (s.horaires && Object.keys(s.horaires).length));
const heureTous = l.filter(s => !!s.h0 || (s.horaires && Object.keys(s.horaires).length));
const contra = l.filter(contradiction);
const faux = l.filter(s => fausse(s));
const marches = l.filter(s => s.continu && estMarche(s));
const marchesSansJour = marches.filter(s => !JOURS.test(quandContinu(s)));
const finEtrange = l.filter(s => (s.h1 && Number(s.h1.slice(3)) % 5 !== 0) || (s.h0 && Number(s.h0.slice(3)) % 5 !== 0));

// Cinéma : séances d'une même salle un même jour, dans la liste du jour (après la règle de regroupement si elle existe).
const jours = [...new Set(datees.flatMap(s => s.jours))].sort();
let pires = 0, paires = 0, total = 0;
for (const j of jours) {
  let lj = duJour(l, j);
  if (regles.uneSeanceParSalle) lj = regles.uneSeanceParSalle(lj, j);
  const par = new Map<string, number>();
  for (const s of lj) if (regles.estSeanceCinema ? regles.estSeanceCinema(s) : s.type === 'projection') {
    const k = sans(s.lieu || s.ville); par.set(k, (par.get(k) ?? 0) + 1);
  }
  for (const n of par.values()) { total++; if (n > 1) paires++; pires = Math.max(pires, n); }
}

console.log(`Instantané du ${r.genereLe} ; sorties à venir affichables : ${l.length} (${datees.length} datées, ${l.length - datees.length} en continu)`);
console.log(`prix connu (gratuit ou montant)      ${pc(prix.length, l.length)}`);
console.log(`  dont montant écrit (non gratuit)   ${pc(prixMontant.length, l.length)}`);
console.log(`heure connue, sorties datées         ${pc(heureD.length, datees.length)}`);
console.log(`heure connue, toutes                 ${pc(heureTous.length, l.length)}`);
console.log(`image                                0/${l.length} (aucun champ image dans la base)`);
console.log(`heure de la liste contredite par le texte de la fiche   ${contra.length}`);
console.log(`heure ou fin à la minute près (14 h 48)                 ${finEtrange.length}`);
console.log(`fausses sorties encore affichées                        ${faux.length}`);
console.log(`marchés et brocantes en continu sans jour de la semaine ${marchesSansJour.length}/${marches.length}`);
console.log(`cinéma : jours et salles avec plus d'une séance dans la liste ${paires}/${total}, au pire ${pires} films le même jour`);
if (detail) {
  console.log('\n-- contradictions'); for (const s of contra) console.log(' ', s.h0, '|', s.titre, '|', s.resume.slice(0, 120));
  console.log('\n-- fausses sorties'); for (const s of faux) console.log(' ', fausse(s), '|', s.titre);
  console.log('\n-- marchés sans jour'); for (const s of marchesSansJour) console.log(' ', s.titre, '|', s.resume.slice(0, 90));
  console.log('\n-- heures à la minute'); for (const s of finEtrange) console.log(' ', s.h0, s.h1, '|', s.titre, s.source);
}
