// Pose les étiquettes de tri (Sonnet 5.5) sur les événements qui n'en ont pas, par lots de 15. Rôle role_collecte.
// Usage : npx tsx --env-file=.env.local collecte/etiqueter.ts [--tout]
// 30/11/2026 (R03, R11, R23) :
//  - le coût de chaque lot est noté dans app.depenses_ia (poste « etiquetage ») et le plafond mensuel commun est vérifié avant
//    chaque lot (collecte/budget.mjs) ; l'appel est fait ici, et non plus par etiqueterEvenements de src/lib/ia.ts, parce
//    qu'il faut l'usage de la réponse pour connaître le coût ;
//  - un seul passage à la fois, quelle que soit la tâche qui le lance (verrou consultatif de la base) ;
//  - un événement que le modèle omet compte un essai ; après 3 essais il n'est plus repayé.
// 30/11/2026 (C10) : un essai ne compte que si l'appel a abouti (réponse reçue). Une erreur de l'API (crédit épuisé, panne,
// surcharge, réseau) arrête le passage sans rien compter : sinon trois passages en panne épuisaient pour de bon les essais.
// Une réponse reçue mais illisible compte un essai à tout le lot (le modèle a bien été payé et a échoué).
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { MODELE } from '../src/lib/ia';
import { normaliser } from '../src/lib/tri';
import { connexion, coutUsage, noter, reste, limiteConsole, avertirLimiteConsole } from './budget.mjs';

const MAX_ESSAIS = 3;
const EvenementsSchema = z.object({
  evenements: z.array(z.object({ id: z.string(), etiquettes: z.array(z.string()) })),
});

const c = connexion();
await c.connect();
if (!(await c.query("select pg_try_advisory_lock(hashtext('aux-aguets:etiqueter')) ok")).rows[0].ok) {
  console.log('Étiquetage déjà en cours dans une autre tâche : rien à faire ici.');
  await c.end(); process.exit(0);
}
const ia = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 120_000, maxRetries: 2 });
const tout = process.argv.includes('--tout');
// Les plus récents d'abord : un événement resté bloqué ne passe plus devant les nouveaux.
const evts = (await c.query(`select id, titre, resume, themes, disciplines from evenements
  where ${tout ? 'true' : `etiquete_le is null and etiquetage_essais < ${MAX_ESSAIS}`} and coalesce(date_limite, date_fin, date_debut) >= current_date
    and oeuvre is null   -- 062 : films, expositions et spectacles sont jugés par œuvre (juger.ts), jamais étiquetés un par un
  order by ajoute_le desc limit 400`)).rows;   // garde-fou de coût : 400 au plus par passage
let n = 0, depense = 0, arret = false, panne = '';
for (let i = 0; i < evts.length; i += 15) {
  if ((await reste(c, 'etiquetage')) <= 0) { arret = true; break; }
  const lot = evts.slice(i, i + 15);
  const faits = new Set<string>();
  try {
    const r = await ia.messages.parse({
      model: MODELE,
      max_tokens: 16000,
      output_config: { effort: 'low', format: zodOutputFormat(EvenementsSchema) },
      messages: [{
        role: 'user',
        content: `Voici des événements de recherche (titre, résumé, mots-clés de la source). Pour chacun, donne 8 à 20 étiquettes : les sujets précis réellement traités, chacun en français ET en anglais, plus les disciplines concernées. Seulement ce que le titre ou le résumé dit vraiment : aucune déduction hasardeuse, aucun thème qui n'y est pas. Expressions courtes en minuscules sauf noms propres. Garde exactement les "id".
${JSON.stringify(lot.map(e => ({ id: e.id, titre: e.titre, resume: String(e.resume ?? '').slice(0, 600), mots_cles: e.themes, disciplines: e.disciplines })))}`,
      }],
    });
    depense += await noter(c, 'etiquetage', coutUsage(r.usage, MODELE));
    for (const x of r.parsed_output?.evenements ?? []) {
      if (!lot.some(e => e.id === x.id) || faits.has(x.id)) continue;
      const etiq = [...new Set(x.etiquettes.map(normaliser).filter(y => y.length > 2))].slice(0, 30);
      await c.query('update evenements set etiquettes = $2, etiquete_le = now() where id = $1', [x.id, etiq]);
      faits.add(x.id); n++;
    }
  } catch (e) {
    if (e instanceof Anthropic.APIError) { panne = (e as Error).message; break; }   // C10 : rien n'est compté
    console.error('lot', i, (e as Error).message);
  }
  const oublies = lot.map(e => e.id).filter(id => !faits.has(id));
  if (oublies.length) await c.query('update evenements set etiquetage_essais = etiquetage_essais + 1 where id = any($1)', [oublies]);
}
console.log(`${n} événements étiquetés sur ${evts.length}, ${depense.toFixed(3)} $ dépensés.${arret ? ' Plafond mensuel atteint : arrêt, la suite au mois prochain.' : ''}`);
if (panne && limiteConsole(panne)) avertirLimiteConsole(panne);
else if (panne) { console.error(`Erreur de l'API : passage arrêté, aucun essai compté (${panne}).`); process.exitCode = 1; }
await c.end();
