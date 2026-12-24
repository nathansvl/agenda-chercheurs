// F7 et F11 (passe à l'aveugle C3, 24/12/2026) : « le salon INFOSUP est dit proche de "économie de l'environnement" » (Z4),
// « la galette des rois du LIP6 classée Conférence arrive en deuxième ligne des nouveautés du mail » (Z7), « la semaine
// d'accueil des stagiaires de 3e » parmi les résultats de « assistants de preuve » (Z7). Ces fiches viennent des agendas
// d'établissements et de laboratoires : vie interne, orientation des lycéens et des étudiants, cérémonies. Elles entraient
// par le laboratoire de la personne ou par le sens (salon d'une école d'économie, voisin de l'économie de l'environnement),
// et rien dans le tri ne les distinguait d'un séminaire.
//
// Règle : un événement dont le TITRE dit l'une de ces occasions n'est pas un événement de recherche. Il est retiré de
// l'agenda des chercheurs au chargement (liste, recherche, compteurs, mail, classement), comme une fiche masquée. Le titre
// seul, et des expressions entières : un séminaire qui cite un salon ou une cérémonie dans son résumé reste. Le Var (sorties)
// n'est pas concerné : une galette ou des vœux y sont des sorties.
// Mesuré le 24/12/2026 sur l'instantané (10 418 événements) : 11 fiches retirées, toutes de ce genre, aucune fiche
// scientifique (travail/tr-c3/lister.ts).
const MOTIFS: RegExp[] = [
  // Vie interne d'un laboratoire ou d'un établissement (même liste que l'option « ecarter » de collecte/labos.py).
  /\bgalette(s)? des rois\b/i,
  /^\s*pot\b|\bpot (de (d[ée]part|fin d.ann[ée]e|no[eë]l|rentr[ée]e|bienvenue)|du (labo|laboratoire|nouvel an))\b/i,
  /\bf[eê]te (de fin d.ann[ée]e|de no[eë]l|du (labo|laboratoire|personnel))\b/i,
  /\b(c[ée]r[ée]monie|soir[ée]e|r[ée]ception) des v(œ|oe)ux\b|^\s*v(œ|oe)ux (du|de la|de l.|20\d\d)\b/i,
  /\bremises? des dipl[oô]mes\b|\bgraduation ceremony\b|\bc[ée]r[ée]monie de (remise|diplomation)\b/i,
  // Orientation des lycéens et des étudiants.
  /\bsalon (de l.[ée]tudiant|des (formations|masters|[ée]tudes sup[ée]rieures|m[ée]tiers)|de l.orientation|studyrama|infosup)\b|\binfosup\b|\bstudyrama\b/i,
  /\bportes ouvertes\b|\bopen days?\b/i,
  /\bstagiaires? de (3e|3[èe]me|troisi[èe]me)\b|\bstage d.observation\b/i,
  // Présentation d'une formation à de futurs étudiants (« Webinaire TSE Master of Science »).
  /^\s*(webinaire|webinar|r[ée]union d.information|session d.information|info(rmation)? session)\b.*\b(master|masters|msc|bachelor|licence|mba)\b/i,
];

/** L'événement est-il une occasion de vie interne, d'orientation ou une cérémonie (voir l'en-tête) ? Titre seul. */
export const horsRecherche = (e: { titre: string }) => MOTIFS.some(m => m.test(e.titre ?? ''));
