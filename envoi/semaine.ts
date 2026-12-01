// Mail de la semaine (V5), le jour choisi par chaque personne (lundi par défaut) : seulement s'il y a du nouveau. Tourne dans une tâche planifiée, avec le rôle role_envoi.
// Usage : npx tsx --env-file=.env.local envoi/semaine.ts [--essai adresse@exemple] [--sans-envoi]
//   --essai : n'écrit qu'à cette adresse (doit être celle d'un compte existant) ; --sans-envoi : affiche sans envoyer.
import pg from 'pg';
import { lireProfil } from '../src/lib/profil';
import { trier, type Trie } from '../src/lib/tri';
import { traduire, dateLongue, nomDiscipline, type Langue } from '../src/i18n';
import { envoyer } from '../src/lib/mail';
import { NOM } from '../src/lib/marque';
import { dureeLisible, dureeTrajet, lieuLisible, prixCourt } from '../src/lib/lieux';
import { estRevue } from '../src/lib/tri';
import { lienHttp } from '../src/lib/agenda-ics';

const arg = (n: string) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const essai = arg('--essai');
const sansEnvoi = process.argv.includes('--sans-envoi');
const SITE = process.env.SITE_URL ?? process.env.BETTER_AUTH_URL ?? 'https://auxaguets.org';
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

// 30/11/2026 (R12) : rattrapage si GitHub saute un déclenchement. Chaque compte a une échéance, le dernier jour choisi passé
// (aujourd'hui compris, 6 jours au plus en arrière). Il est servi s'il n'a aucune ligne d'envoi depuis cette échéance (mail
// parti, ou passage « rien de neuf ») et aucun mail parti depuis moins de 3 jours (changement de jour en cours de semaine).
// Jamais deux fois la même semaine ; un compte créé après son échéance attend la suivante.
const decalage = `((($1::int - p.jour_mail) % 7 + 7) % 7)`;
const comptes = (await c.query(`select u.id, u.email from auth."user" u join app.profils p on p.user_id = u.id
  where p.recevoir_mail and p.onboarding_fini ${essai ? 'and u.email = $1' : `
    and p.cree_le::date <= $2::date - ${decalage}
    and not exists (select 1 from envois e where e.user_id = u.id
      and (e.semaine >= $2::date - ${decalage} or (e.envoye_le is not null and e.semaine > $2::date - 3)))`}`,
  essai ? [essai] : [jourIso, semaine])).rows;

let envoyes = 0;
const echecs: string[] = [];
for (const { id, email } of comptes) {
  // 30/11/2026 (R02) : un compte en échec (Gmail refuse, réseau, donnée inattendue) est noté et les suivants sont servis.
  try {
    const profil = await lireProfil(c as any, id);
    if (!profil) continue;
    const l = (profil.langue as Langue) ?? 'fr';
    const t = traduire(l);
    // 30/11/2026 (R08) : seuls les événements d'un mail réellement parti comptent comme déjà envoyés.
    const deja = new Set((await c.query('select unnest(evenements) e from envois where user_id = $1 and envoye_le is not null', [id])).rows.map(r => r.e));

    const tous = await trier(c as any, profil);
    const vus = new Set<string>();
    const prendre = (liste: Trie[], n: number) => { const r = liste.filter(e => !vus.has(e.id)).slice(0, n); r.forEach(e => vus.add(e.id)); return r; };
    const fin7 = dans7.toISOString().slice(0, 10);
    const estEcheance = (e: Trie) => !!e.date_limite && (e.type === 'appel' || e.type === 'financement');
    // Ordre : ce que tu as choisi cette semaine, les personnes suivies, les nouveautés proches, les ponts, les échéances.
    const semaineEvt = prendre(tous.filter(e => (e.avis === 'jyvais' || e.avis === 'interesse') && e.prochaine >= semaine && e.prochaine < fin7), 10);
    const suivies = prendre(tous.filter(e => !deja.has(e.id) && e.raisons.some(r => r.genre === 'personne')), 10);
    const principaux = prendre(tous.filter(e => e.zone === 'proche' && !deja.has(e.id) && !estEcheance(e) && !e.avis && e.prochaine > semaine).sort((a, b) => b.score - a.score), MAX_NOUVEAUX)
      .sort((a, b) => a.prochaine.localeCompare(b.prochaine));
    const ailleurs = prendre(tous.filter(e => e.zone === 'ailleurs' && !deja.has(e.id)), profil.curiosite === 2 ? 3 : profil.curiosite === 1 ? 2 : 0);
    const echeances = prendre(tous.filter(e => estEcheance(e) && e.zone !== 'loin' && !deja.has(e.id)).sort((a, b) => (a.date_limite ?? '').localeCompare(b.date_limite ?? '')), 4);
    if (!suivies.length && !principaux.length && !echeances.length && !ailleurs.length) {
      // Rien de neuf : pas de mail, mais le passage est noté (sans envoye_le) pour que le rattrapage ne l'écrive pas plus tard.
      if (!essai && !sansEnvoi) await c.query(`insert into envois (user_id, semaine, evenements) values ($1,$2,'{}') on conflict (user_id, semaine) do nothing`, [id, semaine]);
      continue;
    }

    const ligne = (e: Trie) => {
      // A32 : même lieu que sur le site (accents rétablis, ville sans doublon) ; A44 : durée dans la langue du mail ; A04 : prix coupé à la fin d'un mot.
      const lieu = e.en_ligne ? t('agenda.en_ligne') : lieuLisible(e.lieu, e.ville);
      // Même durée que sur le site (dureeTrajet : celle qui classe, « en avion » au-delà des mers).
      const trajet = e.minutes == null ? '' : e.avion ? dureeTrajet(e.minutes, e.minutesMax, t, true) : e.minutesMax
        ? t('agenda.trajet_estime', { duree: dureeTrajet(e.minutes, e.minutesMax, t) })
        : t('mail.lundi.trajet', { duree: dureeLisible(e.minutes, t) });
      const prix = e.gratuit === true ? t('acces.gratuit') : e.prix ? prixCourt(e.prix) : e.gratuit === false ? t('acces.payant') : t('acces.prix_inconnu');
      const visio = e.en_ligne ? t('acces.en_ligne') : e.visio === true ? t('acces.visio') : e.visio === false ? t('acces.sur_place') : '';
      const acces = [prix, visio, e.jauge && e.jauge !== e.prix ? t('acces.jauge', { jauge: e.jauge }) : ''].filter(Boolean).join(' · ').replace(/ · /g, ', ');
      const pont = e.raisons.find(r => r.genre === 'pont');
      const raison = pont ? `${t('agenda.pont', { discipline: nomDiscipline(t, pont.discipline!) })} ${t('agenda.pont_detail', { equivalent: pont.libelle, source: pont.source ?? '' })}`
        : [e.raisons.some(r => r.genre === 'personne') ? `${t('agenda.personne')} ${e.raisons.filter(r => r.genre === 'personne').map(r => r.libelle).join(', ')}` : '',
           e.raisons.some(r => r.genre === 'mot') ? `${t('agenda.pour_toi')} ${e.raisons.filter(r => r.genre === 'mot').map(r => r.terme ? `${r.libelle} (${t('agenda.trouve.' + r.ou, { terme: r.terme })})` : r.libelle).join(' ; ')}` : ''].filter(Boolean).join(' ; ');
      const echeance = !!e.date_limite && (e.type === 'appel' || e.type === 'financement');
      const quand = echeance ? t('agenda.appel_limite_titre', { date: dateLongue(l, e.date_limite!) }) : `${dateLongue(l, e.prochaine)}${e.heure_debut ? ', ' + e.heure_debut : ''}`;
      const infos = echeance ? [quand, estRevue(e) ? t('type.appel_revue') : t('type.' + e.type)].join(', ') : [quand, lieu, trajet].filter(Boolean).join(', ');
      return {
        html: `<p style="${P}"><span style="color:#5b6560">${echapper(infos)}</span></p>
  <h3 style="margin:0 0 4px;font-size:16px;line-height:1.4;font-weight:600">${lienHttp(e.lien) ? `<a href="${echapper(lienHttp(e.lien))}" style="color:#2a4c9b">${echapper(e.titre)}</a>` : echapper(e.titre)}</h3>
  ${e.intervenants ? `<p style="${P}">${echapper(e.intervenants)}</p>` : ''}
  <p style="${P}">${echapper(acces)}</p>
  <p style="margin:0 0 20px;font-size:14px;color:#5b6560">${echapper(raison)}</p>`,
        texte: [infos, e.titre, acces, e.intervenants, raison, lienHttp(e.lien)]
          .filter(Boolean).join(String.fromCharCode(10)) + String.fromCharCode(10),
      };
    };
    const bloc = (titre: string, liste: Trie[]) => liste.length ? {
      html: `<h2 style="margin:28px 0 10px;font-size:14px;letter-spacing:.08em;text-transform:uppercase;color:#5b6560;font-weight:600">${echapper(titre)}</h2>` + liste.map(e => ligne(e).html).join(''),
      texte: `\n${titre.toUpperCase()}\n\n` + liste.map(e => ligne(e).texte).join('\n'),
    } : { html: '', texte: '' };

    const blocs = [bloc(t('mail.lundi.semaine'), semaineEvt), bloc(t('agenda.suivies'), suivies), bloc(t('mail.lundi.nouveau'), principaux), bloc(t('agenda.ailleurs'), ailleurs), bloc(t('agenda.a_preparer'), echeances)];
    // A30 : le fond blanc est voulu ; on le dit aux clients mail, qui sinon inversent les couleurs à moitié en mode sombre.
    const html = `<!doctype html><html lang="${l}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><style>:root{color-scheme:light;supported-color-schemes:light}</style><title>${echapper(NOM)}</title></head><body style="margin:0;padding:16px;background:#ffffff">
  <div style="max-width:600px;font-family:system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;font-size:16px;line-height:1.5;color:#17201c">
  <p style="margin:0 0 16px;font-size:20px;font-weight:700;letter-spacing:-.01em">${echapper(NOM)}</p>
  <p>${echapper(t('mail.lundi.bonjour'))}</p>
  <p><a href="${SITE}/agenda" style="color:#2a4c9b">${echapper(t('mail.lundi.voir'))}</a></p>
  ${blocs.map(b => b.html).join('')}
  <div style="border-top:3px solid #17201c;margin-top:32px;padding-top:12px;font-size:14px;color:#5b6560">
  <p style="${P}">${echapper(t('mail.lundi.pied'))} <a href="${SITE}/soutenir" style="color:#2a4c9b">${echapper(t('mail.lundi.don'))}</a></p>
  <p style="${P}">${echapper(t('mail.lundi.partage'))}${echapper(t('ponct.deux_points'))}<a href="mailto:?subject=${encodeURIComponent(t('partage.objet'))}&amp;body=${encodeURIComponent(t('partage.texte', { url: SITE }))}" style="color:#2a4c9b">${echapper(t('partage.par_mail'))}</a></p>
  <p style="${P}"><a href="${SITE}/reglages" style="color:#2a4c9b">${echapper(t('mail.lundi.reglages'))}</a></p>
  </div></div></body></html>`;
    // A31 et A45 : adresse du site sans protocole dans la phrase de partage, deux-points selon la langue.
    const dp = t('ponct.deux_points'), L = String.fromCharCode(10);
    const texte = `${t('mail.lundi.bonjour')}${L}${t('mail.lundi.voir')}${dp}${SITE}/agenda${L}${blocs.map(b => b.texte).join('')}${L}---${L}${t('mail.lundi.pied')}${L}${t('mail.lundi.don')}${dp}${SITE}/soutenir${L}${t('mail.lundi.partage')}${dp}${SITE.replace(/^https?:\/\//, '')}${L}${t('mail.lundi.reglages')}${dp}${SITE}/reglages${L}`;
    const objet = t('mail.lundi.objet', { nom: NOM });

    if (sansEnvoi) { console.log(`--- ${email} (${l})\n${objet}\n${texte}`); continue; }
    const ids = [...suivies, ...principaux, ...echeances, ...ailleurs].map(e => e.id);
    // U6 (30/11/2026) : la semaine est réservée AVANT l'envoi, pour qu'une base injoignable après un envoi réussi ne fasse
    // jamais partir un second mail. Si l'envoi échoue, la réservation est rendue (R08 : rien n'est noté envoyé à tort).
    const avant = (await c.query('select evenements, envoye_le from envois where user_id = $1 and semaine = $2', [id, semaine])).rows[0] ?? null;
    await c.query(`insert into envois (user_id, semaine, evenements, envoye_le) values ($1,$2,$3,now())
      on conflict (user_id, semaine) do update set evenements = $3, envoye_le = now()`, [id, semaine, ids]);
    try { await envoyer({ a: email, objet, texte, html }); }
    catch (e) {
      if (avant) await c.query('update envois set evenements = $3, envoye_le = $4 where user_id = $1 and semaine = $2', [id, semaine, avant.evenements, avant.envoye_le]);
      else await c.query('delete from envois where user_id = $1 and semaine = $2', [id, semaine]);
      throw e;
    }
    envoyes++;
  } catch (e) {
    // Adresse masquée dans le journal (public sur un dépôt ouvert) : l'identifiant suffit pour retrouver le compte.
    echecs.push(id);
     console.error(`échec pour le compte ${id} : ${(e as Error).message}`);
  }
}
console.log(`${envoyes} mail(s) envoyé(s) sur ${comptes.length} compte(s)${echecs.length ? `, ${echecs.length} en échec (repris au prochain passage)` : ''}.`);
await c.end();
// La tâche apparaît en rouge s'il y a eu des échecs ; le passage suivant (même jour ou lendemain) les reprend.
if (echecs.length) process.exit(1);
