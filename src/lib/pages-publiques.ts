// Données des pages publiques (28/12/2026, lenteurs du suivi d'usage : /sources à 3,3 s en médiane et 5,7 s au 90e centile
// côté serveur, accueil à 7,4 s de chargement complet au 90e centile). Ces pages, vues surtout sans compte et par des robots,
// lisaient Neon à chaque visite : la base, mise en veille après 5 minutes sans requête, se réveillait pour un visiteur de
// passage (2 à 3 s mesurées). Même choix que pour l'agenda (ETAT-DE-L-ART.md, « Instantané de l'agenda hors de Neon ») : ce
// qu'elles affichent est lu une fois par la collecte, rangé dans l'instantané (champ « publics »), embarqué au build ;
// la page ne lit Neon que si l'instantané manque, est périmé (36 h) ou date d'avant ce champ.
// Rien de personnel : la liste des sources publiques, le nombre d'événements à venir par grand agenda, les chiffres de
// l'accueil. Calculé dans l'espace courant (règles par ligne de 049) : un espace ne voit jamais les données d'un autre.
import type pg from 'pg';
import { commeUtilisateur } from './db';
import { instantane } from './instantane';
import { lireChiffresAvec, type Chiffres } from './chiffres-accueil';
import agendasFrance from '../../collecte/agendas_france.json';

// Grands agendas lus chaque jour par un programme, sans IA (collecte/*.py) : nom, adresse et nombre d'événements à venir.
// 21/12/2026 (lot E3, passe C2) : la biologiste et l'informaticien ne voyaient ici que des agendas de sciences humaines ; les
// agendas de toutes disciplines passent devant (robot des laboratoires, plateformes Indico), chacun avec son compte réel.
// « flux » : agenda lu par collecte/ical_europe.py sous une source commune, compté par son adresse (source_url).
export const AGENDAS: { source: string; nom: string; url: string; flux?: string }[] = [
  { source: 'labos-rnsr', nom: 'Répertoire national des structures de recherche (RNSR)', url: 'https://data.enseignementsup-recherche.gouv.fr/explore/dataset/fr-esr-structures-recherche-publiques-actives/' },
  { source: 'sciencesconf', nom: 'Sciencesconf.org', url: 'https://www.sciencesconf.org' },
  { source: 'theses', nom: 'theses.fr', url: 'https://theses.fr' },
  { source: 'indico-math', nom: 'Indico des mathématiciens (Mathrice)', url: 'https://indico.math.cnrs.fr', flux: 'https://indico.math.cnrs.fr/category/0/events.ics' },
  { source: 'indico-in2p3', nom: 'Indico de l\'IN2P3 (CNRS)', url: 'https://indico.in2p3.fr', flux: 'https://indico.in2p3.fr/category/0/events.ics' },
  { source: 'researchseminars', nom: 'researchseminars.org', url: 'https://researchseminars.org' },
  { source: 'academie-medecine', nom: 'Académie nationale de médecine', url: 'https://www.academie-medecine.fr/agenda_complet/' },
  { source: 'echosciences', nom: 'Echosciences', url: 'https://www.echosciences.com' },
  { source: 'calenda', nom: 'Calenda', url: 'https://calenda.org' },
  { source: 'hnet', nom: 'H-Net (H-Announce)', url: 'https://networks.h-net.org/h-announce' },
  { source: 'clacso', nom: 'CLACSO', url: 'https://www.clacso.org' },
];

export type SourcePublique = { nom: string; url: string; zone: string | null; lue: string | null };
// « info » : événements à venir par adresse lue, pour la rubrique informatique (absent d'un instantané d'avant le 28/12 au soir).
export type Publics = { lu_le: string; sources: SourcePublique[]; agendas: Record<string, number>; chiffres: Chiffres | null; info?: Record<string, number> };

// Même règle que lienHttp (agenda-ics.ts), copiée ici pour ne pas tirer le tri dans la collecte.
const http = (lien: string | null | undefined) => { try { const u = new URL(String(lien ?? '').trim()); return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : ''; } catch { return ''; } };
export type LigneInfo = { nom: string; url: string; zone: string; flux: string[]; seminaires: number };
// 28/12/2026 (K10, passes C3 et C4 : l'informaticien ne trouvait ni POPL, ni JFLA, ni les séminaires de son domaine) : rubrique
// informatique de /sources. Deux origines : les séminaires lus par leur flux (collecte/agendas_france.json, discipline
// « Informatique », regroupés par laboratoire : l'IRIF en publie une vingtaine) et les agendas du registre dont le nom ou la
// zone disent l'informatique (laboratoires, congrès, zone « Thème : informatique… »). La collecte compte leurs événements à
// venir (champ « info ») ; la page ne relit donc pas Neon.
const INFO = /\b(informatique|informatics|computer science|computing|LIP6|IRIF|IRISA|LORIA|LaBRI|LIRIS|LIX|LMF|Inria|LITIS|Cambium|GDR GPL|POPL|CPP 20\d\d|JFLA|ITP|LIRMM|CRIStAL|Verimag|LIG|LIP|LIPN|LIUPPA|LIUM|LIFO|LIMOS|IRIT|GREYC|LS2N|Pascaline|MC2)\b/i;
export function lignesInformatique(sources: SourcePublique[], langue = 'fr'): LigneInfo[] {
  const parLabo = new Map<string, { nom: string; url: string; flux: string[] }>();
  for (const f of (agendasFrance as any[]).filter(f => (f.disciplines ?? []).some((d: string) => /informat/i.test(d)) && http(f.site || f.url))) {
    const site = new URL(http(f.site || f.url)), cle = site.hostname;
    const g = parLabo.get(cle) ?? { nom: String(f.nom).replace(/,\s*(séminaire|agenda)\b.*$/i, ''), url: site.href, flux: [] };
    g.flux.push(f.url);
    if (g.flux.length > 1) g.url = site.origin + (/irif\.fr$/.test(cle) ? '/seminaires/index' : '/');
    parLabo.set(cle, g);
  }
  // Deux pages d'un même agenda (même nom, même zone) ne font qu'une ligne.
  const parNom = new Map<string, LigneInfo>();
  for (const s of sources.filter(s => http(s.url) && INFO.test(`${s.nom} ${s.zone}`) && !parLabo.has(new URL(http(s.url)).hostname))) {
    const nom = s.nom || new URL(http(s.url)).hostname, cle = `${nom}|${s.zone}`;
    const l = parNom.get(cle);
    if (l) l.flux.push(s.url); else parNom.set(cle, { nom, url: http(s.url), zone: s.zone ?? '', flux: [s.url], seminaires: 0 });
  }
  return [...[...parLabo.values()].map(g => ({ nom: g.nom, url: g.url, zone: '', flux: g.flux, seminaires: g.flux.length })), ...parNom.values()]
    .sort((a, b) => a.nom.localeCompare(b.nom, langue, { sensitivity: 'base' }));
}

type Client = Pick<pg.PoolClient, 'query'>;
/** Lecture dans la base (connexion déjà placée dans l'espace et le schéma app) : par la collecte, ou par le site en repli. */
/** collecte : role_collecte n'a pas la vue sources_publiques (018, accordée à role_app seul) ; il lit la table elle-même,
 *  avec le même filtre que la vue (sources actives de l'espace). */
export async function lirePublics(db: Client, o: { collecte?: boolean } = {}): Promise<Publics> {
  // Une requête après l'autre : une même connexion ne mène pas deux requêtes à la fois (node-postgres le déconseille).
  const src = await db.query(o.collecte
      ? `select nom, url, zone, to_char(lue_le,'YYYY-MM-DD') lue from sources where actif and espace = app.espace() order by zone, nom`
      : `select nom, url, zone, to_char(lue_le,'YYYY-MM-DD') lue from sources_publiques order by zone, nom`);
  const cpt = await db.query(`select coalesce(f.source, e.source) source, count(*)::int n from evenements e
      left join unnest($2::text[], $3::text[]) f(flux, source) on e.source_url = f.flux
      where not e.masque and (e.source = any($1) or e.source_url = any($2)) and coalesce(e.date_limite, e.date_fin, e.date_debut) >= current_date group by 1`,
      [AGENDAS.filter(a => !a.flux).map(a => a.source), AGENDAS.filter(a => a.flux).map(a => a.flux), AGENDAS.filter(a => a.flux).map(a => a.source)]);
  const inf = await db.query(`select source_url, count(*)::int n from evenements
      where not masque and source_url = any($1) and coalesce(date_limite, date_fin, date_debut) >= current_date group by 1`,
      [lignesInformatique(src.rows).flatMap(l => l.flux)]);
  const chiffres = await lireChiffresAvec(db).catch(() => null);
  return { lu_le: new Date().toISOString(), sources: src.rows, agendas: Object.fromEntries(cpt.rows.map((r: any) => [r.source, r.n])), chiffres,
    info: Object.fromEntries(inf.rows.map((r: any) => [r.source_url, r.n])) };
}

/** Ce que l'instantané embarqué porte pour l'espace courant, ou null (instantané absent, périmé ou plus ancien). */
export function publicsEmbarques(): Publics | null {
  const p = instantane()?.publics;
  return p && Array.isArray(p.sources) && p.sources.length ? p : null;
}

// Repli sur Neon : gardé une heure par instance (la liste change au plus une fois par collecte).
let memoire: { le: number; p: Publics } | null = null;
/** Données de /sources : l'instantané d'abord, sinon Neon (gardé une heure). */
export async function pagesPubliques(): Promise<Publics> {
  const e = publicsEmbarques();
  if (e) return e;
  if (memoire && Date.now() - memoire.le < 3_600_000) return memoire.p;
  const p = await commeUtilisateur(null, c => lirePublics(c));
  memoire = { le: Date.now(), p };
  return p;
}
