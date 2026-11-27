// F01, F02, F10 : compteurs en direct pendant la saisie des sujets et des personnes suivies (bienvenue et réglages).
// Même tri que l'agenda (classer, compterSujets) : un compteur annonce exactement ce que la liste montrera.
// Les sujets pas encore enregistrés sont cherchés tels qu'écrits ; leurs traductions viennent à l'enregistrement.
import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';
import { lireProfil, profilVide, TEMPS, TYPES, lignes } from '../../lib/profil';
import { chargerDonnees, compterSujets, compterNoms, construireSujet, voisins, normaliser } from '../../lib/tri';

const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

export const POST: APIRoute = async ({ locals, request }) => {
  const user = locals.user;
  if (!user) return json({ erreur: 'connexion' }, 401);
  let b: any;
  try { b = await request.json(); } catch { return json({ erreur: 'format' }, 400); }
  const sujetsDemandes = lignes(Array.isArray(b.sujets) ? b.sujets.join('\n') : '');
  const nomsDemandes = lignes(Array.isArray(b.suivies) ? b.suivies.join('\n') : '', 40);

  const r = await commeUtilisateur(user.id, async c => {
    if (!(await c.query('select app.autoriser($1, 400, $2::interval) ok', [`compter:${user.id}`, '10 minutes'])).rows[0].ok) return null;
    const enBase = await lireProfil(c, user.id);
    const p = { ...(enBase ?? profilVide(user.id)) };
    // Réglages en cours de saisie (pas encore enregistrés) : ils changent ce que la liste montrerait.
    if (['train', 'voiture', 'les_deux'].includes(b.transport)) p.transport = b.transport;
    if (TEMPS.includes(Number(b.temps_max))) p.temps_max_min = Number(b.temps_max);
    if (TEMPS.includes(Number(b.temps_exception))) p.temps_exception_min = Math.max(p.temps_max_min, Number(b.temps_exception));
    if (Array.isArray(b.types)) { const t = b.types.filter((x: string) => (TYPES as readonly string[]).includes(x)); p.types = t.length ? t : [...TYPES]; }
    if (['les_deux', 'sur_place', 'visio'].includes(b.format)) p.format = b.format;
    if (Number.isFinite(b.lat) && Number.isFinite(b.lon) && Math.abs(b.lat) <= 90 && Math.abs(b.lon) <= 180) {
      p.depart_lat = Math.round(b.lat * 100) / 100; p.depart_lon = Math.round(b.lon * 100) / 100;
    }
    p.suivies = nomsDemandes;
    p.mots = sujetsDemandes;
    // Équivalents déjà connus pour un sujet enregistré ; sinon le sujet tel qu'écrit.
    const connus = new Map((await c.query(`select mot, expansions from mots_cles where user_id = $1 and liste = 'privilegier'`, [user.id])).rows.map(x => [normaliser(x.mot), x.expansions as string[]]));
    const sujets = sujetsDemandes.map(m => construireSujet(m, connus.get(normaliser(m)) ?? []));
    const d = await chargerDonnees(c, p);
    const comptes = compterSujets(d, p, sujets);
    return {
      total: d.prep.length,
      sujets: comptes.map((x, i) => ({ ...x, enregistre: connus.has(normaliser(x.mot)), voisins: x.liste + x.loin === 0 ? voisins(d, p, sujets[i], sujetsDemandes) : [] })),
      noms: await compterNoms(c, nomsDemandes),
    };
  });
  if (!r) return json({ erreur: 'limite' }, 429);
  return json(r);
};
