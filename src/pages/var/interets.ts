// Autocomplétion des centres d'intérêt du Var (09/12/2026), sur le modèle de /api/lexique des chercheurs : d'abord ce qui
// a des sorties à venir (avec leur nombre, « dans l'agenda »), puis les thèmes de la taxonomie, puis le reste du lexique ;
// le texte tapé reste toujours proposable tel quel (côté page). Aucune lecture de Neon : instantané et fichiers embarqués.
// Espace var seulement (404 ailleurs).
import type { APIRoute } from 'astro';
import { chercherInterets } from '../../lib/var-lexique';
import { chemin, normaliser, sousDe, emojiDe, NOEUD, enfantsDe } from '../../lib/var-themes';
import { sortiesVar, type SortieVue } from '../../lib/var-sorties';
import { lireProfil } from '../../lib/var-profil';

// Sorties à venir (un mois) par départ, gardées 10 minutes par instance.
const cache = new Map<string, { quand: number; liste: SortieVue[]; textes: string[] }>();
function sorties(depart: ReturnType<typeof lireProfil>['depart']) {
  const k = depart.code + depart.nom;
  let c = cache.get(k);
  if (!c || Date.now() - c.quand > 600_000) {
    const liste = sortiesVar(31, depart).liste;
    c = { quand: Date.now(), liste, textes: liste.map(s => normaliser(s.titre + ' . ' + s.resume)) };
    cache.set(k, c);
  }
  return c;
}
const motif = (t: string) => new RegExp(`\\b${normaliser(t).replace(/[+#&]/g, x => '\\' + x).replace(/\s+/g, '\\s+')}(?:s|x)?\\b`);

export const GET: APIRoute = ({ locals, url, cookies }) => {
  if (locals.espace !== 'var') return new Response('Introuvable', { status: 404 });
  const t0 = performance.now();
  const q = (url.searchParams.get('q') ?? '').slice(0, 60);
  const { noeuds, termes } = chercherInterets(q, 30);
  const { liste, textes } = sorties(lireProfil(cookies).depart);
  const nNoeud = (code: string) => liste.filter(s => s.themes.some(t => sousDe(t, code))).length;
  // C9 (passe 3, 14/12/2026) : ?sous=<domaine> rend ses thèmes précis, les plus fournis d'abord. Dans les réglages, choisir
  // un grand domaine dans la liste ouvre ainsi ce qu'il contient, au lieu de cocher le domaine qui ne compte pas.
  const sous = url.searchParams.get('sous') ?? '';
  if (sous && NOEUD.has(sous)) {
    const props = enfantsDe(sous).map(n => ({ t: n.nom, genre: 'theme' as const, code: n.code, niveau: n.niveau, emoji: emojiDe(n.code), chemin: chemin(n.code), n: nNoeud(n.code) }))
      .sort((a, b) => b.n - a.n || a.t.localeCompare(b.t, 'fr')).slice(0, 12);
    return new Response(JSON.stringify({ q, sous, propositions: props }), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
  }
  // Un terme du lexique se compte par son texte seul (mot entier dans le titre ou le descriptif) : compter par son nœud
  // de rattachement prêterait à « Jazz roots » toutes les sorties de danse.
  const nTerme = (t: string) => { const r = motif(t); return textes.filter(x => r.test(x)).length; };
  // 14/12/2026 (accueil O3) : émoji, niveau (un domaine déclenche le refus doux) et codes d'un terme du lexique (aperçu).
  type P = { t: string; genre: 'theme' | 'lexique'; code?: string; codes?: string[]; niveau?: number; emoji: string; chemin: string; n: number; r: number };
  const props: P[] = [];
  const vus = new Set<string>();
  for (const x of noeuds) { vus.add(normaliser(x.nom)); props.push({ t: x.nom, genre: 'theme', code: x.code, niveau: NOEUD.get(x.code)?.niveau, emoji: emojiDe(x.code), chemin: chemin(x.code), n: nNoeud(x.code), r: x.r }); }
  for (const x of termes.slice(0, 60)) {
    if (vus.has(x.k)) continue; vus.add(x.k);
    props.push({ t: x.t, genre: 'lexique', codes: x.codes, emoji: emojiDe(x.codes[0] ?? ''), chemin: x.codes.map(chemin).join(' ; '), n: nTerme(x.t), r: x.r });
  }
  const groupe = (p: P) => p.n > 0 ? 0 : p.genre === 'theme' ? 1 : 2;
  props.sort((a, b) => groupe(a) - groupe(b) || a.r - b.r || b.n - a.n);
  const ms = Math.round((performance.now() - t0) * 10) / 10;
  return new Response(JSON.stringify({ q, propositions: props.slice(0, 12).map(({ r: _r, ...p }) => p) }), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'server-timing': `interets;dur=${ms}` },
  });
};
