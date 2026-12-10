// Fichier iCal d'une sortie du Var (10/12/2026, tests W1 à W7, P9 : « Ajouter à mon agenda » depuis la fiche). Sans compte :
// la sortie est lue dans l'instantané, comme la page. « ?jour=AAAA-MM-JJ » choisit le jour d'une sortie de plusieurs jours.
// Espace var seulement (404 ailleurs). « inline » : Safari sur iPhone ouvre directement « Ajouter au calendrier ».
import type { APIRoute } from 'astro';
import { sortiesVar } from '../../../lib/var-sorties';
import { icsSortie } from '../../../lib/var-agenda';

export const GET: APIRoute = ({ locals, params, url }) => {
  if (locals.espace !== 'var') return new Response('Introuvable', { status: 404 });
  const id = String(params.id ?? '').replace(/\.ics$/, '');
  if (!id || id.length > 200) return new Response('Introuvable', { status: 404 });
  const s = sortiesVar(62).liste.find(x => x.id === id);
  if (!s) return new Response('Cette sortie n’est plus au programme.', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  const jour = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('jour') ?? '') ? url.searchParams.get('jour')! : undefined;
  const nom = s.titre.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '') || 'sortie';
  return new Response(icsSortie(s, jour), { headers: {
    'content-type': 'text/calendar; charset=utf-8', 'content-disposition': `inline; filename="${nom}.ics"`,
    'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
};
