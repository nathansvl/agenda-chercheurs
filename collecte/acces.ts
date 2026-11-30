// Relève le prix, la jauge et la visio dans le texte de la source (Sonnet 5.5), puis ne garde une information
// que si sa citation figure MOT POUR MOT dans le texte : rien n'est déduit ni reformulé. Rôle role_collecte.
// Usage : npx tsx --env-file=.env.local collecte/acces.ts [--tout]
import pg from 'pg';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { prixCourt } from '../src/lib/lieux';

const Schema = z.object({
  evenements: z.array(z.object({
    id: z.string(),
    prix_citation: z.string().describe('phrase exacte du texte sur le prix ou la gratuité, ou vide'),
    gratuit: z.enum(['oui', 'non', 'inconnu']),
    jauge_citation: z.string().describe('phrase exacte du texte sur le nombre de places, ou vide'),
    visio: z.enum(['oui', 'non', 'inconnu']),
    visio_citation: z.string().describe('phrase exacte du texte sur la diffusion en ligne, ou vide'),
  })),
});

const plat = (s: string) => s.replace(/\s+/g, ' ').trim();
const present = (citation: string, texte: string) => citation.length >= 4 && plat(texte).toLowerCase().includes(plat(citation).toLowerCase());

const c = new pg.Client({ connectionString: `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP!)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect();
const ia = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const evts = (await c.query(`select id, titre, acces, texte_source from evenements
  where ${process.argv.includes('--tout') ? 'true' : 'acces_lu_le is null'} and (texte_source <> '' or acces <> '') and coalesce(date_limite, date_fin, date_debut) >= current_date order by ajoute_le desc limit 400`)).rows;   // garde-fou de coût (30/11/2026) : 400 au plus par passage
let n = 0, gardes = 0, rejetes = 0;
for (let i = 0; i < evts.length; i += 8) {
  const lot = evts.slice(i, i + 8);
  try {
    const r = await ia.messages.parse({
      model: 'claude-sonnet-5-5', max_tokens: 8000,
      output_config: { effort: 'low', format: zodOutputFormat(Schema) },
      messages: [{ role: 'user', content: `Pour chaque événement, relève dans SON texte, en recopiant la phrase EXACTE (mot pour mot, sans rien changer) :
- prix_citation : ce qui est dit du prix, de la gratuité, de l'entrée libre ou d'un tarif ; gratuit : oui, non, ou inconnu si rien n'est dit ;
- jauge_citation : ce qui est dit du nombre de places ou de participants (« dans la limite des places disponibles », « 40 places ») ;
- visio : oui si le texte dit que l'on peut suivre l'événement à distance (visioconférence, retransmission, en ligne, hybride, lien Zoom...), non s'il dit le contraire, inconnu sinon ; visio_citation : la phrase exacte.
Rien n'est déduit : sans phrase explicite, laisse la citation vide et mets « inconnu ». Garde exactement les "id".
${JSON.stringify(lot.map(e => ({ id: e.id, titre: e.titre, texte: (e.texte_source || e.acces).slice(0, 6000) })))}` }],
    });
    for (const x of r.parsed_output?.evenements ?? []) {
      const e = lot.find(y => y.id === x.id);
      if (!e) continue;
      const texte = `${e.texte_source} ${e.acces}`;
      // A04 : une citation de prix trop longue est coupée à la fin d'un mot (« … »), jamais au milieu (« Non-ti »).
      const prix = present(x.prix_citation, texte) ? prixCourt(plat(x.prix_citation)) : '';
      const jauge = present(x.jauge_citation, texte) ? plat(x.jauge_citation).slice(0, 200) : '';
      const visioCit = present(x.visio_citation, texte) ? plat(x.visio_citation).slice(0, 200) : '';
      for (const [cit, ok] of [[x.prix_citation, prix], [x.jauge_citation, jauge], [x.visio_citation, visioCit]] as const) if (cit && !ok) rejetes++;
      const gratuit = prix ? (x.gratuit === 'oui' ? true : x.gratuit === 'non' ? false : null) : null;
      const visio = visioCit ? (x.visio === 'oui' ? true : x.visio === 'non' ? false : null) : null;
      await c.query(`update evenements set prix = coalesce(nullif($2,''), prix), gratuit = coalesce($3, gratuit), jauge = coalesce(nullif($4,''), jauge),
          visio = coalesce($5, visio), visio_citation = coalesce(nullif($6,''), visio_citation), acces_lu_le = now() where id = $1`,
        [e.id, prix, gratuit, jauge, visio, visioCit]);
      n++; if (prix || jauge || visioCit) gardes++;
    }
  } catch (err) { console.error('lot', i, (err as Error).message); }
}
console.log(`${n} événements lus, ${gardes} avec au moins une information d'accès, ${rejetes} citations refusées (absentes du texte).`);
await c.end();
