// « Ajouter à mon agenda » depuis une fiche (30/11/2026, demande de Nathan) : le fichier iCal d'un seul événement,
// pour Apple Calendrier et tout agenda qui ouvre un .ics. Google et Outlook passent par leur propre lien (Evenement.astro).
import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../../lib/db';
import { ics } from '../../../lib/agenda-ics';

export const GET: APIRoute = async ({ params, locals }) => {
  const user = locals.user;
  if (!user) return new Response(null, { status: 401 });
  const id = String(params.id ?? '').replace(/\.ics$/, '');
  if (!id || id.length > 200) return new Response('Introuvable', { status: 404 });
  const e = await commeUtilisateur(user.id, async c => (await c.query(
    `select id, titre, date_debut::text, date_fin::text, heure_debut, heure_fin, lieu, ville, intervenants, resume, lien, type, date_limite::text
       from evenements where id = $1 and not masque`, [id])).rows[0]);
  if (!e) return new Response('Introuvable', { status: 404 });
  const nom = id.replace(/[^a-z0-9-]/gi, '').slice(0, 60) || 'evenement';
  return new Response(ics([{ ...e, valeur: 'jyvais' }]), { headers: {
    'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': `attachment; filename="${nom}.ics"`, 'Cache-Control': 'private, no-store' } });
};
