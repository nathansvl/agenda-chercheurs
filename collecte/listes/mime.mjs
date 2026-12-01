// Lecture d'un courriel brut (RFC 5322 et MIME) sans dépendance : en-têtes décodés, texte lisible et liens (01/12/2026).
//   lireCourriel(Buffer|string) -> { entetes: Map(nom en minuscules -> [valeurs]), entete(nom), sujet, de, date, messageId,
//                                    listId, texte, html, liens: [url] }
// Le texte vient de la partie text/plain ; à défaut, de la partie HTML ramenée à du texte, chaque lien écrit après son
// libellé (« libellé <https://...> ») pour que l'extraction garde le rapprochement entre un événement et son adresse.

function decoder(octets, charset = 'utf-8') {
  let cs = String(charset || 'utf-8').toLowerCase().replace(/^"|"$/g, '');
  if (cs === 'us-ascii' || cs === 'ascii') cs = 'utf-8';
  if (cs === 'iso-8859-1' || cs === 'latin1') cs = 'windows-1252';
  try { return new TextDecoder(cs).decode(octets); } catch { return new TextDecoder('utf-8').decode(octets); }
}

function qp(s) {
  const src = s.replace(/=\r?\n/g, '');
  const out = [];
  for (let i = 0; i < src.length; i++) {
    if (src[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(src.slice(i + 1, i + 3))) { out.push(parseInt(src.slice(i + 1, i + 3), 16)); i += 2; }
    else { const c = src.charCodeAt(i); out.push(c & 0xff); }
  }
  return Buffer.from(out);
}

// « =?UTF-8?Q?Journ=C3=A9e_d'=C3=A9tude?= » et « =?iso-8859-1?B?...?= »
export function motsEncodes(v) {
  return String(v ?? '').replace(/\?=\s+=\?/g, '?==?').replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_, cs, enc, txt) => {
    const oct = enc.toUpperCase() === 'B' ? Buffer.from(txt, 'base64') : qp(txt.replace(/_/g, ' '));
    return decoder(oct, cs.split('*')[0]);
  });
}

function separer(brut) {
  const i = brut.search(/\r?\n\r?\n/);
  if (i < 0) return [brut, ''];
  const m = brut.slice(i).match(/^\r?\n\r?\n/);
  return [brut.slice(0, i), brut.slice(i + m[0].length)];
}

function lireEntetes(bloc) {
  const h = new Map();
  for (const ligne of bloc.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const k = ligne.indexOf(':');
    if (k <= 0) continue;
    const nom = ligne.slice(0, k).trim().toLowerCase();
    if (!h.has(nom)) h.set(nom, []);
    h.get(nom).push(ligne.slice(k + 1).trim());
  }
  return h;
}

function parametre(valeur, nom) {
  const m = String(valeur ?? '').match(new RegExp(`(?:^|;)\\s*${nom}\\*?=\\s*(?:"([^"]*)"|([^;\\s]+))`, 'i'));
  if (!m) return '';
  let v = m[1] ?? m[2] ?? '';
  // RFC 2231 : charset''valeur%20encodée
  const r = v.match(/^([^']*)'[^']*'(.*)$/);
  if (r) { try { v = decoder(Buffer.from(decodeURIComponent(r[2]).split('').map(c => c.charCodeAt(0) & 0xff)), r[1] || 'utf-8'); } catch {} }
  return v;
}

// Parcourt les parties ; le contenu brut est tenu en « latin1 » (un octet = un caractère) pour ne rien perdre avant décodage.
function parties(brut, sortie, profondeur = 0) {
  const [tete, corps] = separer(brut);
  const h = lireEntetes(tete);
  const ct = (h.get('content-type') ?? ['text/plain'])[0];
  const type = ct.split(';')[0].trim().toLowerCase();
  const dispo = (h.get('content-disposition') ?? [''])[0].toLowerCase();
  if (type.startsWith('multipart/') && profondeur < 8) {
    const b = parametre(ct, 'boundary');
    if (!b) return;
    const morceaux = corps.split(new RegExp(`\\r?\\n?--${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:--)?[ \\t]*\\r?\\n?`));
    for (const m of morceaux.slice(1)) if (m.trim()) parties(m, sortie, profondeur + 1);
    return;
  }
  if (type === 'message/rfc822' && profondeur < 8) { parties(corps, sortie, profondeur + 1); return; }
  if (dispo.startsWith('attachment')) return;
  if (type !== 'text/plain' && type !== 'text/html') return;
  const enc = (h.get('content-transfer-encoding') ?? [''])[0].toLowerCase();
  const oct = enc === 'base64' ? Buffer.from(corps.replace(/\s+/g, ''), 'base64')
    : enc === 'quoted-printable' ? qp(corps) : Buffer.from(corps, 'latin1');
  sortie.push({ type, texte: decoder(oct, parametre(ct, 'charset') || 'utf-8') });
}

const ENTITES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', acirc: 'â',
  ccedil: 'ç', ocirc: 'ô', ucirc: 'û', ugrave: 'ù', icirc: 'î', iuml: 'ï', euml: 'ë', rsquo: '’', lsquo: '‘', laquo: '«', raquo: '»', ndash: '–', mdash: '—',
  hellip: '…', Eacute: 'É', Agrave: 'À', oelig: 'œ', deg: '°', euro: '€', middot: '·', bull: '•', ldquo: '“', rdquo: '”' };
export function entites(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => e[0] === '#'
    ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENTITES[e] ?? m));
}

export function htmlVersTexte(h) {
  return entites(h
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, url, lib) => {
      const l = lib.replace(/<[^>]+>/g, '').trim();
      return /^https?:/i.test(url) ? `${l} <${entites(url)}>` : l;
    })
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|table|blockquote|section|article)>/gi, '\n')
    .replace(/<(p|div|li|tr|h[1-6]|hr)\b[^>]*>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' ')
    .replace(/<[^>]+>/g, ''))
    .replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function liensDe(texte) {
  const vus = new Set();
  for (const m of texte.matchAll(/https?:\/\/[^\s<>"')\]]+/gi)) {
    const u = m[0].replace(/[.,;:!?»]+$/, '');
    vus.add(u);
  }
  return [...vus];
}

export function lireCourriel(brut) {
  const s = Buffer.isBuffer(brut) ? brut.toString('latin1') : Buffer.from(String(brut), 'utf8').toString('latin1');
  const [tete] = separer(s);
  const h = lireEntetes(tete);
  const entete = (n) => motsEncodes(decoder(Buffer.from((h.get(n.toLowerCase()) ?? [''])[0], 'latin1'), 'utf-8'));
  const morceaux = [];
  parties(s, morceaux);
  const plain = morceaux.filter(p => p.type === 'text/plain').map(p => p.texte).join('\n\n');
  const html = morceaux.filter(p => p.type === 'text/html').map(p => p.texte).join('\n');
  const deHtml = html ? htmlVersTexte(html) : '';
  // Une partie texte vide ou réduite à « voir la version HTML » : on prend le HTML.
  const texte = (plain.trim().length > 200 || !deHtml ? plain : deHtml).replace(/\r\n/g, '\n');
  const liens = liensDe(texte + '\n' + deHtml);
  const date = new Date(entete('date'));
  return {
    entetes: h, entete,
    sujet: entete('subject').replace(/\s+/g, ' ').trim(),
    de: entete('from'), a: entete('to'),
    date: Number.isNaN(date.getTime()) ? null : date,
    messageId: entete('message-id').replace(/^<|>$/g, ''),
    listId: (entete('list-id').match(/<([^>]+)>/)?.[1] ?? entete('list-id')).toLowerCase().trim(),
    texte, html: deHtml, liens,
  };
}
