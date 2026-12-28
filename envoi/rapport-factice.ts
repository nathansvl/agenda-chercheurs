// Données factices pour essayer le rapport d'usage sans la base (envoi/rapport-usage.ts --factice, travail/suivi/test_rapport.ts).
// Trois inscrits inventés (adresses en .invalid), un compte de test et Nathan, un jour d'usage, des erreurs et des temps.
import { calculerRapport, type Q, type Rapport } from '../src/lib/rapport-usage';

const H = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 6, h - 1, m)).toISOString();
export const DEPUIS = new Date(Date.UTC(2026, 11, 6, 5, 0)), JUSQUA = new Date(Date.UTC(2026, 11, 7, 5, 0));

export const LIGNES = {
  comptes: [
    { id: 'u1', email: 'alice@universite.invalid', inscrit_le: H(9), langue: 'fr', recevoir_mail: true, jour_mail: 1, depart_libelle: 'Lyon (Rhône)', discipline: 'Histoire', onboarding_fini: true, suivi_refuse: false, encart_profil: null, vu_agenda_le: H(18), labos: 1, postes: 1, sujets: 4, personnes: 2, abonnement: true, session_maj: H(18) },
    { id: 'u2', email: 'bruno@labo.invalid', inscrit_le: '2026-12-01T10:00:00Z', langue: 'en', recevoir_mail: true, jour_mail: 1, depart_libelle: '', discipline: '', onboarding_fini: true, suivi_refuse: false, encart_profil: null, vu_agenda_le: null, labos: 0, postes: 0, sujets: 0, personnes: 0, abonnement: false, session_maj: '2026-12-01T10:05:00Z' },
    { id: 'u3', email: 'chloe@cnrs.invalid', inscrit_le: '2026-12-02T10:00:00Z', langue: 'fr', recevoir_mail: false, jour_mail: 3, depart_libelle: 'Paris (Paris)', discipline: 'Sociologie', onboarding_fini: true, suivi_refuse: false, encart_profil: 'rempli', vu_agenda_le: H(11), labos: 1, postes: 1, sujets: 6, personnes: 0, abonnement: false, session_maj: H(11) },
    { id: 't1', email: 'essai1@exemple.org', inscrit_le: H(8), langue: 'fr', recevoir_mail: true, jour_mail: 1, depart_libelle: 'Lyon', discipline: 'Droit', onboarding_fini: true, suivi_refuse: false, encart_profil: null, vu_agenda_le: H(8), labos: 0, postes: 0, sujets: 3, personnes: 0, abonnement: false, session_maj: H(8) },
    { id: 'n', email: 'nathan.srvl@gmail.com', inscrit_le: '2026-11-30T00:41:00Z', langue: 'fr', recevoir_mail: true, jour_mail: 1, depart_libelle: 'Saint-Étienne (Loire)', discipline: 'Psychologie', onboarding_fini: true, suivi_refuse: false, encart_profil: null, vu_agenda_le: H(10), labos: 0, postes: 0, sujets: 2, personnes: 0, abonnement: false, session_maj: H(10) },
  ],
  usage: [
    { le: H(9, 1), user_id: 'u1', type: 'page', cible: '/agenda', page: '/agenda', valeur: { m: 'GET', s: 200, p: { bienvenue: '' } }, duree_ms: 640 },
    { le: H(9, 1), user_id: 'u1', type: 'vue', cible: '/agenda', page: '/agenda', valeur: { w: 'ord' }, duree_ms: null },
    { le: H(9, 2), user_id: 'u1', type: 'perf', cible: '/agenda', page: '/agenda', valeur: { ttfb: 600, dom: 1400, charge: 2100, lcp: 1800 }, duree_ms: null },
    { le: H(9, 3), user_id: 'u1', type: 'clic', cible: 'deplier', page: '/agenda', valeur: { ev: 'calenda-1' }, duree_ms: null },
    { le: H(9, 4), user_id: 'u1', type: 'clic', cible: 'valeur=interesse', page: '/agenda', valeur: { ev: 'calenda-1' }, duree_ms: null },
    { le: H(9, 5), user_id: 'u1', type: 'clic', cible: 'lien:/agenda?vue=calendrier', page: '/agenda', valeur: { z: 'nav' }, duree_ms: null },
    { le: H(9, 6), user_id: 'u1', type: 'page', cible: '/agenda', page: '/agenda', valeur: { m: 'GET', s: 200, p: { q: 'syndicalisme' }, i: { resultats: 0 } }, duree_ms: 900 },
    { le: H(9, 7), user_id: 'u1', type: 'reglage', cible: 'jour_mail', page: '', valeur: { jour_mail: { avant: 1, apres: 4 } }, duree_ms: null },
    { le: H(9, 9), user_id: 'u1', type: 'duree', cible: '/agenda', page: '/agenda', valeur: null, duree_ms: 420000 },
    { le: H(9, 10), user_id: 'u1', type: 'clic', cible: 'sortie:donate.stripe.com', page: '/soutenir', valeur: { ext: 1 }, duree_ms: null },
    { le: H(18), user_id: 'u1', type: 'clic_mail', cible: '/agenda', page: '/agenda', valeur: { m: 'GET', s: 200, p: { e: 'calenda-2', src: 'mail', lot: '2026-12-07' } }, duree_ms: 500 },
    { le: H(18, 2), user_id: 'u1', type: 'duree', cible: '/agenda', page: '/agenda', valeur: null, duree_ms: 60000 },
    { le: H(11), user_id: 'u3', type: 'reglage', cible: 'recevoir_mail', page: '/api/desabonner', valeur: { recevoir_mail: { avant: true, apres: false }, par: 'un-clic' }, duree_ms: null },
    { le: H(11, 1), user_id: 'u3', type: 'encart_profil', cible: 'rempli', page: '/agenda', valeur: { champs: ['labo', 'poste'] }, duree_ms: null },
    { le: H(10), user_id: 'n', type: 'vue', cible: '/agenda', page: '/agenda', valeur: {}, duree_ms: null },
    { le: H(8), user_id: 't1', type: 'vue', cible: '/agenda', page: '/agenda', valeur: {}, duree_ms: null },
    { le: H(12), user_id: null, type: 'vue', cible: '/', page: '/', valeur: { w: 'tel' }, duree_ms: null },
    { le: H(12, 1), user_id: null, type: 'perf', cible: '/', page: '/', valeur: { lcp: 3600, charge: 4200 }, duree_ms: null },
    { le: H(12, 2), user_id: null, type: 'perf', cible: '/', page: '/', valeur: { lcp: 3400, charge: 3900 }, duree_ms: null },
    { le: H(13), user_id: null, type: 'erreur_js', cible: "Cannot read properties of null (reading 'focus')", page: '/agenda', valeur: { f: '/avis.js', l: 412 }, duree_ms: null },
    { le: H(14), user_id: 'u1', type: 'erreur_serveur', cible: '/api/fiche/[id]', page: '/api/fiche/x', valeur: { m: 'GET', s: 500 }, duree_ms: 120 },
  ],
  avis: [{ user_id: 'u1', evenement_id: 'calenda-1', valeur: 'interesse', le: H(9, 4) }],
  envois: [{ user_id: 'u1', semaine: '2026-12-07', envoye_le: H(7), n: 6 }, { user_id: 'u2', semaine: '2026-12-07', envoye_le: null, n: 0 }],
  ouvertures: [{ lot: '2026-12-07', n: 1 }],
  envoisParLot: [{ lot: '2026-12-07', n: 1 }],
  retours: [{ user_id: 'u3', page: '/agenda', message: 'Il manque les séminaires de mon laboratoire.', cree_le: H(11, 5) }],
};

/** Q factice : répond selon la table nommée dans la requête. */
export const qFactice: Q = async (sql: string) => {
  if (sql.includes('from auth."user"')) return LIGNES.comptes;
  if (sql.includes('max(le) le from app.usage where user_id')) return [{ user_id: 'u1', le: H(18, 2) }, { user_id: 'u3', le: H(11, 1) }];
  if (sql.includes('min(le)')) return [{ le: '2026-12-06T00:00:00Z' }];
  if (sql.includes("type in ('clic', 'choix')")) return [{ k: '/agenda|deplier' }, { k: '/agenda|valeur=interesse' }];
  if (sql.includes("type in ('vue', 'page')")) return [{ page: '/' }, { page: '/agenda' }];
  if (sql.includes("type in ('erreur_js'")) return [];
  if (sql.includes('from app.usage')) return LIGNES.usage;
  if (sql.includes('from app.avis')) return LIGNES.avis;
  if (sql.includes('from app.gouts')) return [];
  if (sql.includes('from app.retours')) return LIGNES.retours;
  if (sql.includes('semaine::text lot')) return LIGNES.envoisParLot;
  if (sql.includes('from app.envois')) return LIGNES.envois;
  if (sql.includes('from app.ouvertures_mail')) return LIGNES.ouvertures;
  return [];
};

export const INVENTAIRE = { elements: [
  { page: '/agenda', nom: 'deplier' }, { page: '/agenda', nom: 'valeur=interesse' }, { page: '/agenda', nom: 'sens=plus' },
  { page: '/reglages', nom: 'reglage-suivi-usage' }, { page: '/sources', nom: 'lien:/sources' },
] };

export async function rapportFactice(): Promise<Rapport> {
  return calculerRapport(qFactice, { espace: 'chercheurs', depuis: DEPUIS, jusqua: JUSQUA, inventaire: INVENTAIRE });
}
