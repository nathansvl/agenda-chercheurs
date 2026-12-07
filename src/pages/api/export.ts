import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';

// S5 : tout ce que l'outil sait de la personne, en un fichier.
export const GET: APIRoute = async (ctx) => {
  const user = ctx.locals.user;
  if (!user) return ctx.redirect('/');
  const donnees = await commeUtilisateur(user.id, async c => {
    const q = async (sql: string) => (await c.query(sql, [user.id])).rows;
    return {
      compte: { email: user.email, cree_le: user.createdAt },
      profil: (await q('select * from profils where user_id = $1'))[0] ?? null,
      mots_cles: await q('select mot, liste, cree_le from mots_cles where user_id = $1'),
      personnes: await q('select nom, sens, cree_le from personnes where user_id = $1'),
      ponts: await q('select p.mot_source, p.discipline, p.equivalent, g.garde from ponts_gardes g join ponts p on p.id = g.pont_id where g.user_id = $1'),
      avis: await q('select evenement_id, valeur, le from avis where user_id = $1'),
      gouts: await q('select evenement_id, sens, titre, le from gouts where user_id = $1 order by le'),  // 040 : « Plus comme ça », « Pas pour moi »
      retours: await q('select page, fonction, message, statut, reponse, cree_le from retours where user_id = $1'),
      envois: await q('select semaine, evenements, envoye_le from envois where user_id = $1'),
      // R29 (30/11/2026) : les signalements sont rattachés au compte et relus sur /retours, ils font donc partie de l'export.
      signalements: await q('select lien, note, organisateur, contact, genre, statut, cree_le from signalements where user_id = $1 order by cree_le'),
      abonnement_agenda: (await q('select cree_le from jetons_agenda where user_id = $1'))[0] ?? null,
      // 037 (02/12/2026) : le classement fait par Opus pour ce compte (choix, lignes « pourquoi pour toi », date).
      classement: (await q('select cree_le, modele, items from classements where user_id = $1'))[0] ?? null,
      // 043 (07/12/2026) : le journal d'usage rattaché au compte (13 mois au plus).
      usage: await q('select le, type, cible, page, valeur, duree_ms from usage where user_id = $1 order by le'),
    };
  });
  return new Response(JSON.stringify(donnees, null, 2), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="mes-donnees.json"', 'Cache-Control': 'no-store' },
  });
};
