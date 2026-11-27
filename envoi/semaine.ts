// Mail de la semaine (V5), le jour choisi par chaque personne (lundi par défaut) : seulement s'il y a du nouveau. Tourne dans une tâche planifiée, avec le rôle role_envoi.
// Usage : npx tsx --env-file=.env.local envoi/semaine.ts [--essai adresse@exemple] [--sans-envoi]
//   --essai : n'écrit qu'à cette adresse (doit être celle d'un compte existant) ; --sans-envoi : affiche sans envoyer.
import pg from 'pg';
import { lireProfil } from '../src/lib/profil';
import { trier, type Trie } from '../src/lib/tri';
import { traduire, dateLongue, type Langue } from '../src/i18n';
import { envoyer } from '../src/lib/mail';
import { NOM } from '../src/lib/marque';

const arg = (n: string) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const essai = arg('--essai');
const sansEnvoi = process.argv.includes('--sans-envoi');
const SITE = process.env.SITE_URL ?? 'https://agenda-chercheurs.vercel.app';
const MAX_NOUVEAUX = 6;

const c = new pg.Client({ connectionString: `postgresql://role_envoi:${encodeURIComponent(process.env.ROLE_ENVOI_MDP!)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect();

// Chaque matin, la tâche n'écrit qu'aux personnes qui ont choisi ce jour-là (1 = lundi ... 7 = dimanche).
const aujourdhui = new Date();
const jourIso = ((aujourdhui.getUTCDay() + 6) % 7) + 1;
const semaine = aujourdhui.toISOString().slice(0, 10);
const dans7 = new Date(aujourdhui); dans7.setUTCDate(dans7.getUTCDate() + 7);
const lundi = aujourdhui;

const echapper = (s: string) => s.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]!));
const P = 'margin:0 0 4px';

const comptes = (await c.query(`select u.id, u.email from auth."user" u join app.profils p on p.user_id = u.id
  where p.recevoir_mail and p.onboarding_fini ${essai ? 'and u.email = $1' : 'and p.jour_mail = $1'}`, essai ? [essai] : [jourIso])).rows;

let envoyes = 0;
for (const { id, email } of comptes) {
  const profil = await lireProfil(c as any, id);
  if (!profil) continue;
  const l = (profil.langue as Langue) ?? 'fr';
  const t = traduire(l);
  const deja = new Set((await c.query('select unnest(evenements) e from envois where user_id = $1', [id])).rows.map(r => r.e));
  if ((await c.query("select 1 from envois where user_id = $1 and semaine > $2::date - 6 and envoye_le is not null", [id, semaine])).rowCount && !essai) continue;

  const tous = await trier(c as any, profil);
  const nouveaux = tous.filter(e => e.zone === 'proche' && !deja.has(e.id) && e.avis !== 'pas_pour_moi').sort((a, b) => b.score - a.score);
  const principaux = nouveaux.filter(e => !e.date_limite).slice(0, MAX_NOUVEAUX).sort((a, b) => a.date_debut.localeCompare(b.date_debut));
  const echeances = nouveaux.filter(e => e.date_limite).slice(0, 4);
  const ailleurs = tous.filter(e => e.zone === 'ailleurs' && !deja.has(e.id)).slice(0, profil.curiosite === 2 ? 3 : profil.curiosite === 1 ? 2 : 0);
  const semaineEvt = tous.filter(e => (e.avis === 'jyvais' || e.avis === 'interesse') && e.date_debut >= semaine && e.date_debut < dans7.toISOString().slice(0, 10));
  if (!principaux.length && !echeances.length && !ailleurs.length) continue; // rien de neuf : pas de mail

  const ligne = (e: Trie) => {
    const lieu = e.en_ligne ? t('agenda.en_ligne') : [e.lieu, e.ville].filter(Boolean).join(', ');
    const raison = e.raisons.map(r => r.libelle).join(', ');
    return {
      html: `<p style="${P}"><span style="color:#5b6560">${echapper(dateLongue(l, e.date_debut))}${e.heure_debut ? ', ' + e.heure_debut : ''}${lieu ? ', ' + echapper(lieu) : ''}</span></p>
<p style="${P}"><a href="${echapper(e.lien)}" style="color:#2a4c9b;font-weight:600">${echapper(e.titre)}</a></p>
${e.intervenants ? `<p style="${P}">${echapper(e.intervenants)}</p>` : ''}
${e.date_limite ? `<p style="${P}"><strong>${echapper(t('agenda.date_limite', { date: dateLongue(l, e.date_limite) }))}</strong></p>` : ''}
<p style="margin:0 0 20px;font-size:14px;color:#5b6560">${echapper(t('agenda.pour_toi'))} : ${echapper(raison)}</p>`,
      texte: `${dateLongue(l, e.date_debut)}${e.heure_debut ? ', ' + e.heure_debut : ''}${lieu ? ', ' + lieu : ''}\n${e.titre}\n${e.intervenants ? e.intervenants + '\n' : ''}${e.lien}\n`,
    };
  };
  const bloc = (titre: string, liste: Trie[]) => liste.length ? {
    html: `<p style="margin:28px 0 10px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#5b6560;font-weight:600">${echapper(titre)}</p>` + liste.map(e => ligne(e).html).join(''),
    texte: `\n${titre.toUpperCase()}\n\n` + liste.map(e => ligne(e).texte).join('\n'),
  } : { html: '', texte: '' };

  const blocs = [bloc(t('mail.lundi.semaine'), semaineEvt), bloc(t('mail.lundi.nouveau'), principaux), bloc(t('agenda.ailleurs'), ailleurs), bloc(t('agenda.a_preparer'), echeances)];
  const html = `<div style="max-width:600px;font-family:system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;font-size:16px;line-height:1.5;color:#17201c">
<p>${echapper(t('mail.lundi.bonjour'))}</p>
<p><a href="${SITE}/agenda" style="color:#2a4c9b">${echapper(t('mail.lundi.voir'))}</a></p>
${blocs.map(b => b.html).join('')}
<div style="border-top:3px solid #17201c;margin-top:32px;padding-top:12px;font-size:14px;color:#5b6560">
<p style="${P}">${echapper(t('mail.lundi.pied'))}</p>
<p style="${P}"><a href="${SITE}/reglages" style="color:#2a4c9b">${echapper(t('mail.lundi.reglages'))}</a></p>
</div></div>`;
  const texte = `${t('mail.lundi.bonjour')}\n${t('mail.lundi.voir')} : ${SITE}/agenda\n${blocs.map(b => b.texte).join('')}\n---\n${t('mail.lundi.pied')}\n${t('mail.lundi.reglages')} : ${SITE}/reglages\n`;
  const objet = t('mail.lundi.objet', { nom: NOM });

  if (sansEnvoi) { console.log(`--- ${email} (${l})\n${objet}\n${texte}`); continue; }
  const ids = [...principaux, ...echeances, ...ailleurs].map(e => e.id);
  await c.query(`insert into envois (user_id, semaine, evenements) values ($1,$2,$3) on conflict (user_id, semaine) do update set evenements = $3`, [id, semaine, ids]);
  await envoyer({ a: email, objet, texte, html });
  await c.query('update envois set envoye_le = now() where user_id = $1 and semaine = $2', [id, semaine]);
  envoyes++;
}
console.log(`${envoyes} mail(s) envoyé(s) sur ${comptes.length} compte(s).`);
await c.end();
