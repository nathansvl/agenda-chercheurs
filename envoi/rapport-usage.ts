// Rapport d'usage du matin, à Nathan seul (07/12/2026). Déclenché vers 7 h (Paris) par Vercel Cron puis la tâche GitHub
// rapport-usage.yml (même chaîne que le mail de la semaine : jeton Gmail limité à l'envoi). Rôle role_suivi (lecture seule).
// Règles de Nathan (07/12) : AUCUN mail les jours sans nouveauté d'activité des vrais inscrits (tests et Nathan exclus) ;
// un seul par jour ; il ne montre que ce qui a changé depuis le rapport précédent (app.rapports garde l'instant du dernier
// envoi : rien n'est perdu ni compté deux fois). Une erreur grave ou répétée suffit à le faire partir.
// Purge aussi le journal au-delà de 13 mois.
// Usage : npx tsx --env-file=.env.local envoi/rapport-usage.ts [--sans-envoi] [--essai] [--depuis 2026-12-01T00:00:00Z] [--factice]
//   --sans-noter : envoi réel sans marquer le jour (premier rapport à la main).
//   --essai : envoie quand même, à Nathan, avec en tête « Mail de test : rapport quotidien d'Aux aguets », sans rien noter.
import pg from 'pg';
import fs from 'node:fs';
import { calculerRapport, rendreTexte, rendreHtml, jourParis, ADMIN, type Rapport } from '../src/lib/rapport-usage';
import { envoyer } from '../src/lib/mail';
// 28/12/2026 : le rapport porte sur l'espace de la tâche (variable ESPACE, « chercheurs » sans elle), jamais sur tous.
import { espaceCourant } from '../src/lib/espace';

const arg = (n: string) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const sansEnvoi = process.argv.includes('--sans-envoi');
const essai = process.argv.includes('--essai');
// --sans-noter : rapport réel envoyé à la main (premier rapport), sans marquer le jour : le passage du matin part quand même.
const sansNoter = process.argv.includes('--sans-noter');
const SITE = (process.env.SITE_URL ?? 'https://auxaguets.org').replace(/\/$/, '');

const hote = process.env.DATABASE_PGHOST_UNPOOLED ?? process.env.DATABASE_PGHOST;
const c = new pg.Client({ connectionString: `postgresql://role_suivi:${encodeURIComponent(process.env.ROLE_SUIVI_MDP!)}@${hote}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect();
const q = async (sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows;

const maintenant = new Date();
const jour = jourParis(maintenant);
const dernier = (await q('select max(envoye_le) le from app.rapports'))[0]?.le as Date | null;
if (!essai && !sansNoter && (await q('select 1 from app.rapports where jour = $1', [jour])).length) {
  console.log(`Rapport du ${jour} déjà envoyé.`); await c.end(); process.exit(0);
}
const depuis = arg('--depuis') ? new Date(arg('--depuis')!) : dernier ? new Date(dernier) : new Date(maintenant.getTime() - 24 * 3600_000);
let inventaire;
try { inventaire = JSON.parse(fs.readFileSync(new URL('../src/data/suivi-inventaire.json', import.meta.url), 'utf8')); } catch { inventaire = undefined; }

let r: Rapport;
if (process.argv.includes('--factice')) {
  const { rapportFactice } = await import('./rapport-factice');
  r = await rapportFactice();
} else r = await calculerRapport(q, { espace: espaceCourant(), depuis, jusqua: maintenant, inventaire });

// 28/12/2026 (étanchéité stricte) : la purge des 13 mois ne touche que l'espace du rapport.
const purge = essai || sansEnvoi ? 0 : (await c.query(`delete from app.usage where espace = $1 and le < now() - interval '13 months'`, [espaceCourant()])).rowCount ?? 0;
const reels = r.inscrits.filter(i => i.genre === 'reel');
const objet = `[Aux aguets] Usage du ${new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long' }).format(maintenant)} : `
  + `${r.totaux.nouveaux_reels} ${r.totaux.nouveaux_reels > 1 ? 'nouveaux inscrits' : 'nouvel inscrit'}, ${r.totaux.actifs_reels} actif${r.totaux.actifs_reels > 1 ? 's' : ''}`
  + (r.a_regarder.length ? `, ${r.a_regarder.length} point${r.a_regarder.length > 1 ? 's' : ''} à regarder` : '');
const enTete = essai ? "Mail de test : rapport quotidien d'Aux aguets. Envoyé à la main par l'agent pour vérifier le rendu et l'envoi ; aucune action à faire, il peut être ignoré." : undefined;
const texte = (enTete ? enTete + String.fromCharCode(10, 10) : '') + rendreTexte(r, { nouveautes: true }) + String.fromCharCode(10) + `Tout le détail : ${SITE}/admin/usage`;
const html = rendreHtml(r, { nouveautes: true, enTete, lienAdmin: `${SITE}/admin/usage` });

if (!essai && !r.activite_reelle && !r.grave) {
  console.log(`Rien de neuf chez les ${reels.length} inscrits réels depuis ${depuis.toISOString()} : pas de mail.${purge ? ` ${purge} lignes de plus de 13 mois purgées.` : ''}`);
  await c.end(); process.exit(0);
}
if (sansEnvoi) { console.log(objet + String.fromCharCode(10) + texte); await c.end(); process.exit(0); }
await envoyer({ a: ADMIN, objet: essai ? '[Test] ' + objet : objet, texte, html });
if (!essai && !sansNoter) await c.query(`insert into app.rapports (jour, envoye_le, resume) values ($1, $2, $3) on conflict (jour) do nothing`, [jour, maintenant, objet.slice(0, 300)]);
console.log(`Rapport envoyé à ${essai ? 'Nathan (essai)' : 'Nathan'} : ${objet}${purge ? ` ; ${purge} lignes purgées` : ''}.`);
await c.end();
