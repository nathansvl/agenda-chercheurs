// Abonnement d'agenda (S6) : adresse secrète, révocable, qui ne contient que les événements choisis.
import crypto from 'node:crypto';
import { commeUtilisateur, pool } from './db';
import { NOM } from './marque';

export const hacher = (jeton: string) => crypto.createHash('sha256').update(jeton).digest('hex');

export async function nouveauJetonAgenda(userId: string) {
  const jeton = crypto.randomBytes(24).toString('base64url');
  await commeUtilisateur(userId, c => c.query(
    `insert into jetons_agenda (user_id, jeton_hash) values ($1, $2) on conflict (user_id) do update set jeton_hash = $2, cree_le = now()`,
    [userId, hacher(jeton)]));
  return jeton;
}

const echapper = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const plier = (ligne: string) => {
  const out: string[] = []; let reste = ligne;
  while (Buffer.byteLength(reste) > 74) { let n = 74; while (Buffer.byteLength(reste.slice(0, n)) > 74) n--; out.push(reste.slice(0, n)); reste = ' ' + reste.slice(n); }
  out.push(reste); return out.join('\r\n');
};

/** Calendrier iCal d'une personne, retrouvée par le haché de son jeton (fonction SECURITY DEFINER côté base). */
export async function calendrier(jeton: string): Promise<string | null> {
  const c = await pool('role_app').connect();
  try {
    const h = hacher(jeton);
    if (!(await c.query('select app.jeton_valide($1) ok', [h])).rows[0].ok) return null;
    const r = await c.query('select * from app.agenda_par_jeton($1)', [h]);
    const maintenant = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
    const lignes = ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${NOM}//FR`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${echapper(NOM)}`, 'X-WR-TIMEZONE:Europe/Paris', 'X-PUBLISHED-TTL:PT6H',
      'BEGIN:VTIMEZONE', 'TZID:Europe/Paris',
      'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
      'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
      'END:VTIMEZONE'];
    for (const e of r.rows) {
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
  } finally { c.release(); }
}
