// Coûts et dons du mois, pour la rubrique « Les coûts et les dons » de la page Qui est derrière (14/12/2026, choix de
// Nathan : deux chiffres à jour, rien d'autre). Lancé une fois par jour par instantane.yml, avant le redéploiement du soir ;
// le fichier est embarqué au build (collecte/instantane-telecharger.mjs, src/lib/couts-dons.ts) : le site n'appelle ni
// Stripe ni Neon à la visite.
//   coûts = dépenses d'IA du mois (app.depenses_ia, tous espaces, postes « hors plafond » compris : c'est ce qui a été
//           payé) + abonnements fixes de collecte/couts-fixes.json, convertis en euros au taux fixe ci-dessous.
//   dons  = paiements réussis du mois sur le compte Stripe Aux aguets (PaymentIntents « succeeded », montant reçu, en
//           euros). Seuls les montants sont lus : aucun nom, aucune adresse n'est gardé ni écrit.
// Un chiffre qui n'a pas pu être calculé vaut null (jamais 0) : la page dit alors la phrase sans chiffre.
// Usage : node collecte/couts-dons.mjs [--sortie f] [--envoyer]
//   variables : ROLE_COLLECTE_MDP, DATABASE_PGHOST_UNPOOLED, DATABASE_PGDATABASE (comme collecte/budget.mjs),
//   STRIPE_LECTURE (clé restreinte en lecture du compte Aux aguets), BLOB_READ_WRITE_TOKEN pour --envoyer.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { connexion } from './budget.mjs';

// Taux fixe dollar vers euro, vérifié le 14/12/2026 sur le cours de référence de la BCE du même jour (1 € = 1,0754 $,
// soit 1 $ = 0,930 €). Le 0,86 posé le matin même s'écartait de 7,5 %. Les montants en jeu (quelques dizaines de
// dollars) ne bougent pas d'un euro pour un écart de quelques centimes ; à revoir si le cours s'écarte de plus de 2 %
// (https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml).
export const EUR_PAR_USD = 0.93;
export const FICHIER = 'instantane/couts-dons.json';
const opt = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };

/** Instant UTC du 1er du mois à minuit, heure de Paris. */
export function debutMoisParis(annee, mois) {
  const utc = Date.UTC(annee, mois - 1, 1);
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' });
  const decalage = Number(f.format(new Date(utc))); // 1 en hiver, 2 en été : heure de Paris quand il est 0 h UTC
  return new Date(utc - decalage * 3600_000);
}
/** Mois courant à Paris et mois précédent : [{ mois: 'AAAA-MM', debut, fin }]. */
export function moisAConsiderer(maintenant = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit' }).format(maintenant).split('-').map(Number);
  const [a, m] = p;
  const prec = m === 1 ? [a - 1, 12] : [a, m - 1];
  const suiv = m === 12 ? [a + 1, 1] : [a, m + 1];
  const nom = (x, y) => `${x}-${String(y).padStart(2, '0')}`;
  return [
    { mois: nom(a, m), debut: debutMoisParis(a, m), fin: debutMoisParis(...suiv), complet: false },
    { mois: nom(...prec), debut: debutMoisParis(...prec), fin: debutMoisParis(a, m), complet: true },
  ];
}
/** Abonnements fixes d'un mois, en dollars (un abonnement annuel compte pour un douzième). */
export function fixesUsd(config) {
  return config.abonnements.reduce((s, a) => s + (a.usd_par_mois ?? 0) + (a.usd_par_an ?? 0) / 12, 0);
}
export const versEuros = (usd) => Math.round(usd * EUR_PAR_USD);

async function depensesIa(mois) {
  const c = connexion();
  try {
    await c.connect();
    const r = await c.query(`select coalesce(sum(cout_usd) filter (where le >= $1 and le < $2), 0)::float8 a,
      coalesce(sum(cout_usd) filter (where le >= $3 and le < $4), 0)::float8 b from app.depenses_ia where le >= $3 and le < $2`,
    [mois[0].debut, mois[0].fin, mois[1].debut, mois[1].fin]);
    return [r.rows[0].a, r.rows[0].b];
  } finally { try { await c.end(); } catch {} }
}

async function donsStripe(debut, fin) {
  const cle = (process.env.STRIPE_LECTURE ?? '').trim();
  if (!cle) throw new Error('STRIPE_LECTURE absente');
  let centimes = 0, apres = '';
  for (let page = 0; page < 50; page++) {
    const q = new URLSearchParams({ limit: '100', 'created[gte]': String(Math.floor(debut / 1000)), 'created[lt]': String(Math.floor(fin / 1000)) });
    if (apres) q.set('starting_after', apres);
    const r = await fetch(`https://api.stripe.com/v1/payment_intents?${q}`, { headers: { Authorization: `Bearer ${cle}` } });
    if (!r.ok) throw new Error(`Stripe ${r.status}`);
    const j = await r.json();
    for (const pi of j.data) {
      if (pi.status !== 'succeeded') continue;
      if (pi.currency !== 'eur') { console.log(`paiement en ${pi.currency} ignoré`); continue; }
      centimes += pi.amount_received ?? 0;
    }
    if (!j.has_more || !j.data.length) return centimes / 100;
    apres = j.data[j.data.length - 1].id;
  }
  throw new Error('trop de pages Stripe');
}

/** Coûts et dons calculés (mail de la semaine) : le Blob si la tâche a le jeton, sinon le fichier local ; null sinon. */
export async function lireCoutsDons() {
  try {
    if (process.env.BLOB_READ_WRITE_TOKEN) {
      const { get } = await import('@vercel/blob');
      const r = await get(FICHIER, { access: 'private', useCache: false });
      if (r?.statusCode === 200) return JSON.parse(await new Response(r.stream).text());
    }
    return JSON.parse(fs.readFileSync(FICHIER, 'utf8'));
  } catch { return null; }
}

async function principal() {
  const config = JSON.parse(fs.readFileSync(new URL('./couts-fixes.json', import.meta.url), 'utf8'));
  const mois = moisAConsiderer();
  let ia = [null, null];
  try { ia = await depensesIa(mois); } catch (e) { console.log(`dépenses d'IA illisibles : ${e.message}`); }
  const fixes = fixesUsd(config);
  const resultat = { genere_le: new Date().toISOString(), eur_par_usd: EUR_PAR_USD, mois: [] };
  for (const [i, m] of mois.entries()) {
    let dons = null;
    try { dons = Math.round(await donsStripe(m.debut, m.fin)); } catch (e) { console.log(`dons de ${m.mois} illisibles : ${e.message}`); }
    const couts = ia[i] == null ? null : versEuros(ia[i] + fixes);
    resultat.mois.push({ mois: m.mois, complet: m.complet, couts_eur: couts, dons_eur: dons,
      ia_usd: ia[i] == null ? null : Math.round(ia[i] * 100) / 100, fixes_usd: Math.round(fixes * 100) / 100 });
    console.log(`${m.mois}${m.complet ? '' : ' (en cours)'} : coûts ${couts ?? 'inconnus'} €, dons ${dons ?? 'inconnus'} €`);
  }
  const sortie = opt('--sortie') ?? FICHIER;
  const json = JSON.stringify(resultat, null, 1);
  fs.mkdirSync(path.dirname(sortie), { recursive: true });
  fs.writeFileSync(sortie, json);
  if (process.argv.includes('--envoyer')) {
    const { put } = await import('@vercel/blob');
    const r = await put(FICHIER, json, { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: 'application/json', cacheControlMaxAge: 60 });
    console.log(`envoyé dans le Blob : ${r.pathname}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await principal();
