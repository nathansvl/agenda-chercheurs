// Mail de la semaine (V6, gabarit M2 « trois rubriques » depuis le 01/12/2026), le jour choisi par chaque personne (lundi par défaut) : seulement s'il y a du nouveau. Tourne dans une tâche planifiée, avec le rôle role_envoi.
// Usage : npx tsx --env-file=.env.local envoi/semaine.ts [--essai adresse@exemple] [--sans-envoi]
//   --essai : n'écrit qu'à cette adresse (doit être celle d'un compte existant) ; --sans-envoi : affiche sans envoyer.
import pg from 'pg';
import { lireProfil } from '../src/lib/profil';
import { trier, horsDAtteinte, chargerDonnees, enregistres, type Trie } from '../src/lib/tri';
import { type Langue } from '../src/i18n';
import { envoyer } from '../src/lib/mail';
import { rendreMailSemaine } from './gabarit-semaine';
import { lienDesabo } from '../src/lib/desabo';
import { espaceCourant } from '../src/lib/espace';

const arg = (n: string) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const essai = arg('--essai');
const sansEnvoi = process.argv.includes('--sans-envoi');
const SITE = process.env.SITE_URL ?? process.env.BETTER_AUTH_URL ?? 'https://auxaguets.org';
const MAX_NOUVEAUX = 6;

const c = new pg.Client({ connectionString: `postgresql://role_envoi:${encodeURIComponent(process.env.ROLE_ENVOI_MDP!)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect();
// 049 (espaces) : le mail ne lit que les comptes et les événements de l'espace de la tâche (ESPACE, « chercheurs » sans elle).
// Le gabarit et l'expéditeur d'un autre espace ne sont pas encore écrits (V3) : hors des chercheurs, essai seulement.
await c.query("select set_config('app.espace', $1, false)", [espaceCourant()]);
if (espaceCourant() !== 'chercheurs' && !process.argv.includes('--essai')) { console.error(`espace ${espaceCourant()} : envoi réel pas encore prévu, essai seulement (--essai).`); process.exit(1); }

// Chaque matin, la tâche n'écrit qu'aux personnes qui ont choisi ce jour-là (1 = lundi ... 7 = dimanche).
const aujourdhui = new Date();
const jourIso = ((aujourdhui.getUTCDay() + 6) % 7) + 1;
const semaine = aujourdhui.toISOString().slice(0, 10);
const dans7 = new Date(aujourdhui); dans7.setUTCDate(dans7.getUTCDate() + 7);
const lundi = aujourdhui;
// Heure de Paris à l'instant du passage, en minutes (P9-20 : ce qui a commencé n'est plus proposé).
const minutesParis = (() => { const [h, m] = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(aujourdhui).split(':').map(Number); return h * 60 + m; })();


// 30/11/2026 (R12) : rattrapage si GitHub saute un déclenchement. Chaque compte a une échéance, le dernier jour choisi passé
// (aujourd'hui compris, 6 jours au plus en arrière). Il est servi s'il n'a aucune ligne d'envoi depuis cette échéance (mail
// parti, ou passage « rien de neuf ») et aucun mail parti depuis moins de 3 jours (changement de jour en cours de semaine).
// Jamais deux fois la même semaine ; un compte créé après son échéance attend la suivante.
const decalage = `((($1::int - p.jour_mail) % 7 + 7) % 7)`;
// 07/12/2026 (suivi d'usage) : les comptes d'essai (@exemple.org) recevaient le mail de la semaine ; leur domaine n'a pas
// de serveur de courrier, chaque envoi revenait en rebond dans la boîte d'envoi (une trentaine du 01 au 06/12), ce qui nuit
// à la réputation de l'adresse d'envoi auprès de Gmail. Ils ne reçoivent plus rien, sauf avec --essai.
const comptes = (await c.query(`select u.id, u.email from auth."user" u join app.profils p on p.user_id = u.id
  where p.recevoir_mail and p.onboarding_fini ${essai ? 'and u.email = $1' : `
    and u.email !~* '@(exemple|example)[.](org|com|fr)$'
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
    // 30/11/2026 (R08) : seuls les événements d'un mail réellement parti comptent comme déjà envoyés.
    const deja = new Set((await c.query('select unnest(evenements) e from envois where user_id = $1 and envoye_le is not null', [id])).rows.map(r => r.e));

    const donnees = await chargerDonnees(c as any, profil);
    const tous = await trier(c as any, profil, {}, donnees);
    const vus = new Set<string>();
    const prendre = (liste: Trie[], n: number) => { const r = liste.filter(e => !vus.has(e.id)).slice(0, n); r.forEach(e => vus.add(e.id)); return r; };
    const fin7 = dans7.toISOString().slice(0, 10);
    const estEcheance = (e: Trie) => !!e.date_limite && (e.type === 'appel' || e.type === 'financement');
    // Ordre : ce que tu as choisi cette semaine, les personnes suivies, les nouveautés proches, les ponts, les échéances.
    // P9-20 (passe 9, 03/12/2026) : « Tes rendez-vous » montrait un événement déjà commencé (13 h 30 le jour même, P1) et
    // pas les événements enregistrés au-delà de sept jours (P9, P10). Ce qui a commencé à l'heure du mail n'entre plus nulle
    // part ; les enregistrés à venir dans les 30 jours y entrent tous (10 au plus), qu'ils aient déjà été envoyés ou non.
    const commence = (e: Trie) => !estEcheance(e) && (e.prochaine < semaine || (e.prochaine === semaine && horsDAtteinte(e, semaine, minutesParis)));
    const fin30 = new Date(aujourdhui); fin30.setUTCDate(fin30.getUTCDate() + 30);
    // Les enregistrés viennent de la liste « Enregistrés » du site (enregistres) : un événement enregistré hors de ses sujets n'est pas dans le tri.
    const semaineEvt = prendre(enregistres(donnees, profil, tous).filter(e => !commence(e) && e.prochaine < fin30.toISOString().slice(0, 10)).sort((a, b) => a.prochaine.localeCompare(b.prochaine)), 10);
    void fin7;
    const suivies = prendre(tous.filter(e => !deja.has(e.id) && !commence(e) && e.raisons.some(r => r.genre === 'personne')), 10);
    // 02/12/2026 (jugement de pertinence) : les sujets voisins seulement s'il reste de la place après les pertinents, et
    // jamais seuls : un mail ne part pas pour des voisins uniquement.
    const nouveauxDe = (l: Trie[]) => l.filter(e => e.zone === 'proche' && !deja.has(e.id) && !estEcheance(e) && !e.avis && e.prochaine > semaine).sort((a, b) => b.score - a.score);
    const pertinents = prendre(nouveauxDe(tous.filter(e => !e.voisin)), MAX_NOUVEAUX);
    const voisinsMail = pertinents.length ? prendre(nouveauxDe(tous.filter(e => e.voisin)), MAX_NOUVEAUX - pertinents.length) : [];
    const parDate = (a: Trie, b: Trie) => a.prochaine.localeCompare(b.prochaine);
    const principaux = [...pertinents.sort(parDate), ...voisinsMail.sort(parDate)];
    const ailleurs = prendre(tous.filter(e => e.zone === 'ailleurs' && !deja.has(e.id)), profil.curiosite === 2 ? 3 : profil.curiosite === 1 ? 2 : 0);
    const echeances = prendre(tous.filter(e => estEcheance(e) && e.zone !== 'loin' && !deja.has(e.id)).sort((a, b) => Number(!!a.voisin) - Number(!!b.voisin) || (a.date_limite ?? '').localeCompare(b.date_limite ?? '')), 4);
    if (!suivies.length && !pertinents.length && !echeances.some(e => !e.voisin) && !ailleurs.length) {
      // Rien de neuf : pas de mail, mais le passage est noté (sans envoye_le) pour que le rattrapage ne l'écrive pas plus tard.
      if (!essai && !sansEnvoi) await c.query(`insert into envois (user_id, semaine, evenements) values ($1,$2,'{}') on conflict (user_id, espace, semaine) do nothing`, [id, semaine]);
      continue;
    }

    // Variante M2 « trois rubriques » (choix de Nathan du 01/12/2026) : rendu par envoi/gabarit-semaine.ts.
    // Tes rendez-vous = ce que tu as gardé pour les sept jours et les personnes suivies ; Nouveaux pour toi = tri proche
    // et disciplines voisines ; À préparer = appels et financements par date limite.
    // 07/12/2026 : lot de l'envoi groupé (jour) pour les clics et le taux d'ouverture global ; ligne « complète ton profil ».
    const incomplet = !profil.labos?.length || !profil.postes?.length || !profil.depart_libelle;
    const fermeOuRempli = (await c.query('select encart_profil from profils where user_id = $1', [id]).catch(() => ({ rows: [] as any[] }))).rows[0]?.encart_profil;
    const mail = rendreMailSemaine({ langue: l, semaine, site: SITE, rendezVous: [...semaineEvt, ...suivies], nouveaux: [...principaux, ...ailleurs], aPreparer: echeances,
      lot: semaine, completer: incomplet && !fermeOuRempli });
    if (!mail) continue;
    const { objet, texte, html } = mail;

    if (sansEnvoi) { console.log(`--- ${email} (${l})\n${objet}\n${texte}`); continue; }
    const ids = [...suivies, ...principaux, ...echeances, ...ailleurs].map(e => e.id);
    // U6 (30/11/2026) : la semaine est réservée AVANT l'envoi, pour qu'une base injoignable après un envoi réussi ne fasse
    // jamais partir un second mail. Si l'envoi échoue, la réservation est rendue (R08 : rien n'est noté envoyé à tort).
    const avant = (await c.query('select evenements, envoye_le from envois where user_id = $1 and semaine = $2', [id, semaine])).rows[0] ?? null;
    await c.query(`insert into envois (user_id, semaine, evenements, envoye_le) values ($1,$2,$3,now())
      on conflict (user_id, espace, semaine) do update set evenements = $3, envoye_le = now()`, [id, semaine, ids]);
    const desabo = lienDesabo(SITE, id);
    const entetes = desabo ? { 'List-Unsubscribe': `<${desabo}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : undefined;
    try { await envoyer({ a: email, objet, texte, html, entetes }); }
    catch (e) {
      // Suivi : l'échec est noté pour le rapport du matin (sans l'adresse), sauf compte opposé (garde dans la base).
      await c.query(`insert into usage (user_id, type, cible, valeur) values ($1, 'mail_echec', 'semaine', $2::jsonb)`, [id, JSON.stringify({ semaine, message: String((e as Error).message).slice(0, 160) })]).catch(() => {});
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
