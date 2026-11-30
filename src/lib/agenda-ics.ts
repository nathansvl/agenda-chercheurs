// Abonnement d'agenda (S6) : adresse secrète, révocable, qui ne contient que les événements choisis.
import crypto from 'node:crypto';
import { commeUtilisateur, pool } from './db';
import { NOM } from './marque';
import { lireProfil } from './profil';
import { trier } from './tri';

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
     on conflict (user_id) do update set jeton_hash = $2, cree_le = excluded.cree_le`,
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

const echapper = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const plier = (ligne: string) => {
  const out: string[] = []; let reste = ligne;
  while (Buffer.byteLength(reste) > 74) { let n = 74; while (Buffer.byteLength(reste.slice(0, n)) > 74) n--; out.push(reste.slice(0, n)); reste = ' ' + reste.slice(n); }
  out.push(reste); return out.join('\r\n');
};

/** Calendrier iCal d'une personne, retrouvée par le haché de son jeton (fonction SECURITY DEFINER côté base). */
export async function calendrier(jeton: string, tout = false): Promise<string | null> {
  const c = await pool('role_app').connect();
  try {
    const h = hacher(jeton);
    if (!(await c.query('select app.jeton_valide($1) ok', [h])).rows[0].ok) return null;
    const r = await c.query('select * from app.agenda_par_jeton($1)', [h]);
    // Tout l'agenda : ce que la liste montre (hors « plus loin », sauf personnes suivies), en plus des choix de la personne.
    if (tout) {
      const uid = (await c.query('select app.utilisateur_par_jeton($1) u', [h])).rows[0]?.u as string | undefined;
      if (uid) {
        const deja = new Set(r.rows.map((x: any) => x.id));
        const evts = await commeUtilisateur(uid, async c2 => {
          const p = await lireProfil(c2, uid);
          return p ? await trier(c2, p, {}) : [];
        });
        for (const e of evts) {
          if (deja.has(e.id) || e.avis === 'pas_pour_moi') continue;
          if (e.zone === 'loin' && !e.raisons.some(x => x.genre === 'personne')) continue;
          r.rows.push({ id: e.id, titre: e.titre, date_debut: e.date_debut, date_fin: e.date_fin, heure_debut: e.heure_debut, heure_fin: e.heure_fin,
            lieu: e.lieu, ville: e.ville, intervenants: e.intervenants, resume: e.resume, lien: e.lien, type: e.type, date_limite: e.date_limite, propose: true });
        }
        r.rows.sort((a: any, b: any) => String(a.date_debut).localeCompare(String(b.date_debut)));
      }
    }
    return ics(r.rows);
  } finally { c.release(); }
}

/** Fichier iCal d'une liste d'événements (abonnement, ou un seul événement ajouté depuis sa fiche). */
export function ics(rows: any[]): string {
  const maintenant = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const lignes = ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${NOM}//FR`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${echapper(NOM)}`, 'X-WR-TIMEZONE:Europe/Paris', 'X-PUBLISHED-TTL:PT6H',
    'BEGIN:VTIMEZONE', 'TZID:Europe/Paris',
    'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
    'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
    'END:VTIMEZONE'];
  for (const e of rows) {
    // Un appel ou une bourse : une échéance d'une journée à la date limite, avec un rappel 3 jours avant.
    if (e.date_limite && (e.type === 'appel' || e.type === 'financement')) {
      const dl = String(e.date_limite).replace(/-/g, '');
      const lendemain = new Date(e.date_limite + 'T12:00:00Z'); lendemain.setUTCDate(lendemain.getUTCDate() + 1);
      lignes.push('BEGIN:VEVENT', `UID:${e.id}-limite@agenda-chercheurs`, `DTSTAMP:${maintenant}`, `DTSTART;VALUE=DATE:${dl}`,
        `DTEND;VALUE=DATE:${lendemain.toISOString().slice(0, 10).replace(/-/g, '')}`, `SUMMARY:${echapper('Date limite : ' + e.titre)}`,
        `DESCRIPTION:${echapper(e.lien)}`, `URL:${e.lien}`, 'TRANSP:TRANSPARENT',
        'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${echapper('Date limite dans 3 jours : ' + e.titre)}`, 'TRIGGER:-P3D', 'END:VALARM', 'END:VEVENT');
      continue;
    }
    const d = String(e.date_debut).replace(/-/g, '');
    lignes.push('BEGIN:VEVENT', `UID:${e.id}@agenda-chercheurs`, `DTSTAMP:${maintenant}`);
    if (/^\d{2}:\d{2}$/.test(e.heure_debut)) {
      lignes.push(`DTSTART;TZID=Europe/Paris:${d}T${e.heure_debut.replace(':', '')}00`);
      // Aucune heure de fin inventée : sans fin connue, l'événement n'a qu'un début.
      if (/^\d{2}:\d{2}$/.test(e.heure_fin)) lignes.push(`DTEND;TZID=Europe/Paris:${String(e.date_fin ?? e.date_debut).replace(/-/g, '')}T${e.heure_fin.replace(':', '')}00`);
    } else {
      const fin = new Date((e.date_fin ?? e.date_debut) + 'T12:00:00Z'); fin.setUTCDate(fin.getUTCDate() + 1);
      lignes.push(`DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${fin.toISOString().slice(0, 10).replace(/-/g, '')}`);
    }
    lignes.push(`SUMMARY:${echapper(e.titre)}`, `LOCATION:${echapper([e.lieu, e.ville].filter(Boolean).join(', '))}`,
      `DESCRIPTION:${echapper([e.intervenants, e.resume, e.lien].filter(Boolean).join('\n\n'))}`, `URL:${e.lien}`, `STATUS:${e.valeur === 'jyvais' ? 'CONFIRMED' : 'TENTATIVE'}`, 'END:VEVENT');
  }
  lignes.push('END:VCALENDAR');
  return lignes.map(plier).join('\r\n') + '\r\n';
}
