// Réveil de l'instance (07/12/2026) : prépare l'agenda d'avance pour que les clics du mail de la semaine tombent sur une
// instance prête (voir src/lib/reveil.ts). Protégé par REVEIL_SECRET (GitHub, fin de mail-semaine.yml) ou CRON_SECRET.
// GET /api/reveil : prépare et répond l'état (instance, âge, durée de la préparation).
// GET /api/reveil?profils=1 : en plus, trie d'avance l'agenda des personnes qui viennent de recevoir le mail (lecture seule).
// (&essais=1 : comptes d'essai @exemple.org compris, pour la vérification en production.)
// GET /api/reveil?sonde=1 : répond l'état sans rien préparer (mesure de la durée de vie d'une instance).
// Aucune écriture ; sans profils=1, aucune donnée personnelle lue (avec, les profils servis sont lus pour être triés, rien n'en sort).
import type { APIRoute } from 'astro';
import { timingSafeEqual, createHash } from 'node:crypto';
import { rechauffer, etat, trierDavance } from '../../lib/reveil';
import { etatInstance } from '../../lib/chaud';

export const prerender = false;

const egal = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
const json = (corps: unknown, status = 200) =>
  new Response(JSON.stringify(corps), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

export const GET: APIRoute = async ({ request, url }) => {
  const recu = request.headers.get('authorization') ?? '';
  const ok = ['REVEIL_SECRET', 'CRON_SECRET'].some(k => { const s = process.env[k]; return !!s && s.length >= 16 && egal(recu, `Bearer ${s}`); });
  if (!ok) return new Response('refusé', { status: 401, headers: { 'Cache-Control': 'no-store' } });
  if (url.searchParams.has('sonde')) return json(etat(etatInstance.agendaPret, 0));
  const r = await rechauffer();
  if (url.searchParams.has('profils') && !r.erreur) {
    try { const x = await trierDavance(url.searchParams.has('essais')); r.profils = x.n; r.ms_profils = x.ms; }
    catch (e) { console.error('[reveil] tri d’avance impossible :', (e as Error).message); r.erreur = 'profils'; }
  }
  console.log(`[reveil] instance ${r.instance} (${r.age_s} s) : ${r.pret_avant ? 'déjà prête' : `préparée en ${r.ms} ms`}${r.profils != null ? `, ${r.profils} profils triés en ${r.ms_profils} ms` : ''}${r.erreur ? `, erreur ${r.erreur}` : ''}`);
  return json(r, r.erreur ? 500 : 200);
};
