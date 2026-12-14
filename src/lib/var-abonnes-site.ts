// Côté site du mail du jeudi du Var (09/12/2026) : appels aux fonctions app.abonne_* (migration 052) dans une transaction
// du rôle du site, espace posé d'après le nom d'hôte. Sans la migration 052, chaque appel rend « indisponible » au lieu
// d'une page d'erreur : le code peut être en ligne avant la migration.
import { commeUtilisateur } from './db';
import { envoyer } from './mail';
import { hacher } from './code-connexion';
import { lienConfirmer, lienGerer, mailConfirmation, mailDejaInscrit, NOM_EXPEDITEUR, profilPourBase } from './var-abonnes';
import type { ProfilVar } from './var-profil';

export class Indisponible extends Error {}
/** SEC02 (revue du 14/12/2026) : trop de demandes depuis ce bloc d'IP, ou plafond global de l'espace atteint. La page
 *  dit « réessayez plus tard » au lieu de « regardez votre boîte » (aucun mail n'est parti). */
export class TropDeDemandes extends Error {}
/** Limites par IP (bloc /64 en IPv6, déjà fait par ipDe) : 5 demandes par heure, 10 par jour. Une famille derrière une box
 *  inscrit deux ou trois adresses ; un script qui poste des adresses de victimes s'arrête à 10 mails par jour et par IP. */
export const LIMITES_IP: [number, string][] = [[5, '1 hour'], [10, '1 day']];
const appel = async <T>(fn: (c: any) => Promise<T>): Promise<T> => {
  try { return await commeUtilisateur(null, fn); }
  catch (e) {
    // 42883 : fonction inconnue (migration 052 pas appliquée) ; 42P01 : table inconnue.
    if (['42883', '42P01'].includes((e as { code?: string }).code ?? '')) throw new Indisponible('migration 052 absente');
    throw e;
  }
};

/** Demande d'inscription : écrit la ligne et envoie le mail de confirmation (ou de rappel). Ne dit jamais à la page si
 *  l'adresse était déjà inscrite (personne ne peut sonder la liste). */
export async function demander(site: string, email: string, p: ProfilVar, ip?: string) {
  const r = await appel(async c => {
    if (ip) for (const [maxi, fenetre] of LIMITES_IP) {
      if (!(await c.query('select app.autoriser($1, $2, $3::interval) ok', [`abo-var:ip:${fenetre}:` + hacher('ip:' + ip), maxi, fenetre])).rows[0].ok) return null;
    }
    return c.query('select id, statut, a_envoyer from app.abonne_demander($1, $2::jsonb)', [email, JSON.stringify(profilPourBase(p))]);
  }) as { rows: { id?: string; statut?: string; a_envoyer?: boolean }[] } | null;
  if (!r) throw new TropDeDemandes('limite par IP');
  const { id, statut, a_envoyer } = r.rows[0] ?? {};
  // 'plafond' : 60 demandes par heure pour tout l'espace (052 pour une adresse nouvelle, 059 pour toutes).
  if (statut === 'plafond') throw new TropDeDemandes('plafond global');
  if (!id || !a_envoyer) return { envoye: false };
  const m = statut === 'confirme' ? mailDejaInscrit(lienGerer(site, id)!) : mailConfirmation(lienConfirmer(site, id)!, p);
  await envoyer({ a: email, objet: m.objet, texte: m.texte, html: m.html, nom: NOM_EXPEDITEUR });
  return { envoye: true };
}
export const confirmer = (id: string) => appel(async c => (await c.query('select app.abonne_confirmer($1) s', [id])).rows[0]?.s as string);
export const lire = (id: string) => appel(async c => (await c.query('select email, statut, profil, confirme_le from app.abonne_lire($1)', [id])).rows[0] as
  { email: string; statut: string; profil: Record<string, unknown>; confirme_le: Date | null } | undefined);
export const changerProfil = (id: string, p: ProfilVar) => appel(async c => (await c.query('select app.abonne_profil($1, $2::jsonb) ok', [id, JSON.stringify(profilPourBase(p))])).rows[0]?.ok as boolean);
export const desinscrire = (id: string) => appel(async c => (await c.query('select app.abonne_desinscrire($1) ok', [id])).rows[0]?.ok as boolean);
export const effacer = (id: string) => appel(async c => (await c.query('select app.abonne_effacer($1) ok', [id])).rows[0]?.ok as boolean);
