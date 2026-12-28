// Chiffres de la page d'accueil publique (03/12/2026, choix C2 de Nathan parmi six essais : qu'un visiteur non inscrit
// se dise « il y a forcément des choses pour moi », sans charger l'accueil). Rien d'écrit en dur : tout est relu dans la base, au plus une fois toutes les
// 6 heures par instance (une seule requête d'agrégats, quelques centaines d'octets), et gardé en mémoire. Si la base ne
// répond pas, on garde la dernière valeur lue, ou on retombe sur l'instantané embarqué ; sinon rien ne s'affiche.
// Les listes de diffusion se comptent dans collecte/listes.json (champ « abonne », même règle que la page /sources).
import type pg from 'pg';
import { commeUtilisateur } from './db';
import { instantane, aVenir } from './instantane';
import { aujourdhui } from './tri';
import { lienHttp } from './agenda-ics';
import listesConf from '../../collecte/listes.json';

/** Grands portails lus chaque jour sans IA : code de la colonne « source » et nom affiché. */
export const PORTAILS: Record<string, string> = {
  calenda: 'Calenda', fabula: 'Fabula', hsozkult: 'H-Soz-Kult', sciencesconf: 'Sciencesconf',
  hnet: 'H-Net', clacso: 'CLACSO', echosciences: 'Echosciences', theses: 'theses.fr',
};
/** Un portail n'est cité que s'il apporte vraiment des événements à venir. */
const MIN_PORTAIL = 20;
/** Horizon : dernier mois qui compte au moins ce nombre d'événements (les dates isolées plus lointaines ne comptent pas). */
const MIN_MOIS = 3;
const DUREE_MS = 6 * 3600_000;

export type Chiffres = {
  evenements: number;          // événements à venir (même règle que la ligne de couverture de l'accueil)
  horizon: { annee: number; mois: number };  // mois (1 à 12) du dernier événement significatif
  pays: number;                // pays distincts (code ISO à deux lettres)
  sites: number;               // hôtes distincts de source_url
  listes: number;              // listes de diffusion abonnées
  portails: { code: string; nom: string; n: number }[];  // portails lus, du plus fourni au moins fourni
  source: 'neon' | 'instantane';
  lu_le: string;
};

let cache: { le: number; c: Chiffres } | null = null;
let enCours: Promise<Chiffres | null> | null = null;

const listes = () => (listesConf.listes as any[]).filter(x => x.abonne === true && x.nom && lienHttp(x.page)).length;

function horizonDe(parMois: Map<string, number>) {
  const mois = [...parMois.entries()].filter(([, n]) => n >= MIN_MOIS).map(([m]) => m).sort();
  const m = mois.at(-1) ?? [...parMois.keys()].sort().at(-1) ?? aujourdhui().slice(0, 7);
  return { annee: Number(m.slice(0, 4)), mois: Number(m.slice(5, 7)) };
}
const portailsDe = (parSource: Map<string, number>) => Object.entries(PORTAILS)
  .map(([code, nom]) => ({ code, nom, n: parSource.get(code) ?? 0 })).filter(p => p.n >= MIN_PORTAIL).sort((a, b) => b.n - a.n);

async function lireNeon(): Promise<Chiffres> {
  // 049 (espaces) : dans une transaction, pour que la base sache l'espace (l'accueil du Var n'en affiche pas encore).
  return commeUtilisateur(null, db => lireChiffresAvec(db));
}
/** Lecture des chiffres dans la base (aussi par la collecte, pour l'instantané : src/lib/pages-publiques.ts). */
export async function lireChiffresAvec(db: Pick<pg.PoolClient, 'query'>): Promise<Chiffres> {
  const w = `not masque and coalesce(date_limite, date_fin, date_debut) >= current_date`;
  const [tot, src, mois] = await Promise.all([
    db.query(`select count(*)::int n, count(distinct pays) filter (where pays ~ '^[A-Z]{2}$')::int pays,
        count(distinct lower(regexp_replace(substring(source_url from '^https?://([^/:?#]+)'), '^www\\.', '')))::int sites
      from evenements where ${w}`),
    db.query(`select source, count(*)::int n from evenements where ${w} and source = any($1) group by source`, [Object.keys(PORTAILS)]),
    db.query(`select to_char(date_debut, 'YYYY-MM') m, count(*)::int n from evenements where ${w} and date_debut >= current_date group by 1`),
  ]);
  const t = tot.rows[0];
  return {
    evenements: t.n, pays: t.pays, sites: t.sites, listes: listes(),
    horizon: horizonDe(new Map(mois.rows.map((r: any) => [r.m, r.n]))),
    portails: portailsDe(new Map(src.rows.map((r: any) => [r.source, r.n]))),
    source: 'neon', lu_le: new Date().toISOString(),
  };
}

/** Repli sans base : l'instantané ne porte pas source_url, les sites sont comptés sur l'hôte du lien de l'événement. */
function lireInstantane(): Chiffres | null {
  const inst = instantane();
  if (!inst) return null;
  const j = aujourdhui();
  const ev = inst.evenements.filter(e => aVenir(e, j) && (e.date_limite ?? e.date_fin ?? e.date_debut) >= j);
  const parSource = new Map<string, number>(), parMois = new Map<string, number>(), pays = new Set<string>(), sites = new Set<string>();
  for (const e of ev) {
    parSource.set(e.source, (parSource.get(e.source) ?? 0) + 1);
    if (e.date_debut >= j) parMois.set(e.date_debut.slice(0, 7), (parMois.get(e.date_debut.slice(0, 7)) ?? 0) + 1);
    if (/^[A-Z]{2}$/.test(e.pays ?? '')) pays.add(e.pays);
    const h = /^https?:\/\/([^/:?#]+)/i.exec(e.lien ?? '')?.[1]; if (h) sites.add(h.toLowerCase().replace(/^www\./, ''));
  }
  return { evenements: ev.length, pays: pays.size, sites: sites.size, listes: listes(), horizon: horizonDe(parMois),
    portails: portailsDe(parSource), source: 'instantane', lu_le: inst.genere_le };
}

export async function chiffresAccueil(): Promise<Chiffres | null> {
  if (cache && Date.now() - cache.le < DUREE_MS) return cache.c;
  // 28/12/2026 (lenteur de l'accueil sans compte, Neon réveillé par chaque visiteur de passage) : les chiffres relus par la
  // collecte et rangés dans l'instantané embarqué (champ publics, src/lib/pages-publiques.ts) passent avant Neon ; mêmes
  // requêtes, même règle. Neon seulement si l'instantané manque, est périmé ou plus ancien que ce champ.
  const emb = instantane()?.publics?.chiffres;
  if (emb && typeof emb.evenements === 'number') { cache = { le: Date.now(), c: { ...emb, listes: listes(), source: 'instantane' } }; return cache.c; }
  if (!enCours) enCours = (async () => {
    try { const c = await lireNeon(); cache = { le: Date.now(), c }; return c; }
    catch { const c = cache?.c ?? lireInstantane(); if (c) cache = { le: Date.now() - DUREE_MS + 600_000, c }; return c; }  // nouvel essai dans 10 min
    finally { enCours = null; }
  })();
  return enCours;
}

/** Arrondi honnête vers le bas : « plus de 10 000 », « plus de 750 » ; exact en dessous de 100. */
export function plancher(n: number): { n: number; exact: boolean } {
  const pas = n >= 10_000 ? 1000 : n >= 1000 ? 100 : n >= 100 ? 50 : 1;
  const p = Math.floor(n / pas) * pas;
  return { n: p, exact: p === n };
}
