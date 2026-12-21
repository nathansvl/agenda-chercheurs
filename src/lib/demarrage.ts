// Préparation de l'agenda à la naissance de l'instance (21/12/2026, lenteur du premier /agenda ; ETAT-DE-L-ART.md,
// « Premier /agenda d'une instance neuve, 21/12 »).
//
// Mesuré en production le 21/12 (repères fins du journal) : une instance neuve passait 1,1 s à relire l'agenda préparé au
// build, 0,2 s à relire l'index de la recherche, puis remplissait ses mémoires au premier tri, et le visiteur attendait
// tout cela. Or l'instance existe souvent avant lui (45 s d'âge relevés sur une instance « neuve » : préchauffage de
// l'offre Pro, ou autre page) : la relecture part donc dès le chargement du code. L'entrée de la fonction charge le
// middleware à sa naissance (astro.config.mjs, extension « demarrage ») ; sans cela, il l'est à la première requête.
// Rien n'est lu dans la base ; une page qui arrive pendant la préparation l'attend (tri.ts, chargerDonnees).
// DEMARRAGE=off sur Vercel la coupe (comportement d'avant).
import { etatInstance } from './chaud';
import { dansEspace } from './espace';

// Mesuré en production le 21/12 (premier essai, travail lancé en fond) : l'instance préchauffée avait 40 s, mais la
// préparation n'a fini que 1,5 s après l'arrivée du visiteur. Vercel gèle l'instance entre deux invocations : rien ne tourne
// en fond avant la première requête. La préparation est donc attendue par le chargement de l'entrée elle-même (promesse
// rangée dans globalThis.__auxAguetsDemarrage, attendue par entry.mjs), qui se fait pendant le préchauffage.
export function demarrer() {
  if (etatInstance.demarrage || process.env.VERCEL !== '1' || process.env.DEMARRAGE === 'off') return;
  const t0 = performance.now();
  etatInstance.demarrage = { lance: Math.round(process.uptime() * 1000), fini: null };
  (globalThis as any).__auxAguetsDemarrage = (async () => {
    try {
      const [tri, rech] = await Promise.all([import('./tri'), import('./recherche')]);
      await dansEspace('chercheurs', async () => {
        await tri.preparerAuDemarrage();
        // Index de la recherche (raisons ajoutées par la recherche libre des sujets, dès la première page).
        const d = tri.donneesPreparees();
        if (d) await rech.prechaufferRecherche(d);
      });
      etatInstance.demarrage!.fini = Math.round(process.uptime() * 1000);
      console.log(`[demarrage] agenda prêt en ${Math.round(performance.now() - t0)} ms (instance de ${etatInstance.demarrage!.fini} ms)`);
    } catch (e) { console.warn('[demarrage] préparation laissée à la première page :', (e as Error).message); }
  })();
}
