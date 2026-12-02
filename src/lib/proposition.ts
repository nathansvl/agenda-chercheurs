// Proposition d'ajout depuis la recherche (demande de Nathan du 01/12/2026) : le mot cherché, s'il n'est pas déjà un sujet
// ou une personne suivie, est proposé au-dessus des résultats (« Ajouter « terme » à mes sujets », « Suivre Corine Pelluchon »).
// Rien pour un lieu (ville, pays), un mot vide ou trop général, un type d'événement, un nombre.
// Le serveur tranche ce qu'il sait avec les résultats (intervenants, mots-clés des événements trouvés) ; sinon il renvoie
// « verifier » et le navigateur demande au lexique (sujet connu) ou aux annuaires (nom exact, s'il y a des résultats).
import { normaliser, personnesDe, memeNom, nomTropVague, nomPresent, motTropGeneral, type Trie, type Donnees } from './tri';
import { estNomPersonne } from './nom-personne';

export type Proposition =
  | { genre: 'sujet'; libelle: string }
  | { genre: 'personne'; libelle: string }
  | { genre: 'verifier'; terme: string; resultats: number }
  | null;

// Types d'événements et mots de l'agenda lui-même, en cinq langues : ce ne sont pas des sujets.
const MOTS_AGENDA = new Set(['colloque', 'colloques', 'seminaire', 'seminaires', 'conference', 'conferences', 'journee', 'journees',
  'etude', 'etudes', 'workshop', 'workshops', 'atelier', 'ateliers', 'appel', 'appels', 'table', 'ronde', 'soutenance', 'soutenances',
  'these', 'theses', 'exposition', 'expositions', 'projection', 'projections', 'rencontre', 'rencontres', 'festival', 'ecole', 'ete',
  'summer', 'school', 'call', 'papers', 'paper', 'symposium', 'congres', 'congress', 'conference', 'lecture', 'lectures', 'talk',
  'tagung', 'vortrag', 'seminar', 'convegno', 'seminario', 'congreso', 'jornada', 'jornadas', 'giornata', 'evenement', 'evenements',
  'event', 'events', 'visio', 'online', 'ligne', 'gratuit', 'free', 'paris', 'agenda']);
// Grandes régions du monde (les pays et les villes viennent des données).
const REGIONS = ['europe', 'afrique', 'asie', 'amerique', 'ameriques', 'amerique latine', 'amerique du nord', 'amerique du sud', 'oceanie',
  'moyen orient', 'proche orient', 'maghreb', 'balkans', 'scandinavie', 'caraibes', 'antilles', 'ile de france', 'outre mer',
  'africa', 'asia', 'america', 'latin america', 'north america', 'south america', 'middle east', 'europa', 'afrika', 'asien', 'amerika'];

let pays: Set<string> | null = null;
function nomsDePays() {
  if (pays) return pays;
  pays = new Set();
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (const l of ['fr', 'en', 'de', 'es', 'it']) {
    let dn: Intl.DisplayNames;
    try { dn = new Intl.DisplayNames([l], { type: 'region' }); } catch { continue; }
    for (const a of A) for (const b of A) {
      const code = a + b;
      try { const n = dn.of(code); if (n && n !== code) pays.add(normaliser(n)); } catch {}
    }
  }
  return pays;
}
const lieuxMemo = new WeakMap<object, Set<string>>();
function lieuxDe(d: Donnees) {
  let s = lieuxMemo.get(d.prep);
  if (s) return s;
  s = new Set([...nomsDePays(), ...REGIONS]);
  for (const { e } of d.prep) {
    if (e.ville) s.add(normaliser(e.ville));
    // Les deux dernières parties de l'adresse (« …, Lyon », « …, Rhône-Alpes ») : ville ou région.
    for (const x of (e.lieu || '').split(',').slice(-2)) { const n = normaliser(x); if (n && n.split(' ').length <= 3 && !/\d/.test(n)) s.add(n); }
  }
  s.delete('');
  lieuxMemo.set(d.prep, s);
  return s;
}
const contient = (texte: string, mots: string) => (' ' + texte + ' ').includes(' ' + mots + ' ');

export function proposer(q: string, o: { interets: string[]; suivies: string[]; depart: string; trouves: Trie[]; donnees: Donnees }): Proposition {
  const brut = q.trim().replace(/\s+/g, ' ');
  const qn = normaliser(brut);
  if (qn.length < 3 || brut.length > 60 || /\d|@|https?:/.test(brut)) return null;
  const mots = qn.split(' ');
  if (mots.every(m => m.length < 3 || motTropGeneral(m) || MOTS_AGENDA.has(m))) return null;
  // Déjà un sujet, un domaine ou une personne suivie.
  if (o.interets.some(i => normaliser(i) === qn)) return null;
  if (o.suivies.some(s => { const n = normaliser(s); return n === qn || (mots.length === 1 && n.split(' ').pop() === qn) || memeNom(s, brut); })) return null;
  // Un lieu.
  const lieux = lieuxDe(o.donnees);
  if (lieux.has(qn) || normaliser(o.depart.replace(/\s*\(.*\)$/, '')) === qn) return null;

  // Mots-clés et disciplines des événements trouvés.
  const etiquettes = new Set<string>();
  for (const e of o.trouves) for (const x of [...(e.themes ?? []), ...(e.disciplines ?? [])]) etiquettes.add(normaliser(x));
  if (etiquettes.has(qn)) return { genre: 'sujet', libelle: brut };

  // P4-07 (passe 4, 02/12/2026) : « Suivre pigeons », « Suivre Environmental Protection Agency », « Suivre laboratoire
  // LARHRA », « Suivre Henri Capitant » : tout texte sans étiquette finissait en personne à suivre. « Suivre » ne vient plus
  // que pour un nom de personne plausible (lib/nom-personne) ET vérifié : intervenant d'un événement de l'agenda, ou
  // personne retrouvée par les annuaires dans le navigateur (« verifier », avis.js, nom exact seulement). Sinon : un sujet.
  // Un intervenant des événements trouvés : chaque mot tapé est un mot entier de son nom, dont le nom de famille.
  const noms = new Map<string, { nom: string; n: number }>();
  for (const e of o.trouves) {
    if (!e.intervenants || !mots.every(m => contient(normaliser(e.intervenants), m))) continue;
    for (const p of personnesDe(e.intervenants)) {
      const nw = normaliser(p.nom).split(' ');
      if (nw.length < 2 || !mots.includes(nw[nw.length - 1]) || !mots.every(m => nw.includes(m)) || nomTropVague(p.nom) || !estNomPersonne(p.nom)) continue;
      const k = nw.join(' ');
      const x = noms.get(k) ?? { nom: p.nom, n: 0 };
      x.n++; noms.set(k, x);
    }
  }
  let nom = [...noms.values()].sort((a, b) => b.n - a.n || b.nom.length - a.nom.length)[0];
  // P4-07 : un intervenant de tout l'agenda compte aussi (la recherche peut ne pas avoir remonté son événement).
  if (!nom) for (const { e } of o.donnees.prep) {
    if (!e.intervenants || !nomPresent(e.intervenants, brut)) continue;
    const p = personnesDe(e.intervenants).find(x => memeNom(x.nom, brut) && !nomTropVague(x.nom) && estNomPersonne(x.nom));
    if (p) { nom = { nom: p.nom, n: 1 }; break; }
  }
  const trouve = nom;
  if (trouve && !o.suivies.some(s => memeNom(s, trouve.nom))) return { genre: 'personne', libelle: trouve.nom };
  if (nom) return null;
  // Un intervenant de l'agenda (vérifié) passe avant : « Boucheron » propose « Suivre Patrick Boucheron ».
  const plausible = estNomPersonne(brut);
  if (!plausible) {
    for (const x of etiquettes) if (contient(x, qn)) return { genre: 'sujet', libelle: brut };
    // Des résultats : le mot sert à quelque chose dans l'agenda, il devient un sujet. Sans résultat, le navigateur ne le
    // propose que si le lexique le connaît (jamais une suite de lettres au hasard).
    return o.trouves.length ? { genre: 'sujet', libelle: brut } : { genre: 'verifier', terme: brut, resultats: 0 };
  }


  // Une étiquette qui contient l'expression (« écologie » dans « écologie politique »).
  for (const x of etiquettes) if (contient(x, qn)) return { genre: 'sujet', libelle: brut };
  // P4-07 : un nom qui figure dans les résultats sans être celui d'un intervenant nomme une institution, un prix, un
  // auteur étudié (« Association Henri Capitant ») : il devient un sujet, jamais une personne à suivre.
  const dansTexte = o.trouves.some(e => contient(normaliser(`${e.titre} ${e.resume ?? ''}`), qn));
  if (dansTexte) return { genre: 'sujet', libelle: brut };
  return { genre: 'verifier', terme: brut, resultats: o.trouves.length };
}
