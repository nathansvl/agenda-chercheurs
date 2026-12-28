// Noms proposés pendant la saisie d'une personne à suivre (F10, élargi le 30/11/2026 ; ETAT-DE-L-ART.md « Autocomplétion
// des personnes ») : intervenants des événements publiés d'abord, puis theses.fr (docteurs et doctorants inscrits en France,
// directeurs, jurys) et OpenAlex (auteurs du monde entier). Seuls les caractères tapés partent vers les annuaires ;
// seule la discipline de la personne est lue, pour ranger les homonymes (P5-04), et elle ne sort pas du site.
import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';
import { espaceCourant } from '../../lib/espace';
import { normaliser, personnesDe, aujourdhui } from '../../lib/tri';
import { instantane, aVenir } from '../../lib/instantane';
import { proposerNoms, type Nom, type Temps } from '../../lib/noms-propositions';

export type { Nom };
const json = (x: unknown, status = 200, temps = '') => new Response(JSON.stringify(x), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...(temps ? { 'Server-Timing': temps } : {}) } });

// Intervenants de l'agenda, recalculés toutes les 10 minutes.
// 049 (espaces) : un cache par espace, les intervenants d'un espace ne sont jamais proposés dans l'autre.
// 14/12/2026 (tests C1, D10) : au premier appel d'une instance, tous les intervenants (passés compris) étaient relus dans
// Neon avant de répondre (réveil de la base, quelques Mo) ; les noms des événements à venir viennent désormais de
// l'instantané embarqué, tout de suite, et les passés sont lus une fois en arrière-plan puis ajoutés au cache.
const agendas = new Map<string, { quand: number; noms: Map<string, Nom>; complet: boolean }>();
const enLecture = new Set<string>();
function compter(lignes: { intervenants: string; avenir: boolean }[]) {
  const noms = new Map<string, Nom>();
  for (const l of lignes) for (const p of personnesDe(l.intervenants)) {
    const k = normaliser(p.nom);
    const x = noms.get(k) ?? { nom: p.nom, precision: '', avenir: 0, total: 0, source: 'agenda' as const };
    x.precision ||= p.precision; x.total++; if (l.avenir) x.avenir++;
    noms.set(k, x);
  }
  return noms;
}
async function lireBase(userId: string) {
  const lignes = await commeUtilisateur(userId, async c => (await c.query(
    `select intervenants, coalesce(date_fin, date_debut) >= current_date avenir from evenements where not masque and intervenants <> ''`)).rows as { intervenants: string; avenir: boolean }[]);
  return compter(lignes);
}
async function nomsAgenda(userId: string) {
  const esp = espaceCourant();
  const agenda = agendas.get(esp);
  if (agenda && agenda.complet && Date.now() - agenda.quand < 600_000) return agenda.noms;
  const inst = instantane();
  if (!inst) {
    const noms = await lireBase(userId);
    agendas.set(esp, { quand: Date.now(), noms, complet: true });
    return noms;
  }
  if (agenda && Date.now() - agenda.quand < 600_000) return agenda.noms;
  const jour = aujourdhui();
  const noms = compter(inst.evenements.filter(e => e.intervenants).map(e => ({ intervenants: e.intervenants, avenir: aVenir(e, jour) })));
  agendas.set(esp, { quand: Date.now(), noms, complet: false });
  if (!enLecture.has(esp)) {
    enLecture.add(esp);
    const tache = lireBase(userId).then(tous => agendas.set(esp, { quand: Date.now(), noms: tous, complet: true }))
      .catch(() => { /* la base ne répond pas : les noms à venir suffisent */ }).finally(() => enLecture.delete(esp));
    try { const { waitUntil } = await import('@vercel/functions'); waitUntil(tache); } catch { /* hors Vercel */ }
  }
  return noms;
}

export const GET: APIRoute = async ({ locals, url }) => {
  const t0 = Date.now();
  const user = locals.user;
  if (!user) return json({ erreur: 'connexion' }, 401);
  const brut = (url.searchParams.get('q') ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const q = normaliser(brut);
  if (q.length < 2) return json({ noms: [] });
  const ok = await commeUtilisateur(user.id, async c => (await c.query('select app.autoriser($1, 400, $2::interval) ok', [`noms:${user.id}`, '10 minutes'])).rows[0].ok);
  if (!ok) return json({ erreur: 'limite' }, 429);
  const t1 = Date.now();
  // La discipline de la personne (sa seule ligne de profil, rien n'en sort) est lue pendant que les annuaires répondent,
  // et non plus après eux.
  const discipline = commeUtilisateur(user.id, async c => (await c.query('select discipline from profils where user_id = $1', [user.id])).rows[0]?.discipline as string | undefined).catch(() => undefined);
  const ag = await nomsAgenda(user.id);
  const t2 = Date.now();
  // 28/12/2026 : temps et issue de chaque annuaire dans Server-Timing (le premier appel de chacun : « theses;dur=2500;desc=echec »).
  const temps: Temps = [];
  const noms = await proposerNoms(brut, ag, discipline, temps);
  const parSource = (['theses', 'openalex'] as const).map(s => temps.find(x => x.source === s)).filter(Boolean).map(x => `${x!.source};dur=${x!.ms};desc=${x!.issue}`);
  return json({ noms }, 200, [`limite;dur=${t1 - t0}`, `agenda;dur=${t2 - t1}`, `annuaires;dur=${Date.now() - t2}`, ...parSource].join(', '));
};
