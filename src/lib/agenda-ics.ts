// Abonnement d'agenda (S6) : adresse secrète, révocable, qui ne contient que les événements choisis.
import { noter } from './usage';
import crypto from 'node:crypto';
import { commeUtilisateur } from './db';
import { NOM } from './marque';
import { lireProfil } from './profil';
import { aujourdhui, chargerDonnees, sujetsDuTri, listeAffichee, dansLaListe } from './tri';
import { LANGUES, traduire, type Langue } from '../i18n';
import localist from '../../collecte/localist.json';

export const hacher = (jeton: string) => crypto.createHash('sha256').update(jeton).digest('hex');

const envVar = (k: string) => (import.meta.env?.[k] ?? process.env[k]) as string | undefined;

// F06 : l'adresse se réaffiche sans être stockée en clair. Le jeton est dérivé (HMAC) d'une clé du serveur, de la personne
// et de l'instant de création ; la base ne garde que son haché, qui reste seul juge à la lecture du calendrier.
// Changer d'adresse change l'instant, donc le jeton : l'ancienne adresse cesse de marcher.
function deriver(userId: string, ms: string) {
  const secret = envVar('BETTER_AUTH_SECRET');
  if (!secret) throw new Error('BETTER_AUTH_SECRET manquant');
  const cle = crypto.createHash('sha256').update('agenda-ics|' + secret).digest();
  return crypto.createHmac('sha256', cle).update(`${userId}|${ms}`).digest('base64url').slice(0, 32);
}

export async function nouveauJetonAgenda(userId: string) {
  const ms = String(Date.now());
  const jeton = deriver(userId, ms);
  await commeUtilisateur(userId, c => c.query(
    `insert into jetons_agenda (user_id, jeton_hash, cree_le) values ($1, $2, 'epoch'::timestamptz + $3::bigint * interval '1 millisecond')
     on conflict (user_id, espace) do update set jeton_hash = $2, cree_le = excluded.cree_le`,
    [userId, hacher(jeton), ms]));
  return jeton;
}

/** Jeton actuel, recalculé ; null si aucune adresse, ou si elle date d'avant la dérivation (jeton aléatoire, impossible à réafficher). */
export async function jetonAgenda(userId: string): Promise<{ jeton: string | null; existe: boolean }> {
  const r = await commeUtilisateur(userId, async c => (await c.query(
    `select jeton_hash, round(extract(epoch from cree_le) * 1000)::bigint::text ms from jetons_agenda where user_id = $1`, [userId])).rows[0]);
  if (!r) return { jeton: null, existe: false };
  const jeton = deriver(userId, r.ms);
  return { jeton: hacher(jeton) === r.jeton_hash ? jeton : null, existe: true };
}

/** Liens d'ajout pour chaque calendrier, à partir de l'origine du site. */
export function liensAgenda(origine: string, jeton: string) {
  const https = `${origine}/api/agenda/${jeton}.ics`;
  const webcal = https.replace(/^https?/, 'webcal');
  const nom = encodeURIComponent(NOM);
  const tout = https + '?tout=1', webcalTout = webcal + '?tout=1';
  return {
    tout: { adresse: tout, google: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcalTout)}`, apple: webcalTout,
      outlook: `https://outlook.office.com/calendar/0/addfromweb?url=${encodeURIComponent(tout)}&name=${nom}`,
      outlookPerso: `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(tout)}&name=${nom}` },
    adresse: https,
    google: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`,
    apple: webcal,
    outlook: `https://outlook.office.com/calendar/0/addfromweb?url=${encodeURIComponent(https)}&name=${nom}`,
    outlookPerso: `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(https)}&name=${nom}`,
  };
}

// R04 (30/11/2026) : fuseau d'un événement. Les collecteurs gardent l'heure locale de la source (14 h à Chicago s'enregistre
// « 14:00 »), alors que les liens d'agenda et le .ics la donnaient comme une heure de Paris : 7 h d'écart dans l'agenda de la
// personne. On retrouve le fuseau du lieu : par le pays quand il n'en a qu'un, par la ville ou les coordonnées aux États-Unis
// et au Canada. Pays inconnu (« ?? ») ou absent de la table : Europe/Paris, comme avant. États-Unis ou Canada sans ville ni
// coordonnées reconnues : null, et l'événement part sans heure (journée entière) plutôt qu'à une heure fausse.
const FUSEAU_PAYS: Record<string, string> = {
  FR: 'Europe/Paris', MC: 'Europe/Monaco', AD: 'Europe/Andorra', BE: 'Europe/Brussels', LU: 'Europe/Luxembourg', NL: 'Europe/Amsterdam',
  DE: 'Europe/Berlin', AT: 'Europe/Vienna', CH: 'Europe/Zurich', LI: 'Europe/Vaduz', IT: 'Europe/Rome', SM: 'Europe/San_Marino',
  VA: 'Europe/Vatican', MT: 'Europe/Malta', ES: 'Europe/Madrid', PT: 'Europe/Lisbon', GB: 'Europe/London', IE: 'Europe/Dublin',
  IS: 'Atlantic/Reykjavik', DK: 'Europe/Copenhagen', SE: 'Europe/Stockholm', NO: 'Europe/Oslo', FI: 'Europe/Helsinki',
  EE: 'Europe/Tallinn', LV: 'Europe/Riga', LT: 'Europe/Vilnius', PL: 'Europe/Warsaw', CZ: 'Europe/Prague', SK: 'Europe/Bratislava',
  HU: 'Europe/Budapest', SI: 'Europe/Ljubljana', HR: 'Europe/Zagreb', BA: 'Europe/Sarajevo', RS: 'Europe/Belgrade',
  ME: 'Europe/Podgorica', MK: 'Europe/Skopje', AL: 'Europe/Tirane', RO: 'Europe/Bucharest', MD: 'Europe/Chisinau',
  BG: 'Europe/Sofia', GR: 'Europe/Athens', CY: 'Asia/Nicosia', TR: 'Europe/Istanbul', UA: 'Europe/Kiev',
  // Amérique latine (CLACSO) et quelques pays d'un seul fuseau souvent cités par les sources.
  MX: 'America/Mexico_City', GT: 'America/Guatemala', SV: 'America/El_Salvador', HN: 'America/Tegucigalpa', NI: 'America/Managua',
  CR: 'America/Costa_Rica', PA: 'America/Panama', CU: 'America/Havana', DO: 'America/Santo_Domingo', PR: 'America/Puerto_Rico',
  CO: 'America/Bogota', VE: 'America/Caracas', EC: 'America/Guayaquil', PE: 'America/Lima', BO: 'America/La_Paz',
  CL: 'America/Santiago', AR: 'America/Argentina/Buenos_Aires', UY: 'America/Montevideo', PY: 'America/Asuncion', BR: 'America/Sao_Paulo',
  MA: 'Africa/Casablanca', DZ: 'Africa/Algiers', TN: 'Africa/Tunis', EG: 'Africa/Cairo', SN: 'Africa/Dakar', CI: 'Africa/Abidjan',
  CM: 'Africa/Douala', ZA: 'Africa/Johannesburg', IL: 'Asia/Jerusalem', LB: 'Asia/Beirut', IN: 'Asia/Kolkata', CN: 'Asia/Shanghai',
  HK: 'Asia/Hong_Kong', TW: 'Asia/Taipei', JP: 'Asia/Tokyo', KR: 'Asia/Seoul', SG: 'Asia/Singapore', NZ: 'Pacific/Auckland',
};
const groupe = (tz: string, villes: string) => Object.fromEntries(villes.split(',').map(v => [v.trim(), tz]));
// Villes des universités Localist (collecte/localist.json) et grandes villes universitaires, en minuscules sans accents.
const FUSEAU_VILLE: Record<string, Record<string, string>> = {
  US: {
    ...groupe('America/New_York', 'chestnut hill, hamilton, ithaca, greenville, boca raton, miami, coral gables, tallahassee, atlanta, washington, '
      + 'cambridge, boston, oxford, raleigh, chapel hill, athens, west lafayette, syracuse, towson, albany, newark, pittsburgh, kingston, rochester, '
      + 'knoxville, burlington, richmond, winston-salem, amherst, new york, philadelphia, princeton, new haven, providence, baltimore, '
      + 'ann arbor, detroit, columbus, durham, charlottesville, gainesville, orlando, tampa, buffalo, indianapolis, bloomington'),
    ...groupe('America/Chicago', 'auburn, chicago, evanston, baton rouge, stillwater, lawrence, denton, austin, richardson, dallas, houston, '
      + 'tuscaloosa, birmingham, nashville, new orleans, saint louis, st. louis, st louis, minneapolis, madison, milwaukee, iowa city, urbana, champaign'),
    ...groupe('America/Denver', 'boise, boulder, denver, salt lake city, albuquerque, fort collins'),
    ...groupe('America/Phoenix', 'phoenix, tempe, tucson'),
    ...groupe('America/Los_Angeles', 'corvallis, eugene, portland, seattle, san jose, stanford, palo alto, berkeley, san francisco, los angeles, '
      + 'riverside, irvine, san diego, santa barbara, santa cruz, davis, sacramento, reno, las vegas'),
    ...groupe('Pacific/Honolulu', 'honolulu'), ...groupe('America/Anchorage', 'anchorage'),
  },
  CA: {
    ...groupe('America/Toronto', 'montreal, quebec, sherbrooke, trois-rivieres, gatineau, ottawa, toronto, kingston, hamilton, waterloo, london, windsor'),
    ...groupe('America/Halifax', 'halifax, moncton, fredericton, charlottetown'), ...groupe('America/St_Johns', 'st. john’s, st john’s, st. johns, st johns'),
    ...groupe('America/Winnipeg', 'winnipeg'), ...groupe('America/Regina', 'regina, saskatoon'),
    ...groupe('America/Edmonton', 'edmonton, calgary'), ...groupe('America/Vancouver', 'vancouver, victoria, burnaby, kelowna'),
  },
};
// Coordonnées, quand la ville n'est pas reconnue : bandes de longitude, approchées aux frontières entre fuseaux.
function fuseauCoord(pays: string, lat: number, lon: number): string | null {
  if (pays === 'US') {
    if (lon < -140) return lat < 30 ? 'Pacific/Honolulu' : 'America/Anchorage';
    if (lon < -114.5) return 'America/Los_Angeles';
    if (lon < -109 && lat < 37) return 'America/Phoenix';
    if (lon < -101) return 'America/Denver';
    if (lon < -85) return 'America/Chicago';
    return 'America/New_York';
  }
  if (pays === 'CA') {
    if (lon < -120) return 'America/Vancouver';
    if (lon < -110) return 'America/Edmonton';
    if (lon < -102) return 'America/Regina';
    if (lon < -90) return 'America/Winnipeg';
    if (lon < -64) return 'America/Toronto';
    return lon < -60 ? 'America/Halifax' : 'America/St_Johns';
  }
  return null;
}
// Un événement Localist en ligne n'a ni ville ni coordonnées : l'adresse de sa fiche donne l'université, donc sa ville.
const VILLE_HOTE: Record<string, string> = Object.fromEntries((localist as { url: string; ville: string }[])
  .map(s => { try { return [new URL(s.url).hostname, s.ville]; } catch { return null; } }).filter((x): x is [string, string] => !!x));
const sansAccent = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/'/g, '’').trim();

export function fuseauDe(e: { pays?: string | null; ville?: string | null; lat?: number | null; lon?: number | null; lien?: string | null }): string | null {
  const pays = String(e.pays ?? '').toUpperCase();
  if (FUSEAU_PAYS[pays]) return FUSEAU_PAYS[pays];
  const villes = FUSEAU_VILLE[pays];
  if (!villes) return 'Europe/Paris';
  let ville = String(e.ville ?? '');
  if (!ville && e.lien) { try { ville = VILLE_HOTE[new URL(e.lien).hostname] ?? ''; } catch { /* lien illisible */ } }
  const parVille = villes[sansAccent(ville.split(',')[0])];
  if (parVille) return parVille;
  return e.lat != null && e.lon != null ? fuseauCoord(pays, e.lat, e.lon) : null;
}

const formats = new Map<string, Intl.DateTimeFormat>();
/** Décalage (ms) du fuseau sur l'heure universelle à l'instant donné. */
function decalage(tz: string, ms: number) {
  let f = formats.get(tz);
  if (!f) formats.set(tz, f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }));
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms;
}
/** Instant universel d'une date et d'une heure « HH:MM » lues dans le fuseau du lieu (deux passes pour les changements d'heure). */
export function versUtc(date: string, heure: string, tz: string): Date {
  const [a, m, j] = date.slice(0, 10).split('-').map(Number), [h, mi] = heure.split(':').map(Number);
  const brut = Date.UTC(a, m - 1, j, h, mi);
  let ms = brut - decalage(tz, brut);
  ms = brut - decalage(tz, ms);
  return new Date(ms);
}
const icsUtc = (d: Date) => d.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';

/** P4-21 (passe 4, 02/12/2026) : fin d'un événement à l'heure connue. Google créait 09:30 - 09:30 faute d'heure de fin :
 *  sans fin, ou avec une fin qui ne vient pas après le début, la fin vaut le début plus une heure (le lendemain si minuit passe). */
export function finParDefaut(dateFin: string, heureDebut: string, heureFin: string, dateDebut = dateFin): { date: string; heure: string } {
  const ok = (h: string) => /^\d{2}:\d{2}$/.test(h);
  if (ok(heureFin) && (dateFin > dateDebut || heureFin > heureDebut)) return { date: dateFin, heure: heureFin };
  const [h, m] = heureDebut.split(':').map(Number);
  const total = h * 60 + m + 60;
  let date = dateDebut;
  if (total >= 24 * 60) { const x = new Date(dateDebut + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); date = x.toISOString().slice(0, 10); }
  const r = total % (24 * 60);
  return { date, heure: `${String(Math.floor(r / 60)).padStart(2, '0')}:${String(r % 60).padStart(2, '0')}` };
}

/** P4-21 : lieu écrit dans un agenda. La ville n'est jamais ajoutée par défaut : seulement si le lieu n'en donne aucune
 *  (pas de code postal, ville absente du texte). Le .ics d'un séminaire de la MSH à Lyon 7e finissait par « Saint-Étienne ». */
export function lieuAgenda(lieu: string | null | undefined, ville: string | null | undefined): string {
  const l = String(lieu ?? '').trim(), v = String(ville ?? '').trim();
  if (!l) return v;
  if (!v) return l;
  const n = (s: string) => sansAccent(s).replace(/\bst\b/g, 'saint').replace(/\bste\b/g, 'sainte').replace(/[^a-z0-9]+/g, ' ').trim();
  if (/\b\d{4,5}\b/.test(l) || ` ${n(l)} `.includes(` ${n(v)} `)) return l;
  return `${l}, ${v}`;
}

// R14 (30/11/2026) : seul un lien http(s) est rendu cliquable ou écrit dans un agenda ; un « javascript: » collecté n'en sort jamais.
export function lienHttp(lien: string | null | undefined): string {
  try { const u = new URL(String(lien ?? '').trim()); return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : ''; } catch { return ''; }
}

// R28 (30/11/2026) : un retour chariot seul et tout autre caractère de contrôle ne peuvent plus ouvrir une ligne (propriété
// ou VEVENT injecté). Le texte échappe la barre oblique inverse, le point-virgule, la virgule et les sauts de ligne (RFC 5545, 3.3.11).
// Une URI (propriété URL) ne s'échappe pas comme du texte : lienHttp la rend normalisée par new URL, sans contrôle ni espace.
const CONTROLES = new RegExp('[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F]', 'g');
const echapper = (s: string) => String(s ?? '').replace(CONTROLES, '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');
const plier = (ligne: string) => {
  const out: string[] = []; let reste = ligne;
  while (Buffer.byteLength(reste) > 74) {
    let n = 74; while (Buffer.byteLength(reste.slice(0, n)) > 74) n--;
    // Ne jamais couper entre les deux moitiés d'un caractère hors du plan de base (emoji).
    const c = reste.charCodeAt(n - 1); if (c >= 0xd800 && c <= 0xdbff) n--;
    out.push(reste.slice(0, n)); reste = ' ' + reste.slice(n);
  }
  out.push(reste); return out.join('\r\n');
};
const langueSure = (l: unknown): Langue => ((LANGUES as readonly string[]).includes(String(l)) ? (l as Langue) : 'fr');

/** Calendrier iCal d'une personne, retrouvée par le haché de son jeton (fonctions SECURITY DEFINER côté base). */
export async function calendrier(jeton: string, tout = false): Promise<string | null> {
  const h = hacher(jeton);
  // R18 (30/11/2026) : une seule connexion du pool pour tout le calendrier. Avant, la connexion du jeton restait prise pendant
  // que le tri en demandait une seconde au même pool (3 au plus) : trois abonnements « tout » simultanés se bloquaient.
  return commeUtilisateur(null, async c => {
    const uid = (await c.query('select app.utilisateur_par_jeton($1) u', [h])).rows[0]?.u as string | undefined;
    if (!uid) return null;
    // Suivi (07/12/2026) : un logiciel d'agenda relit l'abonnement ; c'est la seule trace qu'il sert vraiment.
    noter(uid, { type: 'calendrier_lu', cible: tout ? 'abonnement_tout' : 'abonnement' });
    const r = await c.query('select * from app.agenda_par_jeton($1)', [h]);
    // La suite (profil, tri) se lit sous l'identité de la personne, dans la même transaction.
    await c.query("select set_config('app.user_id', $1, true)", [uid]);
    const p = await lireProfil(c, uid);
    // Tout l'agenda : ce que la liste montre, en plus des choix de la personne. LOG04 (revue du 14/12/2026) : même définition
    // que la page (listeAffichee puis dansLaListe) ; avant, un appel masqué d'office partait dans l'agenda du téléphone, un
    // événement du jour hors d'atteinte y restait, et les lointains « au cœur » montrés par la liste n'y étaient pas.
    if (tout && p) {
      const deja = new Set(r.rows.map((x: any) => x.id));
      const d = await chargerDonnees(c, p);
      const { sujets, domaines } = await sujetsDuTri(c, p);
      for (const e of await listeAffichee(c, p, d, [...sujets, ...domaines])) {
        if (deja.has(e.id) || e.avis === 'pas_pour_moi' || !dansLaListe(e)) continue;
        r.rows.push({ id: e.id, titre: e.titre, date_debut: e.date_debut, date_fin: e.date_fin, heure_debut: e.heure_debut, heure_fin: e.heure_fin,
          lieu: e.lieu, ville: e.ville, pays: e.pays, lat: e.lat, lon: e.lon, en_ligne: e.en_ligne, intervenants: e.intervenants, resume: e.resume,
          lien: e.lien, type: e.type, date_limite: e.date_limite, seances: e.seances, propose: true });
      }
      r.rows.sort((a: any, b: any) => String(a.date_debut).localeCompare(String(b.date_debut)));
    }
    return ics(r.rows, langueSure(p?.langue));
  });
}

/** Fichier iCal d'une liste d'événements (abonnement, ou un seul événement ajouté depuis sa fiche). */
export function ics(rows: any[], langue: Langue = 'fr'): string {
  // R37 (30/11/2026) : les libellés ajoutés par le site suivent la langue de la personne.
  const t = traduire(langue);
  const maintenant = icsUtc(new Date());
  const lignes = ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${NOM}//${langue.toUpperCase()}`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${echapper(NOM)}`, 'X-WR-TIMEZONE:Europe/Paris', 'X-PUBLISHED-TTL:PT6H',
    'BEGIN:VTIMEZONE', 'TZID:Europe/Paris',
    'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
    'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
    'END:VTIMEZONE'];
  for (const e of rows) {
    const lien = lienHttp(e.lien);
    // Un appel ou une bourse : une échéance d'une journée à la date limite, avec un rappel 3 jours avant.
    if (e.date_limite && (e.type === 'appel' || e.type === 'financement')) {
      const dl = String(e.date_limite).replace(/-/g, '');
      const lendemain = new Date(e.date_limite + 'T12:00:00Z'); lendemain.setUTCDate(lendemain.getUTCDate() + 1);
      lignes.push('BEGIN:VEVENT', `UID:${e.id}-limite@agenda-chercheurs`, `DTSTAMP:${maintenant}`, `DTSTART;VALUE=DATE:${dl}`,
        `DTEND;VALUE=DATE:${lendemain.toISOString().slice(0, 10).replace(/-/g, '')}`, `SUMMARY:${echapper(t('fiche.cal_limite', { titre: e.titre }))}`);
      if (lien) lignes.push(`DESCRIPTION:${echapper(lien)}`, `URL:${lien}`);
      lignes.push('TRANSP:TRANSPARENT',
        'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${echapper(t('fiche.cal_rappel_limite', { titre: e.titre }))}`, 'TRIGGER:-P3D', 'END:VALARM', 'END:VEVENT');
      continue;
    }
    // Séminaire en plusieurs séances (tests à l'aveugle du 01/12/2026, T1) : une entrée par séance à venir, chacune à son
    // jour et à ses heures, au lieu d'un bloc continu du premier au dernier jour.
    // LOG03 (revue du 14/12/2026) : dès qu'une liste de séances existe, chaque séance à venir est émise, même s'il n'en reste
    // qu'une (le bloc allait sinon de la première séance, passée, à la dernière).
    const aVenir = Array.isArray(e.seances) ? e.seances.map(String).filter((x: string) => x >= aujourdhui()) : [];
    if (aVenir.length >= 1 && e.seances.length > 1) {
      for (const jour of aVenir) lignes.push(...vevent({ ...e, date_debut: jour, date_fin: jour }, `${e.id}-${jour.replace(/-/g, '')}`, maintenant, lien));
      continue;
    }
    lignes.push(...vevent(e, e.id, maintenant, lien));
  }
  lignes.push('END:VCALENDAR');
  return lignes.map(plier).join('\r\n') + '\r\n';
}

/** Un VEVENT daté (pas une échéance) : heures dans le fuseau du lieu quand elles sont connues, sinon sur la journée. */
function vevent(e: any, uid: string, maintenant: string, lien: string): string[] {
    const lignes: string[] = [];
    const d = String(e.date_debut).replace(/-/g, '');
    lignes.push('BEGIN:VEVENT', `UID:${uid}@agenda-chercheurs`, `DTSTAMP:${maintenant}`);
    const tz = /^\d{2}:\d{2}$/.test(e.heure_debut) ? fuseauDe(e) : null;
    if (tz) {
      // Paris garde son TZID (bloc VTIMEZONE ci-dessus) ; un autre fuseau part en heure universelle, que tout agenda convertit.
      const quand = (date: string, heure: string) => tz === 'Europe/Paris'
        ? `;TZID=Europe/Paris:${date.replace(/-/g, '')}T${heure.replace(':', '')}00` : `:${icsUtc(versUtc(date, heure, tz))}`;
      lignes.push(`DTSTART${quand(String(e.date_debut), e.heure_debut)}`);
      // P4-21 (passe 4, 02/12/2026) : sans fin connue (ou une fin qui ne suit pas le début), l'agenda affichait un événement de
      // durée nulle ; il dure alors une heure (DURATION, juste dans tous les fuseaux).
      const dFin = String(e.date_fin ?? e.date_debut), dDeb = String(e.date_debut);
      if (/^\d{2}:\d{2}$/.test(e.heure_fin) && (dFin > dDeb || e.heure_fin > e.heure_debut)) lignes.push(`DTEND${quand(dFin, e.heure_fin)}`);
      else lignes.push('DURATION:PT1H');
    } else {
      const fin = new Date((e.date_fin ?? e.date_debut) + 'T12:00:00Z'); fin.setUTCDate(fin.getUTCDate() + 1);
      lignes.push(`DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${fin.toISOString().slice(0, 10).replace(/-/g, '')}`);
    }
    // P4-21 : la ville n'est ajoutée au lieu que s'il n'en donne aucune (lieuAgenda).
    lignes.push(`SUMMARY:${echapper(e.titre)}`, `LOCATION:${echapper(lieuAgenda(e.lieu, e.ville))}`,
      `DESCRIPTION:${echapper([e.intervenants, e.resume, lien].filter(Boolean).join('\n\n'))}`);
    if (lien) lignes.push(`URL:${lien}`);
    lignes.push(`STATUS:${e.valeur === 'jyvais' ? 'CONFIRMED' : 'TENTATIVE'}`, 'END:VEVENT');
    return lignes;
}
