// Mail du jeudi du Var (09/12/2026, migration 052) : inscription, double confirmation, désinscription, effacement,
// cloisonnement avec les chercheurs, garde contre le double envoi, simulation en fichiers, liens signés et en-têtes.
// À lancer UNIQUEMENT sur une base jetable (branche Neon) où la migration 052 est appliquée : le test écrit des abonnés
// d'essai (@exemple.org) et lance envoi/var-jeudi.ts en mode fichier (aucun mail ne part).
// Usage : ESSAI_BASE_JETABLE=1 npx tsx --env-file=.env.branche tests/var-abonnes.test.ts   (code 1 au moindre écart)
import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { signer, signatureValide, lienGerer, lienConfirmer, adressePropre, lireCookie, valeurCookie } from '../src/lib/var-abonnes';
import { signature as signatureChercheurs } from '../src/lib/desabo';
import { brut } from '../src/lib/mail';
import { mailJeudi } from '../src/lib/var-mail-semaine';
import { nettoyer } from '../src/lib/var-profil';

if (process.env.ESSAI_BASE_JETABLE !== '1') { console.error('ESSAI_BASE_JETABLE=1 requis : ce test écrit dans la base (branche jetable seulement).'); process.exit(1); }
let echecs = 0;
const ok = (cond: unknown, msg: string) => { console.log((cond ? 'ok    ' : 'ÉCHEC ') + msg); if (!cond) echecs++; };

// ---------- Liens signés (sans base) ----------
const ID = '0b9a3c2e-1f4d-4a6b-9c8d-7e6f5a4b3c2d';
ok(signer(ID, 'gerer') && signer(ID, 'gerer') !== signer(ID, 'confirmer'), 'signatures distinctes pour confirmer et gérer');
ok(!signatureValide(ID, 'gerer', signer(ID, 'confirmer')!), 'un lien de confirmation ne sert pas à gérer');
ok(!signatureValide(ID, 'gerer', signatureChercheurs(ID)!), 'une signature de désinscription des chercheurs ne sert pas au Var');
ok(!signatureValide(ID, 'gerer', signer(ID, 'gerer', 'chercheurs')!), 'une signature d’un autre espace est refusée');
ok(lienGerer('https://var.auxaguets.org', ID)!.startsWith('https://var.auxaguets.org/abonnement/gerer?a=' + ID + '&j='), 'lien de gestion');
ok(lienConfirmer('https://var.auxaguets.org', 'pas-un-uuid') === null, 'identifiant mal formé : pas de lien');
ok(lireCookie(valeurCookie(ID)!) === ID && lireCookie(ID + '.faux') === null, 'cookie signé du navigateur abonné');
ok(adressePropre(' Marie.Dupont@Gmail.com ') === 'marie.dupont@gmail.com' && adressePropre('marie@') === null && adressePropre('a b@c.fr') === null, 'adresses nettoyées et refusées');

// ---------- Rendu et en-têtes ----------
const profil = nettoyer({ interets: ['mer', 'nature.randonnee', 'musique'], fait: true });
const gerer = lienGerer('https://var.auxaguets.org', ID)!;
const m = mailJeudi(profil, { gerer });
ok(m && Buffer.byteLength(m.html) < 102_000, `mail sous 102 Ko (${m ? Buffer.byteLength(m.html) : 0} octets)`);
ok(m && m.html.includes(gerer.replace(/&/g, '&amp;')) && !m.html.includes('/desinscription'), 'pied : lien de gestion signé, plus de /desinscription');
ok(m && m.texte.includes(gerer) && !m.objet.startsWith('[Test]'), 'texte brut avec le lien ; objet sans [Test] hors essai');
const b = brut({ a: 'x@exemple.org', objet: 'o', texte: 't', html: '<p>h</p>', nom: 'Aux aguets Var', entetes: { 'List-Unsubscribe': `<${gerer}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
ok(b.includes('From: =?UTF-8?B?' + Buffer.from('Aux aguets Var').toString('base64')) && b.includes('List-Unsubscribe-Post: List-Unsubscribe=One-Click') && b.includes(`List-Unsubscribe: <${gerer}>`), 'en-têtes : nom « Aux aguets Var », désinscription en un clic');
{
  // Le coup de cœur n'est pas répété dans la liste de son jour (classer rend des copies : comparaison par identifiant).
  const titres = [...m!.html.matchAll(/text-decoration:none;">([^<]+)<\/a>/g)].map(x => x[1]);
  ok(titres.length > 2 && titres.filter(x => x === titres[0]).length === 1, `coup de cœur présent une seule fois (« ${titres[0]} »)`);
}

// ---------- Base jetable ----------
const hote = process.env.DATABASE_PGHOST_UNPOOLED || process.env.DATABASE_PGHOST;
const url = (role: string) => `postgresql://${role}:${encodeURIComponent(process.env[role.toUpperCase() + '_MDP']!)}@${hote}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full`;
const app = new pg.Client({ connectionString: url('role_app') });
const envoi = new pg.Client({ connectionString: url('role_envoi') });
const proprio = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED });
await Promise.all([app.connect(), envoi.connect(), proprio.connect()]);
const t = Date.now();
const A = `essai-abo-${t}@exemple.org`, B = `essai-abo-b-${t}@exemple.org`;
const P1 = { depart: null, interets: ['mer'], fait: true }, P2 = { interets: ['musique'], fait: true };
const comme = async <T>(c: pg.Client, espace: string, fn: () => Promise<T>) => {
  await c.query('begin');
  try { await c.query("select set_config('app.espace', $1, true), set_config('app.user_id', '', true)", [espace]); const r = await fn(); await c.query('commit'); return r; }
  catch (e) { await c.query('rollback'); throw e; }
};
const q = (c: pg.Client, espace: string, sql: string, v: unknown[] = []) => comme(c, espace, async () => (await c.query(sql, v)).rows);
const refuse = async (fn: () => Promise<unknown>) => { try { await fn(); return false; } catch { return true; } };
const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'mails-var-'));
const lancer = (...a: string[]) => execFileSync(process.execPath, ['--import', 'tsx', 'envoi/var-jeudi.ts', ...a], {
  env: { ...process.env, VAR_JOUR_FORCE: '1', MAIL_DOSSIER: dossier, GMAIL_REFRESH_TOKEN: '' }, encoding: 'utf8' });
const fichiers = () => fs.readdirSync(dossier).filter(f => f.endsWith('.html'));

try {
  // Inscription
  const [d1] = await q(app, 'var', 'select * from app.abonne_demander($1, $2::jsonb)', [A, JSON.stringify(P1)]);
  ok(d1?.id && d1.statut === 'en_attente' && d1.a_envoyer, 'inscription : ligne en attente, mail de confirmation à envoyer');
  ok(await refuse(() => q(app, 'var', 'select * from app.abonnes')), 'le site ne lit jamais la table directement');
  ok((await q(envoi, 'var', 'select id from app.abonnes where id = $1', [d1.id])).length === 0, 'non confirmé : invisible pour la tâche d’envoi');

  // Double confirmation
  ok((await q(app, 'var', 'select app.abonne_confirmer($1) s', [d1.id]))[0].s === 'confirme', 'confirmation');
  ok((await q(app, 'var', 'select app.abonne_confirmer($1) s', [d1.id]))[0].s === 'confirme', 'confirmation rejouée sans effet');
  ok((await q(envoi, 'var', 'select id from app.abonnes where id = $1', [d1.id])).length === 1, 'confirmé : visible pour la tâche d’envoi du Var');

  // Une nouvelle demande ne remplace pas le profil d'un abonné confirmé ; 3 mails par jour au plus
  const [d2] = await q(app, 'var', 'select * from app.abonne_demander($1, $2::jsonb)', [A.toUpperCase(), JSON.stringify(P2)]);
  const [l2] = await q(app, 'var', 'select * from app.abonne_lire($1)', [d1.id]);
  ok(d2.id === d1.id && d2.statut === 'confirme' && JSON.stringify(l2.profil.interets) === '["mer"]', 'adresse déjà confirmée (même en majuscules) : profil inchangé, rappel du lien');
  await q(app, 'var', 'select * from app.abonne_demander($1, $2::jsonb)', [A, '{}']);
  const [d4] = await q(app, 'var', 'select * from app.abonne_demander($1, $2::jsonb)', [A, '{}']);
  ok(d4.a_envoyer === false, 'quatrième demande du jour : plus de mail');

  // Profil par le lien de gestion
  ok((await q(app, 'var', 'select app.abonne_profil($1, $2::jsonb) ok', [d1.id, JSON.stringify(P2)]))[0].ok, 'profil changé par le lien de gestion');

  // Expiration de la confirmation
  const [e1] = await q(app, 'var', 'select * from app.abonne_demander($1, $2::jsonb)', [B, JSON.stringify(P1)]);
  await proprio.query("update app.abonnes set demande_le = now() - interval '8 days' where id = $1", [e1.id]);
  ok((await q(app, 'var', 'select app.abonne_confirmer($1) s', [e1.id]))[0].s === 'expire', 'lien de confirmation de plus de 7 jours : refusé');

  // Cloisonnement : rien du Var depuis l'espace des chercheurs, rien des chercheurs depuis le Var
  ok(await refuse(() => q(app, 'chercheurs', 'select * from app.abonne_demander($1, $2::jsonb)', [`ch-${t}@exemple.org`, '{}'])), 'chercheurs : inscription refusée');
  ok((await q(app, 'chercheurs', 'select * from app.abonne_lire($1)', [d1.id])).length === 0, 'chercheurs : un abonné du Var est illisible');
  ok((await q(app, 'chercheurs', 'select app.abonne_confirmer($1) s', [e1.id]))[0].s === 'inconnu', 'chercheurs : confirmation impossible');
  ok((await q(app, 'chercheurs', 'select app.abonne_desinscrire($1) ok', [d1.id]))[0].ok === false, 'chercheurs : désinscription impossible');
  ok((await q(envoi, 'chercheurs', 'select count(*)::int n from app.abonnes'))[0].n === 0, 'tâche des chercheurs : aucun abonné du Var visible');
  ok((await q(envoi, 'var', "select count(*)::int n from app.profils where espace = 'chercheurs'"))[0].n === 0, 'tâche du Var : aucun profil des chercheurs visible');
  ok(await refuse(() => proprio.query("insert into app.abonnes (espace, email) values ('chercheurs', $1)", [`ch2-${t}@exemple.org`])), 'contrainte : aucun abonné dans l’espace des chercheurs');
  // envoi/semaine.ts lit auth."user" joint à app.profils : un abonné du Var n'a ni compte ni profil
  ok((await proprio.query('select count(*)::int n from auth."user" where email = $1', [A])).rows[0].n === 0, 'un abonné du Var n’a aucun compte');

  // Simulation : fichiers, rien dans la base
  const s1 = lancer('--simulation', dossier);
  ok(fichiers().length >= 1 && (await proprio.query('select count(*)::int n from app.envois_abonnes where abonne_id = $1', [d1.id])).rows[0].n === 0, `simulation : mail écrit en fichier, rien en base (${s1.trim().split('\n').pop()})`);
  const txt = fs.readdirSync(dossier).filter(f => f.endsWith('.txt')).map(f => fs.readFileSync(path.join(dossier, f), 'utf8')).join('\n');
  ok(txt.includes('De : Aux aguets Var') && txt.includes('List-Unsubscribe-Post : List-Unsubscribe=One-Click') && txt.includes('/abonnement/gerer?a=' + d1.id), 'simulation : expéditeur, désinscription en un clic, lien de gestion de l’abonné');
  for (const f of fs.readdirSync(dossier)) fs.rmSync(path.join(dossier, f));

  // Garde contre le double envoi (mode fichier, réservations écrites)
  const r1 = lancer('--fichier');
  const n1 = fichiers().length;
  const r2 = lancer('--fichier');
  const n2 = fichiers().length;
  ok(n1 >= 1 && n2 === n1, `double passage la même semaine : ${n1} mail(s) puis aucun (${r2.trim().split('\n').pop()})`);
  ok((await proprio.query('select count(*)::int n from app.envois_abonnes where abonne_id = $1 and envoye_le is not null', [d1.id])).rows[0].n === 1, 'une seule ligne d’envoi pour la semaine');
  void r1;

  // Désinscription : plus rien, profil effacé ; puis effacement complet
  ok((await q(app, 'var', 'select app.abonne_desinscrire($1) ok', [d1.id]))[0].ok, 'désinscription');
  const [l3] = await q(app, 'var', 'select * from app.abonne_lire($1)', [d1.id]);
  ok(l3.statut === 'desinscrit' && JSON.stringify(l3.profil) === '{}', 'désinscrit : profil effacé');
  ok((await q(envoi, 'var', 'select id from app.abonnes where id = $1', [d1.id])).length === 0, 'désinscrit : invisible pour la tâche d’envoi');
  const [d5] = await q(app, 'var', 'select * from app.abonne_demander($1, $2::jsonb)', [A, JSON.stringify(P1)]);
  ok(d5.statut === 'en_attente' || d5.a_envoyer === false, 'réinscription : nouvelle confirmation exigée (ou plafond du jour)');
  ok((await q(app, 'var', 'select app.abonne_effacer($1) ok', [d1.id]))[0].ok && (await q(app, 'var', 'select * from app.abonne_lire($1)', [d1.id])).length === 0, 'effacement complet');
  ok((await proprio.query('select count(*)::int n from app.envois_abonnes where abonne_id = $1', [d1.id])).rows[0].n === 0, 'effacement : historique des envois effacé aussi');
} finally {
  await proprio.query("delete from app.abonnes where email like 'essai-abo-%@exemple.org' or email like 'ch%@exemple.org'");
  fs.rmSync(dossier, { recursive: true, force: true });
  await Promise.all([app.end(), envoi.end(), proprio.end()]);
}
console.log(echecs ? `${echecs} écart(s)` : 'tout est bon');
process.exit(echecs ? 1 : 0);
