// F10 (fiche) : repère, dans le texte des intervenants recopié de la source, les morceaux qui sont des noms de personne
// (prénom et nom), pour pouvoir les suivre d'un geste. Règles fixes, sans modèle : un morceau douteux reste du texte simple.
import { normaliser } from './tri';

export type Morceau = { texte: string; nom?: string };

// Mots qui signalent une institution, un lieu ou un rôle, jamais une personne.
const PAS_UN_NOM = /\b(universit|universid|univ\b|barreau|avocats|laborato|labo\b|ecole|institut|centre|center|musee|museum|departement|faculte|college|fondation|association|maison|bibliotheque|archives|societe|groupe|equipe|cnrs|ehess|inrae|inserm|inria|ird\b|umr|ens\b|iep\b|sciences|campus|lab\b|chaire|comite|collectif|reseau|programme|projet|seminaire|colloque|journee|table ronde|conference|atelier|discutant|moderat|animat|presid|organis|avec\b|invite|intervenant|et al|ville|region|mairie|ministere|cours|tribunal|conseil|academie|editions|revue|press|pole|service|direction|agence|cie|compagnie|theatre|cinema|festival)/;
const PARTICULES = new Set(['de', 'du', 'des', 'da', 'di', 'del', 'della', 'van', 'von', 'der', 'den', 'le', 'la', 'ter', 'ten', 'y', 'bin', 'ben', 'al', 'el', 'd', 'mc']);

/** Le morceau ressemble-t-il à « Prénom Nom » ? Deux à cinq mots, majuscule initiale (hors particules), sans chiffre. */
export function ressembleAUnNom(s: string) {
  const t = s.trim().replace(/^(dr|pr|prof|m|mme|mr|mrs|ms)\.?\s+/i, '');
  if (t.length < 4 || t.length > 50 || /[0-9@/:«»"()[\]]/.test(t)) return null;
  if (PAS_UN_NOM.test(normaliser(t)) || /^(los|las|san|santa|saint|sainte|new|el) /i.test(t)) return null;
  if (normaliser(t).split(' ').filter(x => x.length > 1).length < 2) return null;   // « T. Victoroff » : trop vague pour être suivi
  const mots = t.split(/\s+/);
  if (mots.length < 2 || mots.length > 5) return null;
  let porteurs = 0;
  for (const m of mots) {
    const nu = m.replace(/^[dl][’']/i, '');
    if (PARTICULES.has(normaliser(m))) continue;
    if (!/^\p{Lu}/u.test(nu)) return null;
    if (nu.length > 2 && nu === nu.toUpperCase() && !/[-’']/.test(nu) && mots.length === 2 && porteurs === 0) return null; // sigle seul en tête
    porteurs++;
  }
  return porteurs >= 2 ? t : null;
}

/** Découpe le texte en morceaux (noms repérés et texte simple), sans rien perdre ni réécrire. */
export function decouperIntervenants(texte: string): Morceau[] {
  const out: Morceau[] = [];
  let i = 0, debut = 0, prof = 0;
  const pousser = (fin: number) => {
    let brut = texte.slice(debut, fin);
    if (!brut) return;
    // Rôle ou intitulé en tête (« Organisé par », « modération », « Jury : ») : gardé tel quel, en texte simple.
    // P4-18 (passe 4, 02/12/2026) : « Thèse de FLORIAN-ALEXIS BONGIRAUD » était pris tout entier pour un nom ; le rôle du
    // candidat d'une soutenance compte comme un intitulé.
    const tete = brut.match(/^(\s*(?:[^():]{0,60}:\s*|(?:th[èe]se de|soutenance de|candidat(?:e)?|doctorant(?:e)?|organisée?s? par|ouverture par|clôture par|animée? par|présidée? par|introduction par|série de|avec|modérations?|modérat(?:eur|rice)|animation|animat(?:eur|rice)|discutante?s?|présidence|direction|dir\.)\s+))/i);
    if (tete && tete[1].trim()) { out.push({ texte: tete[1] }); brut = brut.slice(tete[1].length); if (!brut) return; }
    // Le nom est la partie avant une éventuelle parenthèse ou un tiret d'affiliation.
    const m = brut.match(/^(\s*)(.*?)(\s*(?:\(.*|\s[–-]\s.*|:.*)?)$/s);
    const nom = m ? ressembleAUnNom(m[2]) : null;
    if (m && nom) {
      if (m[1]) out.push({ texte: m[1] });
      out.push({ texte: m[2], nom });
      if (m[3]) out.push({ texte: m[3] });
    } else out.push({ texte: brut });
  };
  while (i < texte.length) {
    const ch = texte[i];
    if (ch === '(' || ch === '[') prof++;
    else if ((ch === ')' || ch === ']') && prof > 0) prof--;
    else if (prof === 0) {
      const sep = texte.slice(i).match(/^(\s*[,;/]\s*|\s+(?:et|and|und|y|e)\s+|\s*&\s*)/);
      if (sep && sep[0].length) {
        pousser(i);
        out.push({ texte: sep[0] });
        i += sep[0].length; debut = i;
        continue;
      }
    }
    i++;
  }
  pousser(texte.length);
  return out;
}
