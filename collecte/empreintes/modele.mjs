// Empreintes sémantiques (tri par le sens, 01/12/2026) : un petit modèle libre exécuté en local, sans API.
// Choix et mesures : ETAT-DE-L-ART.md, section « Tri par le sens ». Le même module sert à la mesure, au rattrapage et à la
// collecte, pour que le texte d'un événement et les préfixes du modèle soient partout les mêmes.
import { pipeline, env } from '@huggingface/transformers';

// Modèles mesurés. prefixe : ce que le modèle attend devant une requête (sujet) et devant un passage (événement).
export const MODELES = {
  'e5-small': { id: 'Xenova/multilingual-e5-small', dim: 384, q: 'query: ', p: 'passage: ' },
  'e5-base': { id: 'Xenova/multilingual-e5-base', dim: 768, q: 'query: ', p: 'passage: ' },
  'minilm': { id: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2', dim: 384, q: '', p: '' },
  'mpnet': { id: 'Xenova/paraphrase-multilingual-mpnet-base-v2', dim: 768, q: '', p: '' },
  'bge-m3': { id: 'Xenova/bge-m3', dim: 1024, q: '', p: '' },
  'gemma': { id: 'onnx-community/embeddinggemma-300m-ONNX', dim: 768, q: 'task: search result | query: ', p: 'title: none | text: ' },
};
/** Modèle retenu (voir ETAT-DE-L-ART.md). Son nom est écrit avec chaque empreinte : un changement de modèle se voit. */
export const MODELE = 'e5-small';

if (process.env.HF_CACHE) env.cacheDir = process.env.HF_CACHE;

const charges = new Map();
async function extracteur(nom) {
  if (!charges.has(nom)) charges.set(nom, pipeline('feature-extraction', MODELES[nom].id, { dtype: process.env.EMPREINTES_DTYPE || 'q8' }));
  return charges.get(nom);
}

/** Texte d'un événement : titre, mots-clés de la source, début du résumé (texte visible seulement, comme le tri). */
export function texteEvenement(e) {
  const themes = (e.themes ?? []).filter(Boolean).slice(0, 12).join(', ');
  const resume = String(e.resume ?? '').replace(/\s+/g, ' ').trim().slice(0, 400);
  return [String(e.titre ?? '').trim(), themes, resume].filter(Boolean).join('. ');
}

/** Empreintes normalisées (Float32Array par texte), par lots. genre : 'sujet' (requête) ou 'evenement' (passage). */
export async function empreintes(textes, genre, nom = MODELE, { lot = 32, suivi } = {}) {
  const m = MODELES[nom];
  const f = await extracteur(nom);
  const pre = genre === 'sujet' ? m.q : m.p;
  const res = [];
  for (let i = 0; i < textes.length; i += lot) {
    const t = await f(textes.slice(i, i + lot).map(x => pre + x), { pooling: nom === 'bge-m3' ? 'cls' : 'mean', normalize: true });
    const dim = t.dims[t.dims.length - 1];
    for (let k = 0; k < t.dims[0]; k++) res.push(Float32Array.from(t.data.subarray(k * dim, (k + 1) * dim)));
    suivi?.(Math.min(i + lot, textes.length), textes.length);
  }
  return res;
}

/** Stockage compact : chaque composante en entier sur 8 bits (x 127), 384 octets par empreinte pour e5-small.
 *  Mesuré : l'écart de similarité dû à l'arrondi reste sous 0,005. */
export const versOctets = v => Buffer.from(Int8Array.from(v, x => Math.max(-127, Math.min(127, Math.round(x * 127)))).buffer);
export const depuisOctets = b => { const i = new Int8Array(b.buffer, b.byteOffset, b.byteLength); return Float32Array.from(i, x => x / 127); };
