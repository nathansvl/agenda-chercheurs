// « Ajouter à mon agenda » et « Itinéraire » d'une sortie du Var (10/12/2026, tests W1 à W7, P8 et P9). Sans compte ni clé :
// liens vers Google Agenda et Outlook, fichier .ics (route /var/ics/<id>.ics), itinéraire Google Maps en voiture et en
// transports en commun. Module autonome : celui des chercheurs (agenda-ics.ts) lit la base et le profil des chercheurs.
// Toutes les sorties sont dans le Var, donc à l'heure de Paris (TZID Europe/Paris dans le .ics).
import type { SortieVue } from './var-sorties';
import type { Depart } from './var-trajets';

const ZONE = 'Europe/Paris';
type Pour = Pick<SortieVue, 'id' | 'titre' | 'debut' | 'fin' | 'jours' | 'continu' | 'h0' | 'h1' | 'lieuPrecis' | 'ville' | 'lieu' | 'adresse' | 'lien' | 'phrase' | 'lat' | 'lon'>;

const compact = (d: string) => d.replace(/-/g, '');
const lendemain = (d: string) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); };
const plusDeuxHeures = (h: string) => { const [a, b] = h.split(':').map(Number); const m = Math.min(a * 60 + b + 120, 23 * 60 + 59); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

/** Décalage de Paris (minutes) à un instant donné, par Intl (heure d'été comprise). */
function decalageParis(utcMs: number) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(utcMs)).map(x => [x.type, x.value]));
  return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - utcMs) / 6e4;
}
/** « 2026-12-12 » et « 14:00 » à Paris, en instant UTC ISO (« 2026-12-12T13:00:00Z »). */
export function parisVersUtc(d: string, h: string) {
  const [a, m, j] = d.split('-').map(Number), [hh, mm] = h.split(':').map(Number);
  const naif = Date.UTC(a, m - 1, j, hh, mm);
  const t = naif - decalageParis(naif - decalageParis(naif) * 6e4) * 6e4;
  return new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** Le créneau à mettre dans l'agenda : le jour montré (ou le premier jour), avec ses heures ; sans heure, la journée. Une
 *  sortie en continu (exposition) s'ajoute sur la journée choisie, pas sur trois mois. */
const aujourdhuiParis = () => new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
export function creneau(s: Pour, jour?: string, auj = aujourdhuiParis()) {
  // LOG15 (revue du 14/12/2026) : une exposition ouverte depuis septembre, ajoutée sans jour choisi (rubrique « En ce
  // moment »), se posait à sa date de début, déjà passée. Elle se pose aujourd'hui, ou à son ouverture si elle est à venir.
  const enCours = s.debut > auj ? s.debut : s.fin && auj > s.fin ? s.fin : auj;
  const j = jour && (s.continu || s.jours.includes(jour)) ? jour : s.continu ? (s.jours[0] ?? enCours) : (s.jours[0] ?? s.debut);
  if (!s.h0) return { jour: j, journee: true as const, debut: '', fin: '' };
  return { jour: j, journee: false as const, debut: s.h0, fin: s.h1 || plusDeuxHeures(s.h0) };
}

const lieuDe = (s: Pour) => {
  const l = [s.lieuPrecis, s.ville].filter(Boolean).join(', ');
  return l || s.adresse || s.lieu || '';
};
const details = (s: Pour) => [(s.phrase ?? '').trim(), s.lien].filter(Boolean).join('\n\n');

export function lienGoogle(s: Pour, jour?: string) {
  const c = creneau(s, jour);
  const dates = c.journee ? `${compact(c.jour)}/${compact(lendemain(c.jour))}`
    : `${compact(c.jour)}T${c.debut.replace(':', '')}00/${compact(c.jour)}T${c.fin.replace(':', '')}00`;
  const q = new URLSearchParams({ action: 'TEMPLATE', text: s.titre, dates, details: details(s), location: lieuDe(s), ctz: ZONE });
  return `https://calendar.google.com/calendar/render?${q}`;
}

export function lienOutlook(s: Pour, jour?: string) {
  const c = creneau(s, jour);
  const q = new URLSearchParams({ path: '/calendar/action/compose', rru: 'addevent', subject: s.titre, body: details(s), location: lieuDe(s),
    startdt: c.journee ? c.jour : parisVersUtc(c.jour, c.debut), enddt: c.journee ? lendemain(c.jour) : parisVersUtc(c.jour, c.fin) });
  if (c.journee) q.set('allday', 'true');
  return `https://outlook.live.com/calendar/0/deeplink/compose?${q}`;
}

/** Adresse du fichier .ics (même origine). Le jour choisi part dans l'adresse pour une sortie de plusieurs jours. */
export const lienIcs = (s: Pick<SortieVue, 'id'>, jour?: string) => `/var/ics/${encodeURIComponent(s.id)}.ics${jour ? `?jour=${jour}` : ''}`;

const echapper = (t: string) => t.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
/** Lignes iCal pliées à 75 octets (RFC 5545). */
function plier(l: string) {
  const b = Buffer.from(l, 'utf8');
  if (b.length <= 75) return l;
  const out: string[] = []; let i = 0, prem = true;
  while (i < b.length) {
    let n = prem ? 75 : 74;
    while (i + n < b.length && (b[i + n] & 0xc0) === 0x80) n--;
    out.push((prem ? '' : ' ') + b.subarray(i, i + n).toString('utf8')); i += n; prem = false;
  }
  return out.join('\r\n');
}

export function icsSortie(s: Pour, jour?: string, maintenant = new Date()) {
  const c = creneau(s, jour);
  const stamp = maintenant.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const quand = c.journee
    ? [`DTSTART;VALUE=DATE:${compact(c.jour)}`, `DTEND;VALUE=DATE:${compact(lendemain(c.jour))}`]
    : [`DTSTART;TZID=${ZONE}:${compact(c.jour)}T${c.debut.replace(':', '')}00`, `DTEND;TZID=${ZONE}:${compact(c.jour)}T${c.fin.replace(':', '')}00`];
  const lignes = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Aux aguets//Var//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VTIMEZONE', `TZID:${ZONE}`,
    'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
    'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
    'END:VTIMEZONE',
    'BEGIN:VEVENT', `UID:var-${s.id.replace(/[^A-Za-z0-9._-]/g, '')}-${c.jour}@auxaguets.org`, `DTSTAMP:${stamp}`, ...quand,
    `SUMMARY:${echapper(s.titre)}`,
    ...(lieuDe(s) ? [`LOCATION:${echapper(lieuDe(s))}`] : []),
    ...(s.lat != null && s.lon != null ? [`GEO:${s.lat};${s.lon}`] : []),
    ...(details(s) ? [`DESCRIPTION:${echapper(details(s))}`] : []),
    ...(/^https?:\/\//.test(s.lien) ? [`URL:${s.lien}`] : []),
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return lignes.map(plier).join('\r\n') + '\r\n';
}

/** Itinéraire Google Maps (sans clé, API « dir » publique) depuis le lieu de départ de la personne, en voiture ou en
 *  transports en commun. Destination : les coordonnées de la sortie quand on les a, sinon son adresse. */
export function itineraire(s: Pour, depart: Depart | null | undefined, mode: 'driving' | 'transit') {
  const destination = s.lat != null && s.lon != null ? `${s.lat},${s.lon}` : [lieuDe(s), 'Var'].filter(Boolean).join(', ');
  const q = new URLSearchParams({ api: '1', destination, travelmode: mode });
  if (depart) q.set('origin', `${depart.lat},${depart.lon}`);
  return `https://www.google.com/maps/dir/?${q}`;
}
