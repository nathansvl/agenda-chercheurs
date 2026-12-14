// Émojis du Var affichés partout (14/12/2026, décision de Nathan du 11/12) : un par domaine et par thème
// (src/data/var-thematiques.json), un sous-thème prend celui de son thème. Émojis natifs, de repérage : ils précèdent le
// nom d'un intérêt dans l'accueil, l'agenda, les réglages et le mail du jeudi. Planche de contrôle :
// cadrage/var-accueil-precis/emojis.html.
import { NOEUDS, NOEUD, emojiDe, normaliser } from './var-themes';
import { themesDePassion } from './var-pertinence';

const PAR_NOM = new Map<string, string>();
for (const n of NOEUDS) { const k = normaliser(n.nom); if (!PAR_NOM.has(k)) PAR_NOM.set(k, emojiDe(n.code)); }

/** Émoji d'un intérêt : code de la taxonomie, nom d'un thème (« jazz manouche ») ou texte libre rattaché au catalogue
 *  (« Django Reinhardt » -> jazz). '' si rien ne le rattache (« Brassens » reste sans émoji). */
export function emojiInteret(x: string): string {
  if (!x) return '';
  const e = emojiDe(x); if (e) return e;
  const parNom = PAR_NOM.get(normaliser(x)); if (parNom) return parNom;
  const codes = themesDePassion(x);
  return codes.length ? emojiDe(codes[0]) : '';
}
/** « 🎷 jazz », ou le texte seul. */
export const avecEmoji = (x: string, libelle = x) => { const e = emojiInteret(x); return e ? `${e} ${libelle}` : libelle; };
/** Les intérêts en clair avec leurs émojis : « 🎷 jazz, 🤿 plongée et monde sous-marin, brassens » (mail du jeudi). */
export const interetsAvecEmojis = (p: { interets: string[]; passions: string[] }) => [
  ...p.interets.filter(c => NOEUD.has(c)).map(c => avecEmoji(c, NOEUD.get(c)!.nom.toLowerCase())),
  ...p.passions.map(t => avecEmoji(t, t.toLowerCase())),
].join(', ');
