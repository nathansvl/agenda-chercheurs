// Pages suivantes d'un agenda paginé, et texte d'un flux RSS ou Atom (07/12/2026), pour collecte/relire-sources.mjs.
// Constat : la relecture ne lisait que la première page de chaque agenda. Le musée des Confluences en a 12 (?page=0 à 11),
// et sa première ne montrait qu'une conférence sur 25. On suit donc, sur le même site et la même adresse, les liens de
// pagination (« ?page=N », « /page/N/ », rel="next », « Suivant »), dans l'ordre des numéros, avec une borne.
// Les filtres de la page d'origine sont gardés tels quels : un lien vers une autre sélection (autre filtre, autre rubrique)
// n'est jamais suivi. Les lignes communes à toutes les pages (menus, pied de page) ne sont pas répétées.

export const MAX_PAGES = 12;        // pages lues par source, la première comprise
export const MAX_SIGNES = 60000;    // texte gardé par source, toutes pages comprises
export const MARQUE = '[suite de l\'agenda, page ';

const NL = String.fromCharCode(10);
// Paramètres qui numérotent une page (valeur entière) : Drupal, WordPress, TYPO3, K-Sup, listes à décalage.
const PARAM = /^(page|paged|pg|pagenum|page_num|pagenumber|start|offset|debut|seite|pagina|p_page)$|currentpage|\[page\]$|_page$/i;
const SUIVANT = /^\s*(suivant|suivante|page suivante|suite|next|next page|weiter|n[äa]chste seite|siguiente|successiva|successivo|volgende|»|›|>|>>)\s*[»›>]?\s*$/i;
const FICHIER = /\.(pdf|jpe?g|png|gif|svg|docx?|xlsx?|pptx?|ics|zip|mp[34])(\?|$)/i;

const hote = (u) => u.hostname.replace(/^www\./, '');
const chemin = (u) => decodeURIComponent(u.pathname).replace(/\/+$/, '') || '/';
const entites = (s) => s.replace(/&amp;/g, '&').replace(/&#0?38;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'");

// Ce qui reste de la page une fois la pagination ôtée : { base (chemin sans /page/N), params hors pagination, numero }.
function lire(u) {
  let base = chemin(u), numero = null;
  const m = base.match(/^(.*)\/page\/(\d+)$/i);
  if (m) { base = m[1] || '/'; numero = Number(m[2]); }
  const params = [];
  for (const [k, v] of u.searchParams) {
    if (PARAM.test(k) && /^\d+$/.test(v)) { numero = Number(v); continue; }
    params.push(k + '=' + v);
  }
  return { base, params: params.sort().join('&'), numero };
}

// Liens de pagination d'une page HTML : [{ url, cle }], cle = ordre de lecture (numéro de page, ou page courante + 0,5 pour un
// lien « suivant » sans numéro). urlPage : adresse de la page lue ; urlSource : adresse enregistrée de l'agenda.
export function liensPagination(html, urlPage, urlSource, clePage = 0) {
  let src, page;
  try { src = new URL(urlSource); page = new URL(urlPage); } catch { return []; }
  const ref = lire(src);
  const trouves = new Map();
  // <link> n'a pas de fin : le chercher seul, sinon il avalerait le lien <a> qui le suit.
  const balises = html.match(/<link\b[^>]*>|<a\b[^>]*>[\s\S]*?<\/a>/gi) ?? [];
  for (const b of balises) {
    const href = b.match(/\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i);
    if (!href) continue;
    const brut = entites(href[2] ?? href[3] ?? href[4] ?? '').trim();
    if (!brut || brut.startsWith('#') || /^(javascript|mailto|tel):/i.test(brut)) continue;
    let u;
    try { u = new URL(brut, page); } catch { continue; }
    u.hash = '';
    if (!/^https?:$/.test(u.protocol) || hote(u) !== hote(src) || FICHIER.test(u.pathname)) continue;
    const rel = (b.match(/\brel\s*=\s*["']?([^"'>]+)/i)?.[1] ?? '').toLowerCase();
    const texte = b.replace(/^<[^>]*>/, '').replace(/<[^>]+>/g, ' ').replace(/&raquo;/g, '»').replace(/&rsaquo;/g, '›').replace(/&gt;/g, '>').trim();
    const titre = b.match(/\b(?:aria-label|title)\s*=\s*["']([^"']+)/i)?.[1] ?? '';
    const l = lire(u);
    // Même agenda (même chemin, mêmes filtres) : seul le numéro de page change.
    if (l.base !== ref.base || l.params !== ref.params) continue;
    let cle = null;
    if (l.numero !== null) cle = l.numero;
    else if (/\bnext\b/.test(rel) || SUIVANT.test(texte) || /^(page )?suivante?$|^next( page)?$/i.test(titre.trim())) cle = clePage + 0.5;
    if (cle === null) continue;
    // La première page elle-même (?page=0, ?page=1 ou /page/1/ quand l'adresse enregistrée n'a pas de numéro) n'est pas relue.
    if (ref.numero === null && l.numero !== null && l.numero <= 1 && !(l.numero === 1 && trouvesZero(html))) continue;
    if (ref.numero !== null && l.numero === ref.numero) continue;
    const cleTexte = u.href;
    if (!trouves.has(cleTexte) || trouves.get(cleTexte) > cle) trouves.set(cleTexte, cle);
  }
  return [...trouves].map(([url, cle]) => ({ url, cle })).sort((a, b) => a.cle - b.cle);
}
// Drupal numérote à partir de 0 (« ?page=0 » est la première page, « ?page=1 » la deuxième) ; WordPress et la plupart des
// autres à partir de 1. Si la page porte un lien « page=0 », le numéro 1 est donc une vraie page suivante.
const trouvesZero = (html) => /[?&;](amp;)?page=0\b/i.test(html);

// Page d'archives : une liste triée du plus récent au plus ancien (actualités WordPress, catégories) passe vite aux années
// révolues. On s'arrête à la première page où moins d'une année citée sur cinq (au moins cinq citées) est l'année en cours
// ou une suivante ; une année isolée (pied de page « © 2026 ») ne suffit donc pas à garder une page d'archives.
export function pageArchivee(texte, annee = new Date().getFullYear()) {
  const annees = (texte.match(/\b(19[5-9]\d|20\d\d)\b/g) ?? []).map(Number);
  return annees.length >= 5 && annees.filter(a => a >= annee).length < annees.length / 5;
}

// Lignes d'une page suivante sans ce qu'elle partage avec la première en tête et en pied (menus, en-tête, pied de page).
export function sansCommun(premiere, suivante) {
  const a = premiere.split(NL), b = suivante.split(NL);
  let d = 0;
  while (d < a.length && d < b.length && a[d].trim() === b[d].trim()) d++;
  let f = 0;
  while (f < a.length - d && f < b.length - d && a[a.length - 1 - f].trim() === b[b.length - 1 - f].trim()) f++;
  return b.slice(d, b.length - f).join(NL).trim();
}

// Texte lisible d'un flux RSS ou Atom : pour chaque billet, titre, date de publication, adresse et contenu (sans balises).
// Les carnets Hypothèses protègent leurs pages (Anubis) mais publient ce flux ouvertement.
export const estFlux = (type, corps) => /xml|rss|atom/i.test(type ?? '') && /<(rss|feed|rdf:RDF)\b/i.test(corps.slice(0, 2000))
  || /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<(rss|feed|rdf:RDF)\b/i.test(corps.slice(0, 2000));
export function texteFlux(xml, texteDe) {
  const champ = (bloc, ...noms) => {
    for (const n of noms) {
      const m = bloc.match(new RegExp('<' + n + '\\b([^>]*)>([\\s\\S]*?)</' + n + '>', 'i'));
      if (m && m[2].trim()) return m[2];
      const lien = n === 'link' && bloc.match(/<link\b[^>]*\bhref\s*=\s*["']([^"']+)/i);
      if (lien) return lien[1];
    }
    return '';
  };
  const brut = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  const html = (s) => texteDe(brut(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#0?60;/g, '<').replace(/&#0?62;/g, '>'))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&hellip;/g, '…').replace(/&laquo;/g, '«').replace(/&raquo;/g, '»').replace(/&amp;/g, '&');
  const blocs = xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) ?? [];
  const lignes = [];
  const titreFlux = html(champ(xml.replace(/<(item|entry)\b[\s\S]*$/i, ''), 'title'));
  if (titreFlux) lignes.push(titreFlux);
  for (const b of blocs) {
    lignes.push('');
    lignes.push('Billet : ' + html(champ(b, 'title')).replace(/\s+/g, ' '));
    const date = html(champ(b, 'pubDate', 'published', 'updated', 'dc:date'));
    if (date) lignes.push('Publié le : ' + date);
    const lien = brut(champ(b, 'link', 'guid')).trim();
    if (lien) lignes.push('Adresse : ' + lien);
    const corps = html(champ(b, 'content:encoded', 'content', 'description', 'summary'));
    if (corps) lignes.push(corps.slice(0, 4000));
  }
  return lignes.join(NL).replace(/\n{3,}/g, NL + NL).trim();
}
