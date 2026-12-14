// Intérêt libre du Var (11/12/2026, src/lib/var-libres.ts) : POST { t } lance l'examen par Opus en tâche de fond (waitUntil)
// et répond tout de suite ; GET ?t= dit où il en est (attente, fait, absent...). Rien de personnel n'est gardé : la clé est
// le texte normalisé, l'IP ne sert qu'aux limites (en empreinte de bloc). Espace var seulement.
import type { APIRoute } from 'astro';
import { waitUntil } from '@vercel/functions';
import { cleLibre, estLibre, jugerLibre, magasinBase, appelPossible, chargerLibres, blocIp } from '../../lib/var-libres';
import { sortiesVar } from '../../lib/var-sorties';
import { instantaneMemePerime } from '../../lib/instantane';
import { ipDe } from '../../lib/code-connexion';

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });

export const GET: APIRoute = async ({ locals, url }) => {
  if (locals.espace !== 'var') return new Response('Introuvable', { status: 404 });
  const t = (url.searchParams.get('t') ?? '').slice(0, 60);
  if (!estLibre(t)) return json({ etat: 'catalogue' });
  const e = await chargerLibres([t]);
  return json({ etat: e[cleLibre(t)] ?? 'absent' });
};

export const POST: APIRoute = async ({ locals, request, clientAddress }) => {
  if (locals.espace !== 'var') return new Response('Introuvable', { status: 404 });
  let t = '';
  try { t = String((await request.json())?.t ?? '').slice(0, 60); } catch { return json({ etat: 'invalide' }, 400); }
  if (!cleLibre(t)) return json({ etat: 'invalide' }, 400);
  if (!estLibre(t)) return json({ etat: 'catalogue' });
  if (!appelPossible()) return json({ etat: 'mots' });   // pas de clé ou BUDGET_IA=off : le tri reste sur les mots
  const bloc = await blocIp(ipDe(request, clientAddress));
  const tache = (async () => {
    const liste = sortiesVar(31).liste;
    return jugerLibre(t, bloc, liste.map(s => ({ id: s.id, titre: s.titre, resume: s.phrase || s.resume, ville: s.ville, themes: s.themes })), instantaneMemePerime('var')?.suggestions, await magasinBase());
  })().catch(() => 'echec');
  try { waitUntil(tache); } catch { /* hors Vercel : la tâche suit son cours */ }
  return json({ etat: 'attente' }, 202);
};
