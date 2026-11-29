// Appels au modèle. Règle du projet : tout ce qu'un modèle produit et qu'un chercheur peut voir passe par Sonnet 5.5
// (jamais un modèle plus léger), et aucun fait affiché (titre, date, lieu, intervenants) n'est réécrit par un modèle.
// Le modèle ne reçoit jamais d'identité : des mots seuls, ou des fiches d'événements publics.
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';

export const MODELE = 'claude-sonnet-5-5';
const env = (k: string) => ((import.meta as any).env?.[k] ?? process.env[k]) as string | undefined;
let client: Anthropic | null = null;
const ia = () => (client ??= new Anthropic({ apiKey: env('ANTHROPIC_API_KEY'), timeout: 60_000, maxRetries: 2 }));

const SujetsSchema = z.object({
  sujets: z.array(z.object({
    sujet: z.string(),
    expansions: z.array(z.string()),
    proches: z.array(z.string()),
    ponts: z.array(z.object({ discipline: z.string(), equivalent: z.string() })),
  })),
});

/** Pour chaque sujet : formes, synonymes et traductions (pour le tri), et équivalents dans d'autres disciplines (ponts). */
export async function etiqueterSujets(sujets: string[], discipline: string) {
  if (!sujets.length) return [];
  if (!env('ANTHROPIC_API_KEY')) throw new Error('ANTHROPIC_API_KEY absente : les sujets ne peuvent pas être traduits');
  const r = await ia().messages.parse({
    model: MODELE,
    max_tokens: 8000,
    output_config: { effort: 'low', format: zodOutputFormat(SujetsSchema) },
    messages: [{
      role: 'user',
      content: `Un chercheur en « ${discipline || 'discipline non précisée'} » suit ces sujets de recherche : ${JSON.stringify(sujets)}.
Pour chaque sujet, donne :
1. "expansions" : 6 à 15 expressions qui désignent le même objet dans des titres de séminaires et de colloques : formes au singulier et au pluriel, synonymes exacts, sigles, traductions en français, anglais, allemand, espagnol et italien. Seulement des équivalents stricts, jamais un thème plus large (pour « éthique du care » : care, éthique de la sollicitude, ethics of care, Care-Ethik..., mais pas « éthique » ni « philosophie »).
2. "proches" : 5 à 12 termes très proches, DANS LA MÊME discipline, tels qu'ils apparaissent dans les titres et programmes : notions voisines, institutions, textes, objets ou méthodes typiques du sujet, chacun en français ET en anglais (pour « droit américain » : Cour suprême des États-Unis, Supreme Court, Constitution américaine, US Constitution, executive orders, Congrès américain, présidence américaine, fédéralisme américain ; pour « apprentissage automatique » : deep learning, réseaux de neurones, neural networks, reinforcement learning). Jamais un terme plus large que le sujet (pas « droit », « États-Unis », « intelligence artificielle » seuls), jamais un mot isolé trop courant.
3. "ponts" : 3 à 5 équivalents dans d'AUTRES disciplines que « ${discipline} » : le nom que des chercheurs d'une autre discipline donnent à la même question, tel qu'il apparaît dans leurs séminaires. Discipline nommée simplement. Jamais une traduction, jamais un synonyme de la même discipline, jamais un autre sujet de la liste. Rien si le sujet ne s'y prête pas.
Garde le sujet exactement tel qu'écrit dans "sujet". Expressions courtes, en minuscules sauf noms propres.`,
    }],
  });
  return r.parsed_output?.sujets ?? [];
}

const EvenementsSchema = z.object({
  evenements: z.array(z.object({ id: z.string(), etiquettes: z.array(z.string()) })),
});

/** Étiquettes de tri d'événements publics (invisibles pour les chercheurs) : sujets traités, en français et en anglais. */
export async function etiqueterEvenements(evts: { id: string; titre: string; resume: string; themes: string[]; disciplines: string[] }[]) {
  if (!evts.length) return [];
  const r = await ia().messages.parse({
    model: MODELE,
    max_tokens: 16000,
    output_config: { effort: 'low', format: zodOutputFormat(EvenementsSchema) },
    messages: [{
      role: 'user',
      content: `Voici des événements de recherche (titre, résumé, mots-clés de la source). Pour chacun, donne 8 à 20 étiquettes : les sujets précis réellement traités, chacun en français ET en anglais, plus les disciplines concernées. Seulement ce que le titre ou le résumé dit vraiment : aucune déduction hasardeuse, aucun thème qui n'y est pas. Expressions courtes en minuscules sauf noms propres. Garde exactement les "id".
${JSON.stringify(evts.map(e => ({ id: e.id, titre: e.titre, resume: e.resume.slice(0, 600), mots_cles: e.themes, disciplines: e.disciplines })))}`,
    }],
  });
  return r.parsed_output?.evenements ?? [];
}
