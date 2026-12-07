// Réception des événements du navigateur (public/suivi.js, envoyés par lots avec sendBeacon). 07/12/2026, migration 043.
// Corps : texte JSON { e: [{ t, c, p, v, d, a }] } (type, cible, page, valeur, durée en ms, âge en ms). Au plus 60 par lot,
// 8 Ko. Répond 204 tout de suite : l'écriture se fait après la réponse. Un compte opposé n'écrit rien (garde dans la base).
import type { APIRoute } from 'astro';
import { noter, TYPES_NAVIGATEUR, type Evt } from '../../lib/usage';

export const prerender = false;
const vide = (status = 204) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });

export const POST: APIRoute = async ({ request, locals }) => {
  // Même origine seulement (sendBeacon envoie l'en-tête Origin) : rien d'un autre site.
  const origine = request.headers.get('origin');
  if (origine && origine !== new URL(request.url).origin) return vide(403);
  let texte = '';
  try { texte = await request.text(); } catch { return vide(400); }
  if (texte.length > 8192) return vide(413);
  let corps: any;
  try { corps = JSON.parse(texte); } catch { return vide(400); }
  const liste = Array.isArray(corps?.e) ? corps.e.slice(0, 60) : [];
  const maintenant = Date.now();
  const evts: Evt[] = [];
  for (const x of liste) {
    const type = String(x?.t ?? '');
    if (!TYPES_NAVIGATEUR.has(type)) continue;
    const age = Math.max(0, Math.min(3_600_000, Number(x?.a) || 0));
    evts.push({ type, cible: x?.c, page: x?.p, valeur: x?.v ?? null, duree_ms: x?.d == null ? null : Number(x.d), le: new Date(maintenant - age) });
  }
  if (evts.length) noter(locals.user?.id ?? null, evts);
  return vide();
};
