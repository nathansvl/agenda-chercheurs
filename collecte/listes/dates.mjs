// Dates et heures écrites en toutes lettres dans un courriel, en français et en anglais, sans IA (01/12/2026).
// Sert deux fois : pour extraire les événements par règles, et pour contrôler ce qu'un modèle a relevé (une date qu'aucune
// écriture du message ne donne est refusée).
//   trouverDates(texte, { envoi: Date, langue: 'fr'|'en' }) -> [{ iso, isoFin, index, fin, role, annee }]
//   trouverHeures(texte) -> [{ hhmm, index }]
// Rôle d'une date : « limite » (date limite d'un appel, d'une inscription), « entete » (date d'un message transféré,
// « Le 3 nov. 2026 à 10:12, X a écrit »), sinon « evenement ».

const sansAccents = (s) => s.normalize('NFD').replace(/\p{M}/gu, '');

const MOIS_FR = { janvier: 1, janv: 1, fevrier: 2, fevr: 2, fev: 2, mars: 3, avril: 4, avr: 4, mai: 5, juin: 6, juillet: 7, juil: 7,
  aout: 8, septembre: 9, sept: 9, octobre: 10, oct: 10, novembre: 11, nov: 11, decembre: 12, dec: 12 };
const MOIS_EN = { january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5, june: 6, jun: 6, july: 7, jul: 7,
  august: 8, aug: 8, september: 9, sep: 9, sept: 9, october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12 };
const JOURS_FR = { dimanche: 0, lundi: 1, mardi: 2, mercredi: 3, jeudi: 4, vendredi: 5, samedi: 6 };
const JOURS_EN = { sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, tues: 2, wednesday: 3, wed: 3, thursday: 4, thu: 4, thur: 4, thurs: 4,
  friday: 5, fri: 5, saturday: 6, sat: 6 };

const MOIS_FR_RE = '(janvier|janv\\.?|f[ée]vrier|f[ée]vr?\\.?|mars|avril|avr\\.?|mai|juin|juillet|juil\\.?|ao[uû]t|septembre|sept\\.?|octobre|oct\\.?|novembre|nov\\.?|d[ée]cembre|d[ée]c\\.?)';
const MOIS_EN_RE = '(january|jan\\.?|february|feb\\.?|march|mar\\.?|april|apr\\.?|may|june|jun\\.?|july|jul\\.?|august|aug\\.?|september|sept?\\.?|october|oct\\.?|november|nov\\.?|december|dec\\.?)';
const JOUR_FR_RE = '(?:(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\\s+)?';
const JOUR_EN_RE = '(?:(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)\\.?,?\\s+)?';

const moisFr = (m) => MOIS_FR[sansAccents(m.toLowerCase()).replace('.', '')];
const moisEn = (m) => MOIS_EN[m.toLowerCase().replace('.', '')];

const iso = (a, m, j) => `${a}-${String(m).padStart(2, '0')}-${String(j).padStart(2, '0')}`;
function valide(a, m, j) {
  if (!a || !m || !j || m > 12 || j > 31) return false;
  const d = new Date(Date.UTC(a, m - 1, j));
  return d.getUTCMonth() === m - 1 && d.getUTCDate() === j;
}
const jourSemaine = (a, m, j) => new Date(Date.UTC(a, m - 1, j)).getUTCDay();

// Année absente : celle qui met la date au plus près après l'envoi du message (un mois de retard toléré), et qui tombe sur le
// jour de la semaine écrit s'il y en a un.
function deviner(m, j, envoi, js) {
  const a0 = envoi.getUTCFullYear();
  for (const a of [a0, a0 + 1, a0 - 1]) {
    if (!valide(a, m, j)) continue;
    const d = Date.UTC(a, m - 1, j);
    if (d < envoi.getTime() - 31 * 864e5 && a !== a0 + 1) continue;
    if (js != null && jourSemaine(a, m, j) !== js) continue;
    return a;
  }
  return js != null ? deviner(m, j, envoi, null) : null;
}

const LIMITE = /(date[s]? limite|deadline|due (?:date|by|on)|no later than|submissions? (?:are |is )?(?:due|accepted until|by)|submit[^.\n]{0,50}?\b(?:by|before)|avant le|au plus tard|jusqu['’]au|clôture|cl[oô]ture|soumission[^.\n]{0,40}|envoyer[^.\n]{0,60}|propositions?[^.\n]{0,60}?(?:avant|pour) le|abstracts?[^.\n]{0,50}?(?:by|before|until)|inscriptions?[^.\n]{0,30}?(?:avant|jusqu)|registration[^.\n]{0,30}?(?:by|before|until|closes))[^.\n]{0,25}$/i;
const ENTETE = /(^|\n)\s*(>?\s*(date|envoy[ée]|sent|le)\s*:?[^\n]{0,30}$|>?\s*le\s+[^\n]{0,20}$|on\s+[^\n]{0,20}$)/i;

export function trouverDates(texte, { envoi = new Date() } = {}) {
  const t = texte;
  const r = [];
  const pris = [];
  const libre = (i, f) => !pris.some(([a, b]) => i < b && f > a);
  const ajouter = (index, fin, a, m, j, aFin, mFin, jFin, annee, js) => {
    if (!valide(a, m, j)) return;
    // Un jour de la semaine qui ne correspond pas à la date écrite en chiffres (« mardi 16 décembre 2026 », un mercredi) :
    // la date est gardée, les chiffres font foi, mais elle est notée douteuse (l'extraction par règles passe alors la main).
    const douteux = js != null && jourSemaine(a, m, j) !== js;
    const e = { iso: iso(a, m, j), isoFin: '', index, fin, annee, douteux };
    if (jFin && valide(aFin, mFin, jFin)) { const f = iso(aFin, mFin, jFin); if (f > e.iso) e.isoFin = f; }
    const avant = t.slice(Math.max(0, index - 90), index);
    const ligne = t.slice(t.lastIndexOf('\n', index - 1) + 1, index);
    e.role = LIMITE.test(avant.split(/\n\s*\n/).pop()) ? 'limite'
      : (/^\s*>?\s*(date|envoy[ée]|sent)\s*:/i.test(ligne) || /a écrit\s*:|wrote\s*:/i.test(t.slice(fin, fin + 120).split('\n')[0] + (t.slice(fin, fin + 160).split('\n')[1] ?? '')) && /^\s*>?\s*(le|on)\b/i.test(ligne)) ? 'entete'
      : 'evenement';
    r.push(e); pris.push([index, fin]);
  };
  const an = (s, m, j, js) => s ? Number(s.length === 2 ? '20' + s : s) : deviner(m, j, envoi, js);
  let m;
  // Français, intervalle dans le même mois : « du 3 au 5 décembre 2026 », « 3-4 déc. », « les 3 et 4 décembre ».
  const reFrInt = new RegExp(`${JOUR_FR_RE}(1er|\\d{1,2})(?:er)?\\s*(?:-|–|au|et|&)\\s*${JOUR_FR_RE}(1er|\\d{1,2})(?:er)?\\s+${MOIS_FR_RE}(?:\\s+(\\d{4}))?`, 'giu');
  while ((m = reFrInt.exec(t))) {
    const mo = moisFr(m[5]); const j1 = parseInt(m[2]), j2 = parseInt(m[4]);
    const js = m[1] ? JOURS_FR[m[1].toLowerCase()] : null;
    const a = an(m[6], mo, j1, js);
    if (a && j2 > j1 && libre(m.index, m.index + m[0].length)) ajouter(m.index, m.index + m[0].length, a, mo, j1, a, mo, j2, !!m[6], js);
  }
  // Français, date seule : « jeudi 12 décembre 2026 », « 1er déc. », « le 3 mars ».
  const reFr = new RegExp(`${JOUR_FR_RE}(1er|\\d{1,2})(?:er)?\\s+${MOIS_FR_RE}(?:\\s+(\\d{4}))?(?![\\p{L}])`, 'giu');
  while ((m = reFr.exec(t))) {
    if (!libre(m.index, m.index + m[0].length)) continue;
    const mo = moisFr(m[3]); const j = parseInt(m[2]);
    const js = m[1] ? JOURS_FR[m[1].toLowerCase()] : null;
    // « mars » ou « mai » sans jour de semaine ni année, pris dans une phrase (« 3 mai » reste une date)
    const a = an(m[4], mo, j, js);
    if (a) ajouter(m.index, m.index + m[0].length, a, mo, j, null, null, null, !!m[4], js);
  }
  // Anglais : « Thursday, December 12, 2026 », « Dec. 3-5, 2026 », « March 3 ».
  const reEnMJ = new RegExp(`${JOUR_EN_RE}${MOIS_EN_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*(?:-|–|to)\\s*(\\d{1,2})(?:st|nd|rd|th)?)?(?:,?\\s+(\\d{4}))?(?![\\d\\p{L}])`, 'giu');
  while ((m = reEnMJ.exec(t))) {
    if (!libre(m.index, m.index + m[0].length)) continue;
    const mo = moisEn(m[2]); const j = parseInt(m[3]);
    // « may » et « march » sont aussi des mots courants : sans majuscule, on les ignore.
    if (/^(may|mar|march|jun|jan|sun|sat|wed)$/i.test(m[2].replace('.', '')) && m[2][0] === m[2][0].toLowerCase()) continue;
    const js = m[1] ? JOURS_EN[m[1].toLowerCase()] : null;
    const a = an(m[5], mo, j, js);
    if (a) ajouter(m.index, m.index + m[0].length, a, mo, j, a, mo, m[4] ? parseInt(m[4]) : null, !!m[5], js);
  }
  // Anglais (et français abrégé sans « er ») : « 12 December 2026 », « 3-5 March 2027 ».
  const reEnJM = new RegExp(`${JOUR_EN_RE}(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*(?:-|–)\\s*(\\d{1,2})(?:st|nd|rd|th)?)?\\s+(?:of\\s+)?${MOIS_EN_RE},?(?:\\s+(\\d{4}))?(?![\\d\\p{L}])`, 'giu');
  while ((m = reEnJM.exec(t))) {
    if (!libre(m.index, m.index + m[0].length)) continue;
    if (/^(may|mar|march|jun|jan)$/i.test(m[4].replace('.', '')) && m[4][0] === m[4][0].toLowerCase() && !m[5]) continue;
    const mo = moisEn(m[4]); const j = parseInt(m[2]);
    const js = m[1] ? JOURS_EN[m[1].toLowerCase()] : null;
    const a = an(m[5], mo, j, js);
    if (a) ajouter(m.index, m.index + m[0].length, a, mo, j, a, mo, m[3] ? parseInt(m[3]) : null, !!m[5], js);
  }
  // Numérique : ISO, puis jour/mois/année (ordre français ; en anglais seulement si le jour dépasse 12, sinon ambigu).
  const reIso = /\b(20\d\d)-(\d{2})-(\d{2})\b/g;
  while ((m = reIso.exec(t))) if (libre(m.index, m.index + m[0].length)) ajouter(m.index, m.index + m[0].length, +m[1], +m[2], +m[3], null, null, null, true, null);
  const anglais = estAnglais(t);
  const reNum = /(?<![\d/.])(\d{1,2})[/.](\d{1,2})[/.](20\d\d|\d{2})(?![\d/.])/g;
  while ((m = reNum.exec(t))) {
    if (!libre(m.index, m.index + m[0].length)) continue;
    let j = +m[1], mo = +m[2];
    if (anglais) { if (mo > 12 && j <= 12) [j, mo] = [mo, j]; else if (j <= 12) continue; }
    const a = Number(m[3].length === 2 ? '20' + m[3] : m[3]);
    ajouter(m.index, m.index + m[0].length, a, mo, j, null, null, null, true, null);
  }
  r.sort((a, b) => a.index - b.index);
  // « du 30 novembre au 2 décembre 2026 », « December 30, 2026 - January 2, 2027 » : un seul intervalle.
  for (let i = 0; i < r.length - 1; i++) {
    const a = r[i], b = r[i + 1];
    if (!a.isoFin && b.iso > a.iso && a.role === b.role && /^\s*(au|à|-|–|to|until|through|jusqu['’]au)\s*$/i.test(t.slice(a.fin, b.index))) {
      a.isoFin = b.isoFin || b.iso; a.fin = b.fin; r.splice(i + 1, 1);
    }
  }
  return r;
}

export function estAnglais(t) {
  const s = ' ' + sansAccents(t.toLowerCase()).slice(0, 6000) + ' ';
  const fr = (s.match(/ (le|la|les|des|du|une|et|pour|dans|sur|avec) /g) ?? []).length;
  const en = (s.match(/ (the|and|of|for|with|on|in|will|be|is|are) /g) ?? []).length;
  return en > fr * 1.3;
}

// Heures : « 14h », « 14 h 30 », « 14h-16h », « 14:00 », « 2 pm », « 2:30 p.m. ».
export function trouverHeures(texte) {
  const r = [];
  let m;
  const reH = /(?<![\d,.])([01]?\d|2[0-3])\s*[hH]\s*([0-5]\d)?(?![\d\p{L}])/gu;
  while ((m = reH.exec(texte))) {
    // « 48h », « 24h/24 » : durées, pas des heures
    if (/^\s*\/|^\s*(chrono|sur)/.test(texte.slice(m.index + m[0].length, m.index + m[0].length + 6))) continue;
    r.push({ hhmm: `${m[1].padStart(2, '0')}:${m[2] ?? '00'}`, index: m.index });
  }
  const reC = /(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)(?:\s*([ap])\.?\s?m\.?)?(?![\d:])/gi;
  while ((m = reC.exec(texte))) {
    let h = +m[1];
    if (m[3]) { if (h > 12) continue; if (m[3].toLowerCase() === 'p' && h < 12) h += 12; if (m[3].toLowerCase() === 'a' && h === 12) h = 0; }
    r.push({ hhmm: `${String(h).padStart(2, '0')}:${m[2]}`, index: m.index });
  }
  const reAm = /(?<![\d:])(1[0-2]|0?[1-9])\s*([ap])\.?\s?m\.?(?![\p{L}])/giu;
  while ((m = reAm.exec(texte))) {
    let h = +m[1];
    if (m[2].toLowerCase() === 'p' && h < 12) h += 12; if (m[2].toLowerCase() === 'a' && h === 12) h = 0;
    r.push({ hhmm: `${String(h).padStart(2, '0')}:00`, index: m.index });
  }
  return r.sort((a, b) => a.index - b.index);
}

export { sansAccents };
