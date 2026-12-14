// Page publique d'un événement annoncé par une liste fermée (14/12/2026). Une soutenance annoncée par simple courriel a
// presque toujours sa fiche sur theses.fr (thèse en préparation, puis soutenue) : on la cherche par le titre, avec l'API
// publique de theses.fr (Licence Ouverte), une requête par soutenance, 5 s entre deux (robots.txt : Crawl-delay 5), et on
// ne garde la fiche que si son titre est le même que celui de l'annonce (mots porteurs presque tous communs).
// Aucune autre recherche : sans page sûre, la fiche du site porte le contenu de l'annonce et le nom de la liste.
import { norm } from './extraire.mjs';

const API = 'https://theses.fr/api/v1/theses/recherche/?';
const UA = { 'User-Agent': 'aux-aguets-collecte/1.0 (https://auxaguets.org)' };
const VIDES = new Set(['soutenance', 'these', 'theses', 'doctorat', 'hdr', 'habilitation', 'diriger', 'recherches', 'contribution', 'pour', 'dans', 'avec', 'entre', 'des', 'les', 'une', 'sur', 'aux', 'par', 'thesis', 'defense', 'the', 'and', 'for']);
const mots = (s) => new Set(norm(s).split(' ').filter(m => m.length > 3 && !VIDES.has(m) && !/^\d+$/.test(m)));
const attendre = (ms) => new Promise(r => setTimeout(r, ms));

/** Part des mots porteurs du titre de l'annonce présents dans le titre trouvé (et inversement) : la plus petite des deux. */
export function ressemblance(a, b) {
  const x = mots(a), y = mots(b);
  if (x.size < 3 || y.size < 3) return 0;
  const communs = [...x].filter(m => y.has(m)).length;
  return Math.min(communs / x.size, communs / y.size);
}

let interdits = null;
async function robots() {
  if (interdits) return interdits;
  try { const t = await (await fetch('https://theses.fr/robots.txt', { headers: UA, signal: AbortSignal.timeout(10000) })).text();
    interdits = new Set(t.split('\n').map(l => l.match(/^Disallow:\s*\/(\S+)/i)?.[1]).filter(Boolean)); }
  catch { interdits = new Set(); }
  return interdits;
}

/** Fiche theses.fr d'une soutenance, ou '' (titre trop différent, thèse retirée de l'indexation, panne). */
export async function pageTheses(titre) {
  const q = [...mots(titre)].slice(0, 12).join(' ');
  if (!q) return '';
  const r = await fetch(API + new URLSearchParams({ q, debut: '0', nombre: '5' }), { headers: UA, signal: AbortSignal.timeout(15000) });
  if (!r.ok) return '';
  const j = await r.json();
  const bons = (j.theses ?? []).map(t => ({ id: t.id, s: Math.max(ressemblance(titre, t.titrePrincipal ?? ''), ressemblance(titre, t.titreEN ?? '')) }))
    .filter(t => /^[\w]+$/.test(t.id ?? '') && t.s >= 0.8).sort((a, b) => b.s - a.s);
  if (!bons.length) return '';
  if ((await robots()).has(bons[0].id)) return '';
  return 'https://theses.fr/' + bons[0].id;
}

/** Pose le lien theses.fr des soutenances sans lien ; rend le nombre de liens trouvés. */
export async function completerLiensPublics(evenements, { max = 25 } = {}) {
  let n = 0, faites = 0;
  for (const e of evenements) {
    if (e.lien || e.type !== 'soutenance' || faites >= max) continue;
    if (faites++) await attendre(5000);
    try { const u = await pageTheses(e.titre); if (u) { e.lien = u; n++; } } catch { /* theses.fr injoignable : la fiche garde l'annonce */ }
  }
  return n;
}
