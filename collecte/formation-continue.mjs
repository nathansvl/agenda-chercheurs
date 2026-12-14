// Mention « formation continue » (14/12/2026, idée de Gilles Dumont, univ-droit ; migration 061). Fait dit par la source,
// jamais déduit : seulement une phrase où la source déclare l'événement validé, homologué, éligible, ouvert ou pris en compte
// au titre de la formation continue (« validé au titre de la formation continue des avocats », « 6 heures de formation
// continue »). « Hors formation continue », « service de formation continue » ou un tarif « en formation continue » ne
// comptent pas. Univ-droit le dit par une pastille de sa notice (collecte/univdroit.py, formation_continue).
const VERBE = String.raw`(?:valid[ée]e?s?|homologu[ée]e?s?|agr[ée][ée]e?s?|[ée]ligibles?|ouverte?s?|reconnue?s?|imputables?|prise?s? en compte|compt(?:e|ent|abilis[ée]e?s?))`;
const DECLARE = new RegExp(String.raw`(?<!\p{L})${VERBE}\s+(?:au titre de|pour|dans le cadre de|[àa])\s+(?:la\s+)?formation\s+continue\b`
  + String.raw`|(?<!\p{L})\d+(?:[,.]\d+)?\s*(?:h|heures?)\s+(?:valid[ée]e?s?\s+)?(?:de|au titre de la)\s+formation\s+continue(?!\p{L})`, 'iu');
const NEGATION = /(?<!\p{L})(?:non|pas|ni)\s+(?:\S+\s+){0,2}(?:valid|homolog|agr[ée]|[ée]ligib|imputab)/iu;

/** Vrai si le texte recopié de la source déclare l'événement ouvert ou validé en formation continue. */
export function mentionFormationContinue(texte) {
  const t = String(texte ?? '').replace(/\s+/g, ' ');
  const m = DECLARE.exec(t);
  if (!m) return false;
  // La négation se lit dans la phrase de la mention (« n'est pas validé au titre de la formation continue »).
  const debut = Math.max(t.lastIndexOf('.', m.index) + 1, m.index - 80);
  return !NEGATION.test(t.slice(debut, m.index + m[0].length));
}
