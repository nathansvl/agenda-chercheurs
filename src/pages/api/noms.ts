// F10 : noms connus pendant la saisie d'une personne à suivre, pris parmi les intervenants des événements publiés
// (données publiques, recopiées de la source ; aucun profil n'est lu).
import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';
import { normaliser, personnesDe } from '../../lib/tri';

const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

export const GET: APIRoute = async ({ locals, url }) => {
  const user = locals.user;
  if (!user) return json({ erreur: 'connexion' }, 401);
  const q = normaliser(url.searchParams.get('q') ?? '').slice(0, 60);
  if (q.length < 2) return json({ noms: [] });
  const lignes = await commeUtilisateur(user.id, async c => {
    if (!(await c.query('select app.autoriser($1, 400, $2::interval) ok', [`noms:${user.id}`, '10 minutes'])).rows[0].ok) return null;
    return (await c.query(`select intervenants, coalesce(date_fin, date_debut) >= current_date avenir from evenements where not masque and intervenants <> ''`)).rows as { intervenants: string; avenir: boolean }[];
  });
  if (!lignes) return json({ erreur: 'limite' }, 429);
  const parNom = new Map<string, { nom: string; precision: string; avenir: number; total: number }>();
  for (const l of lignes) for (const p of personnesDe(l.intervenants)) {
    const k = normaliser(p.nom);
    const x = parNom.get(k) ?? { nom: p.nom, precision: '', avenir: 0, total: 0 };
    x.precision ||= p.precision; x.total++; if (l.avenir) x.avenir++;
    parNom.set(k, x);
  }
  const mots = q.split(' ');
  const noms = [...parNom.entries()]
    .filter(([k]) => mots.every(m => k.split(' ').some(w => w.startsWith(m))))
    .map(([, v]) => v).sort((a, b) => b.avenir - a.avenir || b.total - a.total || a.nom.localeCompare(b.nom)).slice(0, 8);
  return json({ noms });
};
