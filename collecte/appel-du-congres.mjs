// D20 (tests C1, 14/12/2026) : l'appel à communications de l'AFSE (« propositions du 1er décembre 2026 au 15 février 2027 »)
// n'existait que dans la fiche du congrès (type colloque, date_limite remplie), et n'apparaissait donc ni dans le filtre
// « Appels » ni dans les échéances. Une fiche de colloque, d'école ou d'atelier dont la date limite tombe avant l'événement
// et dont le texte parle d'un appel (propositions, communications, résumés, call for papers) donne en plus une fiche
// « appel » distincte, liée à la même page. Une date limite d'inscription seule (« Inscription obligatoire avant le... »)
// n'en donne pas. Aucune nouvelle colonne : type 'appel' et date_limite existent déjà.
const TYPES_PORTEURS = new Set(['colloque', 'ecole', 'atelier', 'conference', 'rencontre', 'seminaire']);
const APPEL = /appel (a|à) (communication|contribution|proposition|candidature|poster|article)|propositions? (de communication|d'intervention|du|avant|jusqu)|soumission|submission|call for (papers?|abstracts?|proposals?|contributions?|posters?|panels?)|abstracts? (due|deadline)|cfp\b/i;
const INSCRIPTION_SEULE = /inscription|registration|s'inscrire|register/i;

/** La fiche « appel » tirée d'une fiche de congrès, ou null. `jour` : aujourd'hui (AAAA-MM-JJ). */
export function appelDuCongres(e, type, jour) {
  if (!TYPES_PORTEURS.has(type) || !e.date_limite || e.date_limite < jour || e.date_limite >= e.date) return null;
  const texte = `${e.titre} ${e.resume ?? ''} ${(e.etiquettes ?? []).join(' ')} ${(e.themes ?? []).join(' ')}`;
  if (!APPEL.test(texte)) return null;
  // « Inscription obligatoire » sans un mot d'appel dans le résumé lui-même : date limite d'inscription.
  if (INSCRIPTION_SEULE.test(e.resume ?? '') && !APPEL.test(e.resume ?? '')) return null;
  const anglais = (e.langue ?? '') === 'en';
  return {
    ...e,
    id: `${e.id}-appel`,
    titre: `${anglais ? 'Call for papers' : 'Appel à communications'} : ${e.titre}`,
    type: 'appel',
    // Un appel court de sa publication (inconnue : le jour où on le lit) jusqu'à l'événement ; l'échéance est date_limite.
    date: e.verifie_le && e.verifie_le <= e.date_limite ? e.verifie_le : jour,
    date_fin: e.date_fin || e.date,
    heure: '', heure_debut: '', fin: '', heure_fin: '',
    intervenants: '',
    seances: [],
  };
}
