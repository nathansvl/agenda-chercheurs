// P7-01 (passe 7, 02/12/2026) : état du classement par profil, lu par la page Agenda pendant qu'un classement se prépare
// (mention « mise à jour en cours », puis « Ta sélection est prête. Afficher »). Lecture seule, la ligne du compte connecté.
//   a_jour   : le classement correspond au profil actuel ;
//   en_cours : une demande est en cours (moins de 4 min) ;
//   attente  : profil changé, aucune demande en cours (la tâche de secours s'en chargera) ;
//   aucun    : pas de classement et rien en cours.
import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';
import { lireProfil } from '../../lib/profil';
import { classementAJour } from '../../lib/classement';

export const GET: APIRoute = async ({ locals }) => {
  const user = locals.user;
  if (!user) return new Response(null, { status: 401 });
  const etat = await commeUtilisateur(user.id, async c => {
    const p = await lireProfil(c, user.id);
    if (!p) return { etat: 'aucun', empreinte: null };
    const cl = (await c.query('select empreinte, cree_le from app.classements where user_id = $1', [user.id]).catch(() => ({ rows: [] as any[] }))).rows[0];
    if (cl && classementAJour(p, cl.empreinte)) return { etat: 'a_jour', empreinte: cl.empreinte as string };
    const d = (await c.query(`select etat, demande_le from app.classements_demandes where user_id = $1`, [user.id]).catch(() => ({ rows: [] as any[] }))).rows[0];
    const enCours = !!d && d.etat === 'en_cours' && Date.now() - new Date(d.demande_le).getTime() < 240_000;
    return { etat: enCours ? 'en_cours' : cl ? 'attente' : 'aucun', empreinte: cl?.empreinte ?? null };
  });
  return Response.json(etat, { headers: { 'cache-control': 'no-store' } });
};
