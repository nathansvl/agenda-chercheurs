// Rapport d'usage (07/12/2026) : un seul calcul pour le mail du matin à Nathan (envoi/rapport-usage.ts), la page
// /admin/usage et le résumé texte pour un agent (travail/usage.ts). Lit avec role_suivi (lecture seule, 043).
// 28/12/2026 (principe de Nathan : chaque version est une instance à part, ses données ne se mêlent jamais à celles d'une
// autre) : tout le calcul porte sur UN espace, celui que l'appelant donne (l'espace courant : domaine de la requête, ou
// variable ESPACE d'une tâche). role_suivi voit tous les espaces (049) : chaque requête filtre donc elle-même sur espace.
// Un compte appartient à l'espace où il a un profil ou une trace d'usage.
// Comptes de test (@exemple.org, pas*, *qa*) et compte de Nathan mis à part ; lignes écrites par un serveur local (local=1)
// écartées. Rien de ces données ne part chez une IA.

import { rangsParSemaine, lignesRangs, type SemaineRangs } from './rapport-rangs';

export type Q = (sql: string, params?: unknown[]) => Promise<any[]>;
export const ADMIN = (process.env.ADMIN_EMAIL ?? 'nathan.srvl@gmail.com').toLowerCase();
export const estTest = (email: string) => /@(exemple|example)[.](org|com|fr)$/i.test(email) || /^pas/i.test(email) || /qa/i.test(email.split('@')[0]);
export const genre = (email: string): 'reel' | 'test' | 'nathan' => email.toLowerCase() === ADMIN ? 'nathan' : estTest(email) ? 'test' : 'reel';

const PAUSE_VISITE = 30 * 60_000;
const ACTIONS: Record<string, string> = {
  'valeur=interesse': 'enregistrer', 'valeur=pas_pour_moi': 'masquer', 'sens=plus': 'plus comme ça', 'sens=moins': 'pas pour moi',
  'deplier': 'déplier une fiche', 'bouton-page': 'page de l’événement',
};
const fmtParis = (d: Date | string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) =>
  d ? new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', ...opts }).format(new Date(d)) : '';
export const jourParis = (d: Date = new Date()) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const duree = (ms: number) => ms < 60_000 ? `${Math.round(ms / 1000)} s` : ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : `${Math.floor(ms / 3_600_000)} h ${String(Math.round((ms % 3_600_000) / 60_000)).padStart(2, '0')}`;
const sec = (ms: number) => (ms / 1000).toFixed(1).replace('.', ',') + ' s';
const mesures = (n: number) => `${n} mesure${n > 1 ? 's' : ''}`;
const quantile = (xs: number[], q: number) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * (s.length - 1) + 0.5))]; };

export type Inscrit = {
  id: string; email: string; genre: 'reel' | 'test' | 'nathan'; inscrit_le: string; langue: string; recevoir_mail: boolean; jour_mail: number;
  depart: string; sujets: number; domaines: string; personnes: number; labos: number; postes: number; accueil_fini: boolean; suivi_refuse: boolean;
  encart: string | null; vu_agenda_le: string | null; derniere_activite: string | null;
  visites: number; temps_actif_ms: number; pages: Record<string, number>; actions: Record<string, number>; reglages: { le: string; quoi: string }[];
  recherches: { q: string; n: number | null }[]; avis: number; gouts: number; retours: { le: string; message: string }[]; abonnement: boolean; calendrier_lu: number;
  mails: { semaine: string; envoye: boolean; n: number }[]; clics_mail: number; echecs_mail: number; dons: number; sorties: number;
  signes: string[]; fil: { le: string; type: string; cible: string; detail: string }[];
};
export type Rapport = {
  depuis: string; jusqua: string; genere_le: string;
  totaux: { reels: number; tests: number; nouveaux_reels: number; actifs_reels: number; anonymes_pages: number; anonymes_vues: Record<string, number> };
  inscrits: Inscrit[];
  erreurs: { type: string; cible: string; n: number; nouvelle: boolean; detail: string }[];
  lentes: { page: string; n: number; mediane: number; p90: number; mesure: string }[];
  mails: { envoyes: number; echecs: number; rien_de_neuf: number; ouvertures: { lot: string; n: number; envoyes: number }[]; clics: number; desinscriptions: number; jours_changes: number };
  jamais: { pages: string[]; boutons: { page: string; nom: string }[]; debut_suivi: string | null };
  a_regarder: string[];
  activite_reelle: boolean; grave: boolean;
  /** K16 C (28/12/2026) : rang des gestes et profondeur parcourue, par semaine (rapport-rangs.ts). */
  rangs: SemaineRangs[];
};

type Inventaire = { genere_le?: string; elements: { page: string; nom: string; libelle?: string }[] };

/** Paramètres d'état de l'agenda (public/suivi.js, PARAMS) : « -carte » dans un nom de lien dit seulement que la page
 *  était ouverte avec ?carte=1 au moment du clic, pas que c'est un autre bouton. */
const ETATS = ['vue', 'ordre', 'loin', 'carte', 'ecartes', 'enregistres', 'format', 'gratuit', 'tout', 'completer'];
/** Forme canonique d'un nom de bouton ou de lien (28/12/2026) : l'inventaire (travail/suivi/inventaire.py) relevait chaque
 *  page dans plusieurs états (/agenda?carte=1, ?ecartes=1, ?enregistres=1, ?vue=calendrier) et public/suivi.js ajoutait aux
 *  liens les états qu'ils quittent (« lien:/sources?-carte ») : un même lien du pied de page comptait quatre ou cinq fois.
 *  Les marques d'état quitté (« -carte ») sont retirées ; les paramètres qu'un lien pose (« ?vue=liste ») restent. Accepte
 *  aussi une clé « page|nom ». */
export function canonique(nom: string): string {
  const i = nom.indexOf('?');
  if (i < 0) return nom;
  const j = nom.indexOf('#', i);
  const fin = j < 0 ? '' : nom.slice(j);
  const garde = nom.slice(i + 1, j < 0 ? undefined : j).split('&').filter(x => x && !ETATS.some(k => x === '-' + k));
  return nom.slice(0, i) + (garde.length ? '?' + garde.join('&') : '') + fin;
}
/** Jour d'une colonne date au format AAAA-MM-JJ. node-postgres la rend en objet Date à minuit HEURE LOCALE du processus
 *  (UTC sur Vercel, Paris sur le PC) : on lit donc ses champs locaux, jamais toISOString (veille du jour à Paris). */
const jourDeSemaine = (d: unknown) => d instanceof Date
  ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : String(d ?? '').slice(0, 10);
/** « lundi 7 décembre » pour un jour AAAA-MM-JJ (date de calendrier, sans fuseau à appliquer). */
const jourEnClair = (j: string) => /^\d{4}-\d{2}-\d{2}$/.test(j) ? new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(j + 'T00:00:00Z')) : j;

/** Calcule le rapport entre deux instants. inventaire : liste des boutons et liens relevés (src/data/suivi-inventaire.json). */
export async function calculerRapport(q: Q, o: { espace: string; depuis: Date; jusqua?: Date; inventaire?: Inventaire; detailTests?: boolean }): Promise<Rapport> {
  const depuis = o.depuis, jusqua = o.jusqua ?? new Date(), E = o.espace;
  const P = [depuis, jusqua, E];
  const comptes = await q(`select u.id, u.email, u."createdAt" inscrit_le, p.langue, p.recevoir_mail, p.jour_mail, p.depart_libelle, p.discipline, p.onboarding_fini,
      p.suivi_refuse, p.encart_profil, p.vu_agenda_le, jsonb_array_length(coalesce(p.labos, '[]'::jsonb)) labos, coalesce(array_length(p.postes, 1), 0) postes,
      (select count(*)::int from app.mots_cles k where k.user_id = u.id and k.liste = 'privilegier' and k.espace = $1) sujets,
      (select count(*)::int from app.personnes n where n.user_id = u.id and n.sens = 'suivre' and n.espace = $1) personnes,
      exists (select 1 from app.jetons_agenda j where j.user_id = u.id and j.espace = $1) abonnement,
      (select max(s."updatedAt") from auth.session s where s."userId" = u.id) session_maj
    from auth."user" u left join app.profils p on p.user_id = u.id and p.espace = $1
    where p.user_id is not null or exists (select 1 from app.usage x where x.user_id = u.id and x.espace = $1)
    order by u."createdAt"`, [E]);
  const parId = new Map<string, any>(comptes.map(c => [c.id, c]));
  const g = (id: string | null) => id && parId.has(id) ? genre(parId.get(id).email) : null;
  const usage = await q(`select le, user_id, type, cible, page, valeur, duree_ms from app.usage where le >= $1 and le < $2 and espace = $3 and coalesce(valeur->>'local', '') <> '1' order by le limit 50000`, P);
  const derniere = new Map<string, string>((await q(`select user_id, max(le) le from app.usage where user_id is not null and espace = $1 and coalesce(valeur->>'local', '') <> '1' group by user_id`, [E])).map(r => [r.user_id, r.le]));
  const avis = await q(`select user_id, evenement_id, valeur, le from app.avis where le >= $1 and le < $2 and espace = $3`, P);
  const gouts = await q(`select user_id, evenement_id, sens, le from app.gouts where le >= $1 and le < $2 and espace = $3`, P);
  const retours = await q(`select user_id, page, message, cree_le from app.retours where cree_le >= $1 and cree_le < $2 and espace = $3`, P);
  const envois = await q(`select user_id, semaine, envoye_le, coalesce(array_length(evenements, 1), 0) n from app.envois where coalesce(envoye_le, semaine::timestamptz + interval '6 hours') >= $1 and coalesce(envoye_le, semaine::timestamptz + interval '6 hours') < $2 and espace = $3`, P);
  // app.ouvertures_mail n'a pas d'espace (043) : un lot ne compte que s'il est un envoi de cet espace (envoisParLot, plus bas).
  const ouvertures = await q(`select lot, sum(n)::int n from app.ouvertures_mail where jour >= ($1::timestamptz at time zone 'Europe/Paris')::date - 7 group by lot order by lot`, [depuis]);
  const envoisParLot = new Map<string, number>((await q(`select semaine::text lot, count(*)::int n from app.envois where envoye_le is not null and espace = $2 and semaine >= ($1::timestamptz)::date - 14 group by semaine`, [depuis, E])).map(r => [r.lot, r.n]));
  const erreursAvant = new Set((await q(`select distinct type || '|' || cible k from app.usage where le < $1 and espace = $2 and type in ('erreur_js', 'erreur_serveur', 'base_indisponible') and coalesce(valeur->>'local', '') <> '1'`, [depuis, E])).map(r => r.k));
  const debutSuivi = (await q(`select min(le) le from app.usage where espace = $1 and coalesce(valeur->>'local', '') <> '1'`, [E]))[0]?.le ?? null;
  const cliquesTout = new Set((await q(`select distinct page || '|' || cible k from app.usage where type in ('clic', 'choix') and espace = $1 and coalesce(valeur->>'local', '') <> '1'
    union select distinct 'mail|' || case when valeur->'p' ? 'completer' then 'completer' when valeur->'p' ? 'e' then 'fiche' else page end from app.usage where type = 'clic_mail' and espace = $1 and coalesce(valeur->>'local', '') <> '1'`, [E])).map(r => canonique(r.k)));
  const pagesVues = new Set((await q(`select distinct page from app.usage where type in ('vue', 'page') and espace = $1 and coalesce(valeur->>'local', '') <> '1'`, [E])).map(r => r.page));

  // Fiche de chaque inscrit.
  const inscrits: Inscrit[] = comptes.map(c => ({
    id: c.id, email: c.email, genre: genre(c.email), inscrit_le: c.inscrit_le, langue: c.langue ?? '', recevoir_mail: !!c.recevoir_mail, jour_mail: c.jour_mail ?? 1,
    depart: c.depart_libelle ?? '', sujets: c.sujets, domaines: c.discipline ?? '', personnes: c.personnes, labos: c.labos ?? 0, postes: c.postes ?? 0,
    accueil_fini: !!c.onboarding_fini, suivi_refuse: !!c.suivi_refuse, encart: c.encart_profil ?? null, vu_agenda_le: c.vu_agenda_le,
    derniere_activite: [derniere.get(c.id), c.session_maj, c.vu_agenda_le].filter(Boolean).sort().pop() ?? null,
    visites: 0, temps_actif_ms: 0, pages: {}, actions: {}, reglages: [], recherches: [], avis: 0, gouts: 0, retours: [], abonnement: !!c.abonnement, calendrier_lu: 0,
    mails: [], clics_mail: 0, echecs_mail: 0, dons: 0, sorties: 0, signes: [], fil: [],
  }));
  const fiche = new Map(inscrits.map(i => [i.id, i]));
  const dernierVu = new Map<string, number>();
  const anonymesVues: Record<string, number> = {};
  let anonymesPages = 0;
  for (const u of usage) {
    const v = u.valeur ?? {};
    if (!u.user_id) {
      if (u.type === 'vue') { anonymesPages++; anonymesVues[u.page] = (anonymesVues[u.page] ?? 0) + 1; }
      continue;
    }
    const i = fiche.get(u.user_id); if (!i) continue;
    const t = new Date(u.le).getTime();
    if (['vue', 'page', 'clic', 'choix', 'recherche', 'duree', 'clic_mail'].includes(u.type)) {
      const avant = dernierVu.get(u.user_id);
      if (avant == null || t - avant > PAUSE_VISITE) i.visites++;
      dernierVu.set(u.user_id, t);
    }
    let detail = '';
    if (u.type === 'vue' || u.type === 'page') { if (u.type === 'vue' || !i.pages[u.page]) i.pages[u.page] = (i.pages[u.page] ?? 0) + 1; detail = v.p ? Object.entries(v.p).map(([k, x]) => `${k}=${x}`).join(' ') : ''; }
    else if (u.type === 'duree') i.temps_actif_ms += u.duree_ms ?? 0;
    else if (u.type === 'clic' || u.type === 'choix') {
      const nom = ACTIONS[u.cible] ?? u.cible;
      i.actions[nom] = (i.actions[nom] ?? 0) + 1;
      if (/stripe|soutenir|don/i.test(u.cible)) i.dons++;
      if (v.ext || /^sortie:|bouton-page/.test(u.cible)) i.sorties++;
      detail = [v.ev && `fiche ${v.ev}`, v.z && `zone ${v.z}`, v.coche != null && (v.coche ? 'coché' : 'décoché'), v.valeur && `= ${v.valeur}`].filter(Boolean).join(', ');
    }
    else if (u.type === 'recherche') { i.recherches.push({ q: v.q ?? '', n: null }); detail = v.q ?? ''; }
    else if (u.type === 'reglage') { const quoi = resumerReglage(v); i.reglages.push({ le: u.le, quoi }); detail = quoi; }
    else if (u.type === 'clic_mail') { i.clics_mail++; detail = v.p?.e ? `fiche ${v.p.e}` : u.page; }
    else if (u.type === 'calendrier_lu') i.calendrier_lu++;
    else if (u.type === 'mail_echec') { i.echecs_mail++; detail = v.message ?? ''; }
    else if (u.type === 'encart_profil') detail = u.cible + (v.champs ? ` (${v.champs.join(', ')})` : '');
    if (u.type === 'page' && v.i?.resultats != null && v.p?.q) i.recherches.push({ q: v.p.q, n: v.i.resultats });
    if (u.type !== 'duree' && u.type !== 'perf' && u.type !== 'requete' && u.type !== 'calendrier_lu') i.fil.push({ le: u.le, type: u.type, cible: u.cible, detail });
  }
  for (const a of avis) { const i = fiche.get(a.user_id); if (i) { i.avis++; i.fil.push({ le: a.le, type: 'avis', cible: a.valeur, detail: a.evenement_id }); } }
  for (const a of gouts) { const i = fiche.get(a.user_id); if (i) { i.gouts++; i.fil.push({ le: a.le, type: 'gout', cible: a.sens, detail: a.evenement_id }); } }
  for (const r of retours) { const i = fiche.get(r.user_id); if (i) { i.retours.push({ le: r.cree_le, message: String(r.message).slice(0, 300) }); i.fil.push({ le: r.cree_le, type: 'retour', cible: r.page, detail: String(r.message).slice(0, 120) }); } }
  // 28/12/2026 : la semaine (colonne date) arrive en objet Date : String() donnait « Mon Dec 07 2026… » ; jour de Paris,
  // au format AAAA-MM-JJ, et envois rangés par semaine (ils arrivaient dans l'ordre de la base).
  for (const e of envois) { const i = fiche.get(e.user_id); if (i) i.mails.push({ semaine: jourDeSemaine(e.semaine), envoye: !!e.envoye_le, n: e.n }); }
  for (const i of inscrits) i.mails.sort((a, b) => a.semaine.localeCompare(b.semaine));
  for (const i of inscrits) {
    i.fil.sort((a, b) => String(a.le).localeCompare(String(b.le)));
    // Recherches : garder celles qui ont un nombre de résultats (vu par le serveur), sinon le terme seul ; sans doublon.
    const vusQ = new Map<string, { q: string; n: number | null }>();
    for (const r of i.recherches) { const k = r.q.toLowerCase(); const x = vusQ.get(k); if (!x || (x.n == null && r.n != null)) vusQ.set(k, r); }
    i.recherches = [...vusQ.values()];
    // Signes d'abandon ou de profil incomplet.
    const jourInscription = jourParis(new Date(i.inscrit_le));
    const revenu = i.derniere_activite && jourParis(new Date(i.derniere_activite)) !== jourInscription;
    if (!i.accueil_fini) i.signes.push('accueil non fini');
    if (!revenu && Date.now() - new Date(i.inscrit_le).getTime() > 36 * 3600_000) i.signes.push('jamais revenu après le jour de l’inscription');
    if (!i.sujets && !i.domaines) i.signes.push('aucun sujet ni domaine');
    else if (!i.sujets) i.signes.push('aucun sujet');
    if (!i.depart) i.signes.push('sans point de départ');
    if (!i.labos || !i.postes) i.signes.push(`sans ${[!i.labos && 'laboratoire', !i.postes && 'poste'].filter(Boolean).join(' ni ')}`);
    if (!i.recevoir_mail) i.signes.push('désinscrit du mail');
    if (i.suivi_refuse) i.signes.push('opposé au suivi d’usage');
  }

  // Erreurs du créneau, regroupées (même type, même message ou même route).
  const errs = new Map<string, { type: string; cible: string; n: number; detail: string }>();
  for (const u of usage) {
    if (!['erreur_js', 'erreur_serveur', 'base_indisponible', 'mail_echec'].includes(u.type)) continue;
    const k = u.type + '|' + u.cible;
    const x = errs.get(k) ?? { type: u.type, cible: u.cible, n: 0, detail: '' };
    x.n++; if (!x.detail) x.detail = [u.page, u.valeur?.message, u.valeur?.f && `${u.valeur.f}:${u.valeur.l ?? ''}`, u.valeur?.s && `code ${u.valeur.s}`].filter(Boolean).join(' ; ').slice(0, 200);
    errs.set(k, x);
  }
  const erreurs = [...errs.values()].map(x => ({ ...x, nouvelle: !erreursAvant.has(x.type + '|' + x.cible) })).sort((a, b) => Number(b.nouvelle) - Number(a.nouvelle) || b.n - a.n);

  // Temps : vus par la personne (LCP, page chargée) et côté serveur (premier octet), par page.
  const parPage = new Map<string, { lcp: number[]; charge: number[]; serveur: number[] }>();
  const cle = (p: string) => p.replace(/\/[^/]*\d[^/]*/g, '/*');
  // 28/12/2026 : les comptes de test (passes, mesures d'un agent en production) ne comptent pas dans les temps.
  for (const u of usage) {
    if (u.user_id && g(u.user_id) === 'test') continue;
    const x = parPage.get(cle(u.page)) ?? { lcp: [], charge: [], serveur: [] };
    if (u.type === 'perf') { if (u.valeur?.lcp) x.lcp.push(u.valeur.lcp); if (u.valeur?.charge) x.charge.push(u.valeur.charge); }
    else if ((u.type === 'page' || u.type === 'requete') && u.duree_ms != null) x.serveur.push(u.duree_ms);
    parPage.set(cle(u.page), x);
  }
  const lentes: Rapport['lentes'] = [];
  for (const [page, x] of parPage) {
    for (const [mesure, liste] of [['affichage (LCP)', x.lcp], ['chargement complet', x.charge], ['serveur', x.serveur]] as const) {
      if (!liste.length) continue;
      lentes.push({ page, n: liste.length, mediane: Math.round(quantile(liste, 0.5)), p90: Math.round(quantile(liste, 0.9)), mesure });
    }
  }
  lentes.sort((a, b) => b.p90 - a.p90);

  // Mails de la semaine envoyés dans le créneau (vrais inscrits seulement), ouvertures globales, clics, désinscriptions.
  const reelsIds = new Set(inscrits.filter(i => i.genre === 'reel').map(i => i.id));
  const envoisReels = envois.filter(e => reelsIds.has(e.user_id));
  const reglagesReels = usage.filter(u => u.type === 'reglage' && reelsIds.has(u.user_id));
  const mails = {
    envoyes: envoisReels.filter(e => e.envoye_le).length,
    echecs: usage.filter(u => u.type === 'mail_echec' && reelsIds.has(u.user_id)).length,
    rien_de_neuf: envoisReels.filter(e => !e.envoye_le).length,
    ouvertures: ouvertures.map(o => ({ lot: o.lot, n: o.n, envoyes: envoisParLot.get(o.lot) ?? 0 })),
    clics: usage.filter(u => u.type === 'clic_mail' && reelsIds.has(u.user_id)).length,
    desinscriptions: reglagesReels.filter(u => u.valeur?.recevoir_mail?.apres === false || u.valeur?.par === 'un-clic').length,
    jours_changes: reglagesReels.filter(u => u.valeur?.jour_mail).length,
  };

  // Pages et boutons jamais utilisés depuis le début du suivi (inventaire relevé par travail/suivi/inventaire.py).
  // 28/12/2026 : noms ramenés à leur forme canonique (voir canonique) et inventaire dédoublonné après coup.
  const inv = [...new Map((o.inventaire?.elements ?? []).map(e => ({ ...e, nom: canonique(e.nom) })).map(e => [e.page + '|' + e.nom, e])).values()];
  const jamais = {
    pages: [...new Set(inv.map(e => e.page))].filter(p => !pagesVues.has(p)),
    boutons: inv.filter(e => !cliquesTout.has(e.page + '|' + e.nom)),
    debut_suivi: debutSuivi,
  };

  // À regarder : règles simples, dites en clair.
  const a: string[] = [];
  for (const i of inscrits.filter(x => x.genre === 'reel')) {
    if (!i.sujets && !i.domaines) a.push(`${i.email} n'a ni sujet ni domaine : son agenda et son mail sont vides.`);
    else if (!i.sujets) a.push(`${i.email} n'a aucun sujet (domaine seul : « ${i.domaines.slice(0, 60)} ») : agenda très large ou vide.`);
    if (!i.depart && (i.sujets || i.domaines)) a.push(`${i.email} n'a pas de point de départ : aucun temps de trajet n'est calculé.`);
    if (i.retours.length) a.push(`${i.email} a écrit ${i.retours.length === 1 ? 'un retour' : `${i.retours.length} retours`} : à lire et à traiter.`);
    if (i.echecs_mail) a.push(`Le mail de la semaine n'a pas pu partir pour ${i.email} (${i.echecs_mail} échec).`);
    if (i.recherches.some(r => r.n === 0)) a.push(`${i.email} a cherché sans résultat : ${i.recherches.filter(r => r.n === 0).map(r => `« ${r.q} »`).join(', ')}.`);
  }
  for (const e of erreurs) {
    if (e.type === 'erreur_serveur' && e.n >= 1) a.push(`Erreur serveur sur ${e.cible} (${e.n} fois)${e.nouvelle ? ', nouvelle' : ''}.`);
    else if (e.type === 'base_indisponible' && e.n >= 2) a.push(`Base indisponible ${e.n} fois (${e.cible}).`);
    else if (e.type === 'erreur_js' && (e.n >= 3 || e.nouvelle)) a.push(`Erreur JavaScript « ${e.cible} » (${e.n} fois${e.nouvelle ? ', nouvelle' : ''}).`);
  }
  for (const l of lentes) if (l.mesure !== 'serveur' && l.mediane > 3000 && l.n >= 2) a.push(`${l.page} lente : ${l.mesure} médiane ${sec(l.mediane)} (${mesures(l.n)}).`);
  for (const l of lentes) if (l.mesure === 'serveur' && l.p90 > 3000 && l.n >= 3) a.push(`${l.page} : réponse du serveur à plus de 3 s pour 1 sur 10 (90e centile ${sec(l.p90)}).`);

  const reels = inscrits.filter(i => i.genre === 'reel');
  const nouveaux = reels.filter(i => new Date(i.inscrit_le) >= depuis && new Date(i.inscrit_le) < jusqua);
  const actifs = reels.filter(i => i.fil.length || i.mails.length || i.calendrier_lu);
  const grave = erreurs.some(e => (e.type === 'erreur_serveur' && e.n >= 5) || (e.type === 'base_indisponible' && e.n >= 3) || (e.type === 'erreur_js' && e.n >= 10));
  return {
    depuis: depuis.toISOString(), jusqua: jusqua.toISOString(), genere_le: new Date().toISOString(),
    totaux: { reels: reels.length, tests: inscrits.filter(i => i.genre === 'test').length, nouveaux_reels: nouveaux.length, actifs_reels: actifs.length, anonymes_pages: anonymesPages, anonymes_vues: anonymesVues },
    inscrits: o.detailTests ? inscrits : inscrits.filter(i => i.genre !== 'test'),
    erreurs, lentes, mails, jamais, a_regarder: a,
    rangs: rangsParSemaine(usage, id => o.detailTests ? g(id) !== 'nathan' && g(id) !== null : g(id) === 'reel'),
    activite_reelle: nouveaux.length > 0 || actifs.length > 0, grave,
  };
}

function resumerReglage(v: any): string {
  const nomsJours = ['', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
  const p: string[] = [];
  for (const [k, x] of Object.entries<any>(v ?? {})) {
    if (k === 'local' || k === 'par') continue;
    if (k === 'jour_mail') p.push(`jour du mail : ${nomsJours[x.avant] ?? x.avant} → ${nomsJours[x.apres] ?? x.apres}`);
    else if (k === 'recevoir_mail') p.push(x.apres ? 'réabonné au mail' : `désinscrit du mail${v.par === 'un-clic' ? ' (un clic depuis le mail)' : ''}`);
    else if (x && (x.plus || x.moins)) p.push(`${k} ${x.plus?.length ? '+ ' + x.plus.join(', ') : ''}${x.moins?.length ? ' − ' + x.moins.join(', ') : ''}`.trim());
    else if (x && 'avant' in x) p.push(`${k} : ${x.avant ?? '∅'} → ${x.apres ?? '∅'}`);
  }
  return p.join(' ; ').slice(0, 300);
}

// ---------- Rendu ----------
const echap = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const L = String.fromCharCode(10);

/** Sections du rapport, chacune une liste de lignes ; « nouveautes » : seulement ce qui a changé depuis le rapport précédent. */
export function sections(r: Rapport, o: { nouveautes?: boolean } = {}) {
  const reels = r.inscrits.filter(i => i.genre === 'reel');
  const actifs = reels.filter(i => i.fil.length || i.mails.length || i.calendrier_lu);
  const S: { titre: string; lignes: string[] }[] = [];
  if (r.a_regarder.length) S.push({ titre: 'À regarder', lignes: r.a_regarder });
  const nouveaux = reels.filter(i => new Date(i.inscrit_le) >= new Date(r.depuis));
  S.push({ titre: 'Inscrits', lignes: [
    `${nouveaux.length} ${nouveaux.length > 1 ? 'nouveaux inscrits réels' : 'nouvel inscrit réel'}${nouveaux.length ? ' : ' + nouveaux.map(i => i.email).join(', ') : ''}. ${r.totaux.reels} inscrits réels en tout (hors tests et hors toi).`,
    r.totaux.anonymes_pages ? `Visiteurs sans compte : ${r.totaux.anonymes_pages} page${r.totaux.anonymes_pages > 1 ? 's' : ''} vue${r.totaux.anonymes_pages > 1 ? 's' : ''} (${Object.entries(r.totaux.anonymes_vues).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([p, n]) => `${p} ${n}`).join(', ')}).` : '',
  ].filter(Boolean) });
  const aMontrer = o.nouveautes ? reels.filter(i => actifs.includes(i) || nouveaux.includes(i)) : reels;
  for (const i of aMontrer) {
    const l: string[] = [];
    l.push(`Inscription le ${fmtParis(i.inscrit_le, { day: '2-digit', month: '2-digit' })}${i.langue && i.langue !== 'fr' ? `, interface ${i.langue}` : ''} ; ${i.sujets} sujet${i.sujets > 1 ? 's' : ''}, ${i.personnes} personne${i.personnes > 1 ? 's' : ''} suivie${i.personnes > 1 ? 's' : ''}, ${i.depart ? `départ ${i.depart}` : 'sans départ'}.`);
    if (i.visites || i.temps_actif_ms) l.push(`${i.visites} visite${i.visites > 1 ? 's' : ''}, ${duree(i.temps_actif_ms)} actives ; pages : ${Object.entries(i.pages).map(([p, n]) => `${p} ${n}`).join(', ') || 'aucune'}.`);
    const acts = Object.entries(i.actions).sort((a, b) => b[1] - a[1]);
    if (acts.length) l.push(`Actions : ${acts.slice(0, 12).map(([a, n]) => `${a} ${n}`).join(', ')}${acts.length > 12 ? '…' : ''}.`);
    if (i.recherches.length) l.push(`Recherches : ${i.recherches.map(x => `« ${x.q} »${x.n != null ? ` (${x.n})` : ''}`).join(', ')}.`);
    if (i.avis || i.gouts) l.push(`Avis : ${i.avis} (enregistrer ou masquer), goûts : ${i.gouts}.`);
    for (const x of i.reglages) l.push(`Réglage ${fmtParis(x.le)} : ${x.quoi}.`);
    for (const x of i.retours) l.push(`Retour ${fmtParis(x.le)} : « ${x.message} »`);
    if (i.mails.length) l.push(`Mail de la semaine : ${i.mails.map(m => m.envoye ? `envoyé le ${jourEnClair(m.semaine)} (${m.n} événements)` : `rien de neuf le ${jourEnClair(m.semaine)}, pas de mail`).join(' ; ')}${i.clics_mail ? `, ${i.clics_mail} clic${i.clics_mail > 1 ? 's' : ''} depuis le mail` : ''}.`);
    else if (i.clics_mail) l.push(`${i.clics_mail} clic${i.clics_mail > 1 ? 's' : ''} depuis un mail.`);
    if (i.calendrier_lu) l.push(`Abonnement au calendrier relu ${i.calendrier_lu} fois par son logiciel d'agenda.`);
    if (i.dons) l.push(`Clic vers le don : ${i.dons}.`);
    if (i.signes.length) l.push(`Signes : ${i.signes.join(', ')}.`);
    S.push({ titre: i.email, lignes: l });
  }
  const m = r.mails;
  const ouv = m.ouvertures.filter(x => x.envoyes);
  S.push({ titre: 'Mails', lignes: [
    `${m.envoyes} mail${m.envoyes > 1 ? 's' : ''} de la semaine envoyé${m.envoyes > 1 ? 's' : ''} aux inscrits réels, ${m.echecs} échec${m.echecs > 1 ? 's' : ''}, ${m.rien_de_neuf} passage${m.rien_de_neuf > 1 ? 's' : ''} sans nouveauté (pas de mail).`,
    ouv.length ? `Ouvertures (globales, sans nom) : ${ouv.map(x => `envoi du ${jourEnClair(x.lot)} : ${x.n} pour ${x.envoyes} mails`).join(' ; ')}. Indicatif : Apple Mail précharge les images, d'autres les bloquent.` : 'Ouvertures : aucune mesurée sur les envois récents.',
    `${m.clics} clic${m.clics > 1 ? 's' : ''} depuis le mail, ${m.desinscriptions} désinscription${m.desinscriptions > 1 ? 's' : ''}, ${m.jours_changes} changement${m.jours_changes > 1 ? 's' : ''} de jour.`,
  ] });
  if (r.rangs?.length) S.push({ titre: 'Rang des gestes, par semaine', lignes: lignesRangs(r.rangs) });
  if (r.erreurs.length) S.push({ titre: 'Erreurs', lignes: r.erreurs.slice(0, 15).map(e => `${e.nouvelle ? 'NOUVELLE ' : ''}${e.type} : ${e.cible} (${e.n} fois)${e.detail ? ` ; ${e.detail}` : ''}`) });
  const lentes = r.lentes.filter(l => l.p90 > 1500).slice(0, 10);
  if (lentes.length) S.push({ titre: 'Temps (médiane, 90e centile)', lignes: lentes.map(l => `${l.page}, ${l.mesure} : ${sec(l.mediane)} et ${sec(l.p90)} (${mesures(l.n)})`) });
  if (r.jamais.boutons.length || r.jamais.pages.length) S.push({ titre: 'Jamais utilisés depuis le début du suivi', lignes: [
    `${r.jamais.pages.length} page${r.jamais.pages.length > 1 ? 's' : ''} jamais vue${r.jamais.pages.length > 1 ? 's' : ''}${r.jamais.pages.length ? ' : ' + r.jamais.pages.slice(0, 10).join(', ') : ''}.`,
    `${r.jamais.boutons.length} bouton${r.jamais.boutons.length > 1 ? 's' : ''} ou lien${r.jamais.boutons.length > 1 ? 's' : ''} jamais touché${r.jamais.boutons.length > 1 ? 's' : ''} (liste complète sur /admin/usage).`,
  ] });
  return S;
}

export function rendreTexte(r: Rapport, o: { nouveautes?: boolean; titre?: string } = {}) {
  const t = [o.titre ?? `Aux aguets, usage du ${fmtParis(r.depuis)} au ${fmtParis(r.jusqua)}`, ''];
  for (const s of sections(r, o)) t.push(s.titre.toLocaleUpperCase('fr-FR'), ...s.lignes.map(l => '- ' + l), '');
  return t.join(L);
}

export function rendreHtml(r: Rapport, o: { nouveautes?: boolean; enTete?: string; lienAdmin?: string } = {}) {
  const S = sections(r, o);
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"></head>` +
    `<body style="margin:0;padding:0;background:#ffffff"><div style="max-width:600px;margin:0 auto;padding:24px 20px 40px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:22px;color:#111111">` +
    (o.enTete ? `<p style="margin:0 0 16px;padding:10px 12px;background:#fff4c2;color:#111111;font-weight:700">${echap(o.enTete)}</p>` : '') +
    `<h1 style="margin:0 0 4px;font-size:22px;line-height:28px">Aux aguets, usage</h1><p style="margin:0 0 8px;color:#555555;font-size:13px">Du ${echap(fmtParis(r.depuis))} au ${echap(fmtParis(r.jusqua))} (heure de Paris)</p>` +
    S.map(s => `<h2 style="margin:24px 0 6px;font-size:16px;line-height:22px;border-top:2px solid #111111;padding-top:10px">${echap(s.titre)}</h2>` +
      `<ul style="margin:0;padding:0 0 0 18px">${s.lignes.map(l => `<li style="margin:0 0 6px">${echap(l)}</li>`).join('')}</ul>`).join('') +
    (o.lienAdmin ? `<p style="margin:28px 0 0"><a href="${echap(o.lienAdmin)}" style="color:#111111;font-weight:700">Tout le détail sur /admin/usage</a></p>` : '') +
    `<p style="margin:28px 0 0;color:#777777;font-size:12px">Rapport envoyé à toi seul. Comptes de test et ton compte exclus. Les visiteurs sans compte ne sont comptés qu'en nombre.</p></div></body></html>`;
}
