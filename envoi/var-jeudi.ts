// Mail du jeudi du Var (09/12/2026 ; choix dans ETAT-DE-L-ART.md, « Mail du jeudi du Var »). Aux abonnés CONFIRMÉS de
// l'espace var (app.abonnes, migration 052), sans compte. Rendu : src/lib/var-mail-semaine.ts (le même que /var/mail),
// sorties lues dans l'instantané du Var (instantane/agenda-var.bin.gz, téléchargé avant par la tâche). Transport : celui
// des chercheurs (src/lib/mail.ts) : Mailjet depuis var@auxaguets.org (ESPACE=var), API Gmail en secours sans les clés
// Mailjet ; nom affiché « Aux aguets Var ».
// envoi/semaine.ts (chercheurs) n'est pas touché : il refuse toujours tout envoi réel hors chercheurs.
//
// Usage :
//   npx tsx --env-file=.env.local envoi/var-jeudi.ts                    passage réel (tâche mail-var-jeudi.yml)
//   ... envoi/var-jeudi.ts --simulation [dossier]                       lit les abonnés, écrit chaque mail dans un fichier,
//                                                                       n'écrit rien dans la base (dossier .mails-var par défaut)
//   ... envoi/var-jeudi.ts --fichier                                    passage complet (réservations comprises) mais mails
//                                                                       écrits en fichiers : essais sur une base jetable
//   ... envoi/var-jeudi.ts --essai nathan.srvl@gmail.com [--fichier]    UN mail de test, profil d'exemple, AUCUNE lecture de
//                                                                       la base ; seulement aux adresses de ESSAI_PERMIS
// Garde-fous : passage seulement le jeudi ou le vendredi (heure de Paris) ; une semaine réservée avant l'envoi (jamais deux
// mails la même semaine, même si Vercel Cron et GitHub lancent tous les deux) ; VAR_MAX_ENVOIS mails au plus par passage
// (300 par défaut, sous le plafond d'environ 500 par jour d'un compte Gmail) ; sans la migration 052, rien ne part.
import pg from 'pg';
import { envoyer } from '../src/lib/mail';
import { mailJeudi } from '../src/lib/var-mail-semaine';
import { nettoyer, type ProfilVar } from '../src/lib/var-profil';
import { lienGerer, NOM_EXPEDITEUR } from '../src/lib/var-abonnes';
import { departDuTexte } from '../src/lib/var-profil';
import { sortiesVar } from '../src/lib/var-sorties';
import { AGE_MAX_H } from '../src/lib/instantane';

const args = process.argv.slice(2);
const arg = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const essai = arg('--essai');
const simulation = args.includes('--simulation');
const fichier = args.includes('--fichier');
const SITE = 'https://var.auxaguets.org';
const MAX = Math.max(1, Number(process.env.VAR_MAX_ENVOIS) || 300);
// Le mail de test ne part qu'à Nathan (consigne du 09/12/2026) : toute autre adresse est refusée.
const ESSAI_PERMIS = ['nathan.srvl@gmail.com'];
const EN_TETE_TEST = "[Test] Mail du jeudi d'Aux aguets Var, envoyé par un agent pour que tu voies le rendu dans Gmail ; tu peux l'ignorer";

if (simulation || fichier) {
  process.env.MAIL_MODE = 'fichier';
  if (simulation) process.env.MAIL_DOSSIER = (args[args.indexOf('--simulation') + 1] && !args[args.indexOf('--simulation') + 1].startsWith('--')) ? args[args.indexOf('--simulation') + 1] : '.mails-var';
}
process.env.ESPACE = 'var';

/** Profil d'exemple du mail de test : Hyères, mer, randonnée, musique. */
export function profilExemple(): ProfilVar {
  const d = departDuTexte('Hyères');
  return nettoyer({ depart: d ?? undefined, interets: ['mer', 'nature.randonnee', 'musique'], fait: true });
}

const entetes = (gerer: string | null) => gerer ? { 'List-Unsubscribe': `<${gerer}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : undefined;

// ---------- Mail de test : aucune base ----------
if (essai) {
  if (!ESSAI_PERMIS.includes(essai.toLowerCase())) { console.error(`--essai : adresse refusée (seulement ${ESSAI_PERMIS.join(', ')}).`); process.exit(1); }
  const m = mailJeudi(profilExemple(), { enTete: EN_TETE_TEST, gerer: `${SITE}/reglages#mail` });
  if (!m) { console.error("aucune sortie ce week-end dans l'instantané du Var (instantane/agenda-var.bin.gz absent ?)."); process.exit(1); }
  await envoyer({ a: essai, objet: m.objet, texte: m.texte, html: m.html, nom: NOM_EXPEDITEUR });
  console.log(`mail de test ${process.env.MAIL_MODE === 'fichier' ? 'écrit en fichier' : 'envoyé'} : « ${m.objet} » (${Buffer.byteLength(m.html)} octets de HTML).`);
  process.exit(0);
}

// ---------- Jour et semaine ----------
const maintenant = new Date();
const jourParis = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(maintenant);
const js = new Date(jourParis + 'T12:00:00Z').getUTCDay();   // 4 = jeudi
const FORCER_JOUR = process.env.VAR_JOUR_FORCE === '1';     // essais seulement (base jetable)
if (js !== 4 && js !== 5 && !FORCER_JOUR) { console.log(`${jourParis} n'est ni un jeudi ni un vendredi : rien à envoyer.`); process.exit(0); }
// La semaine est désignée par son jeudi (le vendredi rattrape le jeudi sauté).
const jeudi = new Date(new Date(jourParis + 'T12:00:00Z').getTime() - ((js - 4 + 7) % 7) * 864e5).toISOString().slice(0, 10);

// Instantané du Var absent ou périmé : on n'envoie rien (sinon chaque abonné serait noté « sans sortie » pour la semaine).
// LOG17 (revue du 14/12/2026) : l'âge se lit dans l'en-tête du fichier (sortiesVar le rend même périmé, LOG16), avec le
// même seuil que le site (AGE_MAX_H) ; le message dit « absent » ou « vieux de 40 h » selon le vrai cas.
const inst = sortiesVar(14);
const ageH = inst.genereLe ? (Date.now() - new Date(inst.genereLe).getTime()) / 36e5 : Infinity;
if (!inst.genereLe || ageH > AGE_MAX_H || !inst.liste.length) {
  const pourquoi = !inst.genereLe ? 'absent ou illisible' : ageH > AGE_MAX_H ? `vieux de ${Math.round(ageH)} h (seuil ${AGE_MAX_H} h)` : 'sans aucune sortie à venir';
  console.error(`instantané du Var ${pourquoi} : aucun envoi, la tâche passe au rouge.`); process.exit(1);
}

const c = new pg.Client({ connectionString: `postgresql://role_envoi:${encodeURIComponent(process.env.ROLE_ENVOI_MDP!)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect();
await c.query("select set_config('app.espace', 'var', false)");
const table = (await c.query("select to_regclass('app.abonnes') t")).rows[0]?.t;
if (!table) { console.log('migration 052 non appliquée : aucun abonné, rien à envoyer.'); await c.end(); process.exit(0); }

// Abonnés confirmés sans ligne d'envoi pour cette semaine (règle par ligne : espace var et confirmés seulement).
const abonnes = (await c.query(`select a.id, a.email, a.profil from app.abonnes a
  where not exists (select 1 from app.envois_abonnes e where e.abonne_id = a.id and e.semaine = $1)
  order by a.confirme_le nulls last, a.id`, [jeudi])).rows as { id: string; email: string; profil: unknown }[];
if (abonnes.length > MAX) console.warn(`plafond : ${abonnes.length} abonnés à servir, ${MAX} au plus par passage ; le reste au passage suivant.`);

let envoyes = 0, vides = 0;
const echecs: string[] = [];
for (const a of abonnes.slice(0, MAX)) {
  try {
    const profil = nettoyer({ ...(a.profil as object), fait: true });
    const gerer = lienGerer(SITE, a.id);
    if (!gerer) throw new Error('DESABO_SECRET absent : pas de lien de désinscription, pas d’envoi');
    const m = mailJeudi(profil, { gerer });
    if (!m) {
      // Aucune sortie : pas de mail, passage noté pour ne pas réessayer cette semaine.
      if (!simulation) await c.query('insert into app.envois_abonnes (abonne_id, semaine) values ($1, $2) on conflict do nothing', [a.id, jeudi]);
      vides++; continue;
    }
    if (simulation) { await envoyer({ a: a.email, objet: m.objet, texte: m.texte, html: m.html, nom: NOM_EXPEDITEUR, entetes: entetes(gerer) }); envoyes++; continue; }
    // Réservation AVANT l'envoi : un second passage (Vercel puis GitHub) trouve la ligne et passe son tour.
    const r = await c.query('insert into app.envois_abonnes (abonne_id, semaine, envoye_le) values ($1, $2, now()) on conflict do nothing returning 1', [a.id, jeudi]);
    if (!r.rowCount) continue;
    try { await envoyer({ a: a.email, objet: m.objet, texte: m.texte, html: m.html, nom: NOM_EXPEDITEUR, entetes: entetes(gerer) }); }
    catch (e) { await c.query('delete from app.envois_abonnes where abonne_id = $1 and semaine = $2', [a.id, jeudi]); throw e; }
    envoyes++;
  } catch (e) {
    echecs.push(a.id);
    console.error(`échec pour l'abonné ${a.id} : ${(e as Error).message}`);   // jamais l'adresse (journal public)
  }
}
console.log(`semaine du ${jeudi} : ${envoyes} mail(s) ${simulation ? 'écrit(s) en fichiers' : fichier ? 'écrit(s) en fichiers (réservations faites)' : 'envoyé(s)'}, ${vides} sans sortie, sur ${abonnes.length} abonné(s) à servir${echecs.length ? `, ${echecs.length} en échec (repris au passage suivant)` : ''}.`);
await c.end();
if (echecs.length) process.exit(1);
