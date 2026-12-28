// Réveil de l'instance (07/12/2026, lenteur de /agenda sur une instance neuve). Décision de Nathan : « réveil après le mail,
// puis on verra ». Une instance Vercel neuve passe 5 à 6 s à préparer l'agenda au premier /agenda (instantané, 10 000
// événements préparés, index de la recherche, tri) ; ce module fait ce travail d'avance, sans compte ni écriture :
// un profil fictif vide (aucune ligne dans la base ne lui appartient), lectures seules, rien n'est noté.
// Appelé par /api/reveil (fin du mail de la semaine, GitHub) et après chaque Vercel Cron (/api/cron/[tache]).
// Voir ETAT-DE-L-ART.md, section « Réveil de l'instance après le mail ».
import { randomUUID } from 'node:crypto';
import { etatInstance } from './chaud';
import type { Profil } from './profil';

/** Identité de l'instance : sert à mesurer, par /api/reveil?sonde=1, si deux appels tombent sur la même instance et combien
 *  de temps elle survit sans trafic. */
export const instance = { id: randomUUID().slice(0, 8), nee: Date.now(), reveils: 0 };

const PROFIL_FICTIF: Profil = {
  user_id: '00000000-0000-0000-0000-reveil000000', langue: 'fr', discipline: 'histoire', depart_libelle: '',
  depart_lat: null, depart_lon: null, transport: 'train', temps_max_min: 240, temps_exception_min: 360, curiosite: 50,
  types: ['colloque', 'journee_etude', 'seminaire', 'conference', 'appel', 'soutenance', 'atelier', 'ecole_ete', 'autre'],
  onboarding_fini: true, recevoir_mail: false, jour_mail: 1, format: 'les_deux',
  mots: [], eviter: [], suivies: [], evitees: [], labos: [], postes: [],
};

let enCours: Promise<Etat> | null = null;
export type Etat = { instance: string; age_s: number; pret_avant: boolean; pret: boolean; ms: number; reveils: number; profils?: number; ms_profils?: number; erreur?: string };

export const etat = (pretAvant: boolean, ms: number, erreur?: string): Etat => ({
  instance: instance.id, age_s: Math.round((Date.now() - instance.nee) / 1000), pret_avant: pretAvant,
  pret: etatInstance.agendaPret, ms: Math.round(ms), reveils: instance.reveils, ...(erreur ? { erreur } : {}),
});

/** Tri d'avance des personnes qui viennent de recevoir le mail de la semaine (envoi dans les 3 dernières heures), comme le
 *  ferait leur premier /agenda : sujets, correspondances, empreintes et classement gardés en mémoire de l'instance. Lecture
 *  seule (liste par role_suivi, tri par role_app sous l'identité de la personne, rien d'écrit), 40 personnes au plus.
 *  avecEssais : compte aussi les comptes d'essai (@exemple.org), pour vérifier le réveil en production. */
export async function trierDavance(avecEssais = false): Promise<{ n: number; ms: number }> {
  const t0 = performance.now();
  const [{ pool, commeUtilisateur }, tri, { lireProfil }, { espaceCourant }] = await Promise.all([import('./db'), import('./tri'), import('./profil'), import('./espace')]);
  // 28/12/2026 (audit F5) : role_suivi voit tous les espaces ; la liste ne prend que les envois de l'espace de la requête.
  const ids = (await pool('role_suivi').query(`select distinct e.user_id from app.envois e join auth."user" u on u.id = e.user_id
    where e.espace = $2 and e.envoye_le > now() - interval '3 hours' and ($1 or u.email not ilike '%@exemple.org') limit 40`, [avecEssais, espaceCourant()])).rows.map(r => r.user_id as string);
  let n = 0;
  for (const id of ids) {
    try {
      await commeUtilisateur(id, async c => {
        const p = await lireProfil(c, id); if (!p) return;
        const d = await tri.chargerDonnees(c, p);
        await tri.trier(c, p, {}, d); n++;
      });
    } catch (e) { console.error('[reveil] tri d\'avance :', (e as Error).message); }
  }
  return { n, ms: Math.round(performance.now() - t0) };
}

/** Prépare l'agenda comme le ferait le premier /agenda : événements, empreintes, jugements, traductions, tri d'un profil et
 *  index de la recherche. Sans effet (quelques millisecondes) si l'instance est déjà prête. Jamais d'exception. */
export function rechauffer(): Promise<Etat> {
  if (enCours) return enCours;
  const pretAvant = etatInstance.agendaPret;
  const t0 = performance.now();
  instance.reveils++;
  enCours = (async () => {
    try {
      if (pretAvant) return etat(true, performance.now() - t0);
      const [{ commeUtilisateur }, tri, { prechaufferRecherche }] = await Promise.all([import('./db'), import('./tri'), import('./recherche')]);
      const d = await commeUtilisateur(null, c => tri.chargerDonnees(c, PROFIL_FICTIF));
      // Un tri complet sur deux sujets courants : traductions, mémoires des correspondances et code du tri compilés.
      tri.classer(d, PROFIL_FICTIF, [tri.construireSujet('histoire'), tri.construireSujet('sociologie'), ...tri.domainesDe('histoire', [])]);
      await prechaufferRecherche(d);
      return etat(false, performance.now() - t0);
    } catch (e) {
      console.error('[reveil] préparation impossible :', (e as Error).message);
      return etat(pretAvant, performance.now() - t0, (e as Error).name);
    }
  })().finally(() => { enCours = null; });
  return enCours;
}
