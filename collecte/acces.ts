// Relève le prix, la jauge et la visio dans le texte de la source (Sonnet 5.5), puis ne garde une information
// que si sa citation figure MOT POUR MOT dans le texte : rien n'est déduit ni reformulé. Rôle role_collecte.
// Usage : npx tsx --env-file=.env.local collecte/acces.ts [--tout]
// 30/11/2026 (R03, R11, R23) : coût de chaque lot noté dans app.depenses_ia (poste « acces ») et plafond mensuel commun vérifié
// avant chaque lot ; un seul passage à la fois (verrou consultatif) ; un événement omis compte un essai, et n'est plus repayé
// après 3 essais.
// 30/11/2026 (C10) : un essai ne compte que si l'appel a abouti (réponse reçue). Une erreur de l'API (crédit épuisé, panne,
// surcharge, réseau) arrête le passage sans rien compter. Une réponse reçue mais illisible compte un essai à tout le lot.
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { prixCourt } from '../src/lib/lieux';
import { connexion, coutUsage, noter, reste, limiteConsole, avertirLimiteConsole } from './budget.mjs';

const MODELE = 'claude-sonnet-5-5';
const MAX_ESSAIS = 3;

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

const c = connexion();
await c.connect();
if (!(await c.query("select pg_try_advisory_lock(hashtext('aux-aguets:acces')) ok")).rows[0].ok) {
  console.log('Lecture des accès déjà en cours dans une autre tâche : rien à faire ici.');
  await c.end(); process.exit(0);
}
const ia = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const evts = (await c.query(`select id, titre, acces, texte_source from evenements
  where ${process.argv.includes('--tout') ? 'true' : `acces_lu_le is null and acces_essais < ${MAX_ESSAIS}`} and (texte_source <> '' or acces <> '') and oeuvre is null and coalesce(date_limite, date_fin, date_debut) >= current_date order by ajoute_le desc limit 400`)).rows;   // garde-fou de coût (30/11/2026) : 400 au plus par passage
let n = 0, gardes = 0, rejetes = 0, depense = 0, arret = false, panne = '';
for (let i = 0; i < evts.length; i += 8) {
  if ((await reste(c, 'acces')) <= 0) { arret = true; break; }
  const lot = evts.slice(i, i + 8);
  const faits = new Set<string>();
  try {
    const r = await ia.messages.parse({
      model: MODELE, max_tokens: 8000,
      output_config: { effort: 'low', format: zodOutputFormat(Schema) },
      messages: [{ role: 'user', content: `Pour chaque événement, relève dans SON texte, en recopiant la phrase EXACTE (mot pour mot, sans rien changer) :
- prix_citation : ce qui est dit du prix, de la gratuité, de l'entrée libre ou d'un tarif ; gratuit : oui, non, ou inconnu si rien n'est dit ;
- jauge_citation : ce qui est dit du nombre de places ou de participants (« dans la limite des places disponibles », « 40 places ») ;
- visio : oui si le texte dit que l'on peut suivre l'événement à distance (visioconférence, retransmission, en ligne, hybride, lien Zoom...), non s'il dit le contraire, inconnu sinon ; visio_citation : la phrase exacte.
Rien n'est déduit : sans phrase explicite, laisse la citation vide et mets « inconnu ». Garde exactement les "id".
${JSON.stringify(lot.map(e => ({ id: e.id, titre: e.titre, texte: (e.texte_source || e.acces).slice(0, 6000) })))}` }],
    });
    depense += await noter(c, 'acces', coutUsage(r.usage, MODELE));
    for (const x of r.parsed_output?.evenements ?? []) {
      const e = lot.find(y => y.id === x.id);
      if (!e || faits.has(e.id)) continue;
      faits.add(e.id);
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
  } catch (err) {
    if (err instanceof Anthropic.APIError) { panne = (err as Error).message; break; }   // C10 : rien n'est compté
    console.error('lot', i, (err as Error).message);
  }
  const oublies = lot.map(e => e.id).filter(id => !faits.has(id));
  if (oublies.length) await c.query('update evenements set acces_essais = acces_essais + 1 where id = any($1)', [oublies]);
}
console.log(`${n} événements lus, ${gardes} avec au moins une information d'accès, ${rejetes} citations refusées (absentes du texte), ${depense.toFixed(3)} $ dépensés.${arret ? ' Plafond mensuel atteint : arrêt, la suite au mois prochain.' : ''}`);
if (panne && limiteConsole(panne)) avertirLimiteConsole(panne);
else if (panne) { console.error(`Erreur de l'API : passage arrêté, aucun essai compté (${panne}).`); process.exitCode = 1; }
await c.end();
