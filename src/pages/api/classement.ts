// P7-01 (passe 7, 02/12/2026) : état du classement par profil, lu par la page Agenda pendant qu'un classement se prépare.
// Lecture seule, la ligne du compte connecté.
//   a_jour   : le classement correspond au profil actuel ;
//   en_cours : une demande est en cours (moins de 4 min) ; `etape` dit où elle en est (064 : lecture, classement) ;
//   echec    : la dernière demande a échoué (appel illisible, budget, limite du jour) ;
//   attente  : profil changé, aucune demande en cours (la tâche de secours s'en chargera) ;
//   aucun    : pas de classement et rien en cours.
// E1 (passe C2, 15/12/2026) : l'écran d'attente de l'agenda coche ses étapes sur cet état réel (aucun minuteur), et peut
// demander un mail quand la sélection est prête (POST { prevenir: true }, au-delà d'une minute d'attente).
import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';
import { lireProfil } from '../../lib/profil';
import { classementAJour } from '../../lib/classement';

const json = (x: unknown, status = 200) => Response.json(x, { status, headers: { 'cache-control': 'no-store' } });

export const GET: APIRoute = async ({ locals }) => {
  const user = locals.user;
  if (!user) return new Response(null, { status: 401 });
  const etat = await commeUtilisateur(user.id, async c => {
    const p = await lireProfil(c, user.id);
    if (!p) return { etat: 'aucun', empreinte: null };
    const cl = (await c.query('select empreinte, cree_le from app.classements where user_id = $1', [user.id]).catch(() => ({ rows: [] as any[] }))).rows[0];
    if (cl && classementAJour(p, cl.empreinte)) return { etat: 'a_jour', empreinte: cl.empreinte as string };
    // 064 absente : on relit sans les colonnes d'étape (l'écran se contente alors de l'état).
    const d = (await c.query(`select etat, demande_le, etape, details, prevenir from app.classements_demandes where user_id = $1`, [user.id])
      .catch(() => c.query(`select etat, demande_le from app.classements_demandes where user_id = $1`, [user.id]))
      .catch(() => ({ rows: [] as any[] }))).rows[0];
    const depuis = d ? Math.round((Date.now() - new Date(d.demande_le).getTime()) / 1000) : null;
    const enCours = !!d && d.etat === 'en_cours' && depuis! < 240;
    const echec = !!d && d.etat === 'echec' && depuis! < 600;
    return {
      etat: enCours ? 'en_cours' : echec ? 'echec' : cl ? 'attente' : 'aucun', empreinte: cl?.empreinte ?? null,
      etape: enCours ? (d.etape ?? null) : null, details: enCours ? (d.details ?? null) : null, depuis: enCours ? depuis : null, prevenir: enCours ? d.prevenir === true : false,
    };
  });
  return json(etat);
};

export const POST: APIRoute = async ({ locals, request }) => {
  const user = locals.user;
  if (!user) return new Response(null, { status: 401 });
  let corps: any = {};
  try { corps = await request.json(); } catch { return json({ ok: false }, 400); }
  if (corps?.prevenir !== true) return json({ ok: false }, 400);
  const ok = await commeUtilisateur(user.id, async c => (await c.query('select app.classement_prevenir() r')).rows[0]?.r === true).catch(() => false);
  return json({ ok });
};
