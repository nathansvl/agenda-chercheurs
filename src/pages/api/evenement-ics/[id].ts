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
    `select id, titre, date_debut::text, date_fin::text, heure_debut, heure_fin, lieu, ville, pays, lat, lon, en_ligne, intervenants, resume, lien, type, date_limite::text,
            array(select to_char(x,'YYYY-MM-DD') from unnest(seances) x order by x) seances
       from evenements where id = $1 and not masque`, [id])).rows[0]);
  if (!e) return new Response('Introuvable', { status: 404 });
  // Tests à l'aveugle du 01/12/2026 (T1) : « calenda-1443391.ics » ne disait rien ; le fichier porte le titre de l'événement.
  const nom = String(e.titre ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '')
    || id.replace(/[^a-z0-9-]/gi, '').slice(0, 60) || 'evenement';
  // 30/11/2026 : « inline » et non « attachment ». Sur iPhone et iPad, Safari ouvre alors directement la fiche « Ajouter au
  // calendrier » au lieu de ranger le fichier dans Fichiers ; Android et les ordinateurs, qui n'affichent pas un .ics, le téléchargent.
  // R04 et R37 (30/11/2026) : pays et coordonnées donnent le fuseau du lieu ; libellés dans la langue de la personne.
  return new Response(ics([{ ...e, valeur: 'jyvais' }], locals.langue), { headers: {
    'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': `inline; filename="${nom}.ics"`, 'Cache-Control': 'private, no-store' } });
};
