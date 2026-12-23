// Événements annoncés par les listes de diffusion savantes (décision de Nathan du 01/12/2026 : « ça ne remplace pas mes
// listes de diffusion »). Une adresse dédiée est abonnée aux listes ; ce script lit ses messages non traités, quel que soit
// le fournisseur (IMAP ou API Gmail, voir collecte/listes/boite.mjs), et en tire les événements.
//
//   node collecte/listes.mjs lire --sortie listes.json --a-marquer listes-a-marquer.json [--ia non|max|api]
//        [--dossier travail/listes-exemples] [--max 200] [--rapport rapport.json] [--aujourdhui AAAA-MM-JJ]
//   node collecte/listes.mjs marquer listes-a-marquer.json
//
// Étapes de « lire » :
//  1. nature de chaque message : confirmation d'abonnement (laissée à Nathan, libellée « à confirmer », rien n'est répondu),
//     message administratif, spam, offre de poste ou parution (ignorés), sinon à lire ;
//  2. nettoyage (citations, pied de liste) et découpage des lettres qui annoncent plusieurs événements ;
//  3. extraction par règles, sans IA, quand chaque bloc a une seule date d'événement, un titre et un lien ;
//  4. sinon, le message part à Sonnet 5.5 : sur le forfait Max (--ia max, claude -p dans un environnement sans secrets) ou,
//     dans la tâche automatique, par l'API (--ia api), dans le plafond mensuel commun (collecte/budget.mjs, poste
//     « listes-extraction ») et sous un plafond par passage (LISTES_PASSAGE_USD, 1,5 $ par défaut) ;
//  5. contrôle mécanique de chaque événement contre le texte du message (collecte/listes/extraire.mjs : date réellement
//     écrite, titre présent, lien présent ; heure, lieu, intervenants vidés s'ils n'y sont pas) ;
//  6. droits : seules les listes notées « libres » dans collecte/listes.json gardent un résumé et le texte pour le tri ;
//     toute autre liste (droits réservés ou inconnus) ne donne que les faits et le lien.
// Un message n'est marqué traité qu'après l'import (« marquer », lancé par collecte.yml si l'import a abouti) ; un message
// qui attend l'IA (plafond atteint, --ia non, panne) reste non traité et repart au passage suivant.
// Code de sortie : 0 ; 1 panne ; 2 boîte non réglée (rien à faire, la tâche continue).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { lireCourriel } from './listes/mime.mjs';
import { reglages, ouvrirBoite } from './listes/boite.mjs';
import { nature, nettoyer, decouper, parRegles, controler, formater, lienUtile, estTraqueur, resoudre, annonceDe } from './listes/extraire.mjs';
import { lotApi, lotMax } from './listes/ia.mjs';
import { completerLiensPublics } from './listes/public.mjs';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const arg = (n, d) => process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d;
const action = process.argv[2];

if (action === 'marquer') {
  const f = process.argv[3];
  if (!f || !fs.existsSync(f)) { console.log('Rien à marquer.'); process.exit(0); }
  const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  if (!j.refs?.length) { console.log('Rien à marquer.'); process.exit(0); }
  const b = await ouvrirBoite(reglages(), { dossier: j.dossier });
  if (!b) { console.error('Boîte non réglée : rien de marqué.'); process.exit(1); }
  let n = 0;
  try { for (const r of j.refs) { await b.marquer(r.ref, r.quoi); n++; } } finally { await b.fermer(); }
  console.log(`${n} messages marqués dans la boîte (${b.nom}).`);
  process.exit(0);
}
if (action !== 'lire') { console.error('usage : listes.mjs lire --sortie f.json --a-marquer g.json [--ia non|max|api] [--dossier d] | marquer g.json'); process.exit(1); }

const sortie = arg('--sortie', 'listes.json');
const aMarquer = arg('--a-marquer', 'listes-a-marquer.json');
const modeIA = arg('--ia', 'non');
const dossier = arg('--dossier');
const maxMsg = Number(arg('--max', 200));
const aujourdhui = arg('--aujourdhui', new Date().toISOString().slice(0, 10));
const dansUnAn = (() => { const d = new Date(aujourdhui); d.setUTCFullYear(d.getUTCFullYear() + 1); return d.toISOString().slice(0, 10); })();
const travail = arg('--travail', path.join(os.tmpdir(), 'aux-aguets-listes'));
const CONF = JSON.parse(fs.readFileSync(path.join(ICI, 'listes.json'), 'utf8')).listes ?? [];

const boite = await ouvrirBoite(reglages(), { dossier }).catch(e => { console.error(`Boîte injoignable : ${e.message}`); process.exit(1); });
if (!boite) { console.log('Boîte des listes non réglée (LISTES_BOITE ou ~/.secrets/aux-aguets-listes.json) : rien à lire.'); process.exit(2); }

function listeDe(c) {
  const de = c.de.toLowerCase();
  // List-Id d'une liste Sympa : « nom.domaine » ; le domaine du robot diffère parfois de celui du site (listes.services.cnrs.fr
  // contre services.cnrs.fr) : même nom de liste et même domaine de second niveau suffisent.
  const memeListe = (a, b) => a === b || (a.split('.')[0] === b.split('.')[0] && a.split('.').slice(-2).join('.') === b.split('.').slice(-2).join('.'));
  return CONF.find(l => (l.list_id && c.listId && memeListe(c.listId, l.list_id.toLowerCase()))
    || (l.expediteurs ?? []).some(x => de.includes(x.toLowerCase()))) ?? null;
}

const rapport = [];
const marques = [];
const evenements = new Map();
const pourIA = [];
let refs = [];
try {
  refs = (await boite.lister()).slice(0, maxMsg);
  console.log(`${refs.length} messages non traités dans la boîte (${boite.nom}).`);
  for (const ref of refs) {
    let c;
    try { c = lireCourriel(await boite.lire(ref)); } catch (e) { console.error(`message ${ref} illisible : ${e.message}`); continue; }
    const liste = listeDe(c);
    // Source fermée : nom de la liste et page d'inscription, affichés sur la fiche à la place d'un lien vers ses archives.
    c.annonce = annonceDe(liste, c.listId);
    const ligne = { ref: String(ref), sujet: c.sujet.slice(0, 140), liste: liste?.id ?? c.listId ?? '', nature: nature(c), voie: '', evenements: 0, refus: [] };
    rapport.push(ligne);
    if (ligne.nature === 'confirmation') { ligne.liens = c.liens.slice(0, 3); marques.push({ ref, quoi: 'a-confirmer' }); continue; }
    if (ligne.nature !== 'a-lire') { marques.push({ ref, quoi: 'traite' }); continue; }
    // Liens de suivi des lettres d'information : on suit la redirection pour garder l'adresse réelle de l'événement.
    const vrais = new Map();
    for (const u of c.liens.filter(u => estTraqueur(u)).slice(0, 15)) vrais.set(u, await resoudre(u));
    let texte = nettoyer(c.texte);
    for (const [a, b] of vrais) texte = texte.split(a).join(b);
    c.liens = [...new Set(c.liens.map(u => vrais.get(u) ?? u))].filter(lienUtile);
    const blocs = decouper(texte, c.date ?? new Date());
    if (!blocs.length) { ligne.voie = 'aucune date'; marques.push({ ref, quoi: 'traite' }); continue; }
    const res = blocs.map(b => parRegles(b, c, { seul: blocs.length === 1, aujourdhui }));
    const bons = res.filter(r => r.evenement);
    const douteux = res.filter(r => r.motif && r.motif !== 'aucune date à venir');
    if (!bons.length && !douteux.length) { ligne.voie = 'rien à venir'; marques.push({ ref, quoi: 'traite' }); continue; }
    if (douteux.length) {
      ligne.voie = 'ia'; ligne.refus.push(...douteux.map(r => 'règles : ' + r.motif));
      pourIA.push({ ref, c, liste, texte, ligne });
      continue;
    }
    ligne.voie = 'regles';
    for (const { evenement: e } of bons) {
      const pb = controler(e, c, c.sujet + String.fromCharCode(10) + texte, { aujourdhui, dansUnAn });
      if (pb) { ligne.refus.push(pb); continue; }
      const f = formater(e, c, liste, { aujourdhui, par: 'regles' });
      evenements.set(f.id, f); ligne.evenements++;
    }
    marques.push({ ref, quoi: 'traite' });
  }
} finally { await boite.fermer(); }

// --- IA, par lots de 6 messages (collecte/listes/ia.mjs) ---------------------------------------------------------------
let depense = 0, plafond = false;
if (pourIA.length && modeIA === 'non') console.log(`${pourIA.length} messages demandent l'IA (--ia non) : laissés non traités pour un prochain passage.`);
if (pourIA.length && modeIA !== 'non') {
  let outils = null, c = null;
  const plafondPassage = Number(process.env.LISTES_PASSAGE_USD ?? 1.5);
  if (modeIA === 'api') {
    outils = await import('./budget.mjs');
    c = outils.connexion(); await c.connect();
  }
  try {
    for (let i = 0, n = 1; i < pourIA.length; i += 6, n++) {
      const lot = pourIA.slice(i, i + 6);
      if (modeIA === 'api' && (depense >= plafondPassage || (await outils.reste(c, 'listes')) <= 0)) { plafond = true; break; }
      let r;
      try { r = modeIA === 'api' ? await lotApi(lot, outils, aujourdhui) : lotMax(lot, n, { aujourdhui, travail }); }
      catch (e) { console.error(`lot ${n} : ${e.message} ; ses messages restent non traités.`); if (/credit|limit|401|429|529/i.test(e.message)) break; continue; }
      if (modeIA === 'api') depense += await outils.noter(c, 'listes-extraction', r.cout);
      for (const x of lot) {
        for (const e of r.evenements.filter(e => String(e.message) === String(x.ref))) {
          const pb = controler(e, x.c, x.c.sujet + String.fromCharCode(10) + x.texte, { aujourdhui, dansUnAn });
          if (pb) { x.ligne.refus.push(`ia : ${String(e.titre ?? '').slice(0, 60)} (${pb})`); continue; }
          // D8 (22/12/2026) : le texte du message sert aux faits pratiques (jamais en base pour une liste réservée).
          if (!e.texte_bloc) e.texte_bloc = x.texte;
          const f = formater(e, x.c, x.liste, { aujourdhui, par: 'sonnet+controle' });
          if (!evenements.has(f.id)) { evenements.set(f.id, f); x.ligne.evenements++; }
        }
        marques.push({ ref: x.ref, quoi: 'traite' });
      }
    }
  } finally { if (c) await c.end(); }
}

// Soutenances sans lien public dans le message : leur page theses.fr, si elle existe (requête simple, 5 s entre deux).
const publics = await completerLiensPublics([...evenements.values()]).catch(e => { console.error(`theses.fr : ${e.message}`); return 0; });
if (publics) console.log(`${publics} soutenances reliées à leur page theses.fr.`);
fs.writeFileSync(sortie, JSON.stringify({ evenements: [...evenements.values()] }, null, 1));
fs.writeFileSync(aMarquer, JSON.stringify({ dossier: dossier ?? null, refs: marques.map(m => ({ ref: String(m.ref), quoi: m.quoi })) }, null, 1));
if (arg('--rapport')) fs.writeFileSync(arg('--rapport'), JSON.stringify(rapport, null, 1));
const compte = (k) => rapport.filter(r => r.nature === k).length;
console.log(`${rapport.length} messages lus : ${compte('a-lire')} annonces possibles, ${compte('confirmation')} confirmations d'abonnement (à valider par Nathan), `
  + `${compte('administratif')} administratifs, ${compte('hors-sujet')} hors sujet, ${compte('spam')} spams.`);
console.log(`${evenements.size} événements retenus (${[...evenements.values()].filter(e => e.verifie_par === 'regles').length} par règles, sans IA) ; `
  + `${marques.length} messages à marquer traités ; ${depense.toFixed(3)} $ d'API.${plafond ? ' Plafond atteint : le reste au prochain passage.' : ''}`);
