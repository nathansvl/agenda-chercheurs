// Raisons ajoutées par la recherche libre des sujets (02/12/2026, après P8-01), sorties de la page de l'agenda le 03/12/2026
// pour que le détail d'une fiche chargé au clic (src/pages/api/fiche/[id].astro) dise exactement la même chose que la liste.
// Un événement retenu par le classement parce que la recherche libre d'un sujet l'a trouvé n'avait aucune raison pour ce
// sujet : il reçoit la raison du sujet qui le trouve, avec la même recherche (sujetsRecherche). Copie, jamais l'objet trié.
import { rechercher } from './recherche';
import { sujetsRecherche } from './classement';
import { normaliser, pontsDuTexte, type Trie, type Raison, type Donnees } from './tri';
import type { Profil } from './profil';

export function avecRaisonsRecherche(donnees: Donnees, profil: Profil, evts: Trie[]): Trie[] {
  const ajouts = new Map<string, Raison[]>();
  const sansRaison = new Map(evts.filter(e => e.raisons.length === 0 && (e.choix || e.nonRetenu)).map(e => [e.id, e]));
  if (sansRaison.size && profil.mots.length) for (const mot of profil.mots) {
    const total = rechercher(donnees, profil, mot, {}, 200);
    for (const req of sujetsRecherche(mot, profil.discipline, total.length)) {
      for (const x of req === mot ? total : rechercher(donnees, profil, req, {}, 200)) {
        const e = sansRaison.get(x.id);
        if (!e || (ajouts.get(e.id) ?? []).some(r => r.libelle === mot)) continue;
        const dansTitre = (' ' + normaliser(e.titre) + ' ').includes(' ' + normaliser(req) + ' ');
        ajouts.set(e.id, [...(ajouts.get(e.id) ?? []), { genre: 'mot', libelle: mot, terme: req, ou: dansTitre ? 'titre' : 'resume' }]);
      }
    }
  }
  // E11 (passe C2) : les ponts cochés dont l'équivalent est dans le texte d'un événement de la liste entrent en raison
  // secondaire (aussi), à la suite des autres : la pastille du pont compte alors ce que la liste montre sur ce terme.
  if (donnees.ponts.length) for (const e of evts) {
    const deja = new Set([...e.raisons, ...(ajouts.get(e.id) ?? [])].filter(r => r.genre === 'pont').map(r => normaliser(r.libelle)));
    const pts = pontsDuTexte(donnees, e.id).filter(pt => !deja.has(normaliser(pt.equivalent)));
    if (pts.length) ajouts.set(e.id, [...(ajouts.get(e.id) ?? []), ...pts.map(pt => ({ genre: 'pont' as const, libelle: pt.equivalent, source: pt.mot_source, discipline: pt.discipline, aussi: true }))]);
  }
  return ajouts.size ? evts.map(e => ajouts.has(e.id) ? { ...e, raisons: [...e.raisons, ...ajouts.get(e.id)!] } : e) : evts;
}
