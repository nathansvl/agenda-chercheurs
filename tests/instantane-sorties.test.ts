// Champs des sorties dans l'instantané (V4, 09/12/2026) : trajet, producteur, date de la fiche, familles, enfants,
// moment, week-end. Trois parties :
//  1. sans réseau : encodage et décodage aller-retour, sortiesDe, et chargerSorties qui ne fait AUCUNE requête pour les
//     chercheurs (leur instantané ne change pas d'un octet de contenu) ;
//  2. cloisonnement des fichiers : l'instantané du Var (s'il est présent) ne contient que des sorties du Var, toutes
//     avec producteur, et un trajet pour 95 % au moins ; celui des chercheurs (s'il est présent) n'a pas de champ sorties ;
//  3. avec la base (si DATABASE_URL est posée) : lecture seule par role_collecte, aucune ligne des chercheurs ramenée
//     quand on demande les sorties du Var, même en lui passant des identifiants des chercheurs.
// Lancer : npx tsx --env-file=.env.local tests/instantane-sorties.test.ts
import fs from 'node:fs';
import { encoder, decoder, sortiesDe, chargerSorties, fichierInstantane, type LigneSortie } from '../src/lib/instantane';

let echecs = 0;
const ok = (cond: unknown, quoi: string) => { if (!cond) echecs++; console.log((cond ? 'ok    ' : 'ÉCHEC ') + quoi); };

// 1. Sans réseau
const ev = (id: string) => ({ id, titre: 't ' + id, type: 'concert', date_debut: '2026-12-12', heure_debut: '', heure_fin: '', date_fin: null,
  date_limite: null, lieu: '', ville: 'Toulon', pays: 'FR', lat: null, lon: null, en_ligne: false, intervenants: [], resume: '', themes: [],
  disciplines: [], acces: '', lien: 'https://exemple.org', verifie_le: '2026-12-09', etiquettes: [], seances: [], prix: null, gratuit: null,
  jauge: null, visio: null, source: 'essai' }) as any;
const lignes: LigneSortie[] = [[25, 'Office de tourisme', '2026-11-20', ['concerts'], true, 'soir', true], [null, 'Ville', null, [], null, '', false]];
const base = { genere_le: '2026-12-09T10:00:00Z', complet_le: '2026-12-09T10:00:00Z', evenements_depuis: '', vecteurs_depuis: '', jour: '2026-12-09', modele: 'aucun' };
const avec = decoder(encoder({ ...base, evenements: [ev('var-1'), ev('var-2')], sorties: lignes }, new Map()));
const m = sortiesDe(avec);
ok(m.size === 2 && m.get('var-1')?.trajet_min === 25 && m.get('var-1')?.producteur === 'Office de tourisme' && m.get('var-1')?.source_maj === '2026-11-20', 'aller-retour : trajet, producteur et date relus');
ok(m.get('var-1')?.enfants === true && m.get('var-1')?.week_end === true && m.get('var-2')?.trajet_min === null, 'aller-retour : enfants, week-end, trajet inconnu');
const sans = decoder(encoder({ ...base, evenements: [ev('a'), ev('b')] }, new Map()));
ok(!('sorties' in sans) && sortiesDe(sans).size === 0, 'instantané sans sorties : aucun champ, sortiesDe vide');
const piege = { query: async () => { throw new Error('requête interdite chez les chercheurs'); } };
let appel = 'aucune';
try { const r = await chargerSorties(piege, 'chercheurs', ['a', 'b']); appel = r === undefined ? 'aucune' : 'résultat'; } catch { appel = 'requête'; }
ok(appel === 'aucune', 'chargerSorties chez les chercheurs : aucune requête, undefined');
ok(await chargerSorties(piege, 'var', []) === undefined, 'chargerSorties sans identifiant : aucune requête');
const faux = { query: async (_q: string, v: unknown[]) => ({ rows: [{ id: (v[1] as string[])[0], trajet_min: '40', producteur: 'P', source_maj: null, familles: null, enfants: null, moment: null, week_end: null }] }) };
const l = await chargerSorties(faux, 'var', ['x', 'y']);
ok(l?.length === 2 && l[0][0] === 40 && l[1][1] === '', 'chargerSorties : une ligne par identifiant, dans l’ordre, vide si absent');

// Réservation (09/12/2026, index 11, après les étiquettes 7 à 10) : relue telle quelle, absente reste null.
const avecResa: LigneSortie[] = [[25, 'O', null, [], true, 'soir', true, [], 'tout', null, 'source', ['reservation', 'https://billets.exemple.org', '04 94 00 00 00']],
  [null, 'V', null, [], null, '', false, [], 'tout', null, 'source']];
const mr = sortiesDe(decoder(encoder({ ...base, evenements: [ev('r-1'), ev('r-2')], sorties: avecResa }, new Map())));
ok(JSON.stringify(mr.get('r-1')?.reservation) === JSON.stringify(['reservation', 'https://billets.exemple.org', '04 94 00 00 00']), 'réservation : état, lien et téléphone relus');
ok(mr.get('r-2')?.reservation === null, 'réservation absente : null, jamais inventée');
const fauxResa = { query: async (_q: string, v: unknown[]) => ({ rows: [{ id: (v[1] as string[])[0], trajet_min: null, producteur: 'P', source_maj: null, familles: null, enfants: null, moment: null, week_end: null, resa: 'libre', resa_lien: '', resa_tel: null }] }) };
const lr = await chargerSorties(fauxResa, 'var', ['z']);
ok(JSON.stringify(lr?.[0][11]) === JSON.stringify(['libre', '', '']), 'chargerSorties : réservation lue en base (migration 053) quand elle existe');
ok(l?.[0][11] === undefined, 'chargerSorties : rien en base, pas de réservation');

// 2. Fichiers
const fv = fichierInstantane('var');
if (fs.existsSync(fv)) {
  const iv = decoder(fs.readFileSync(fv));
  const sv = sortiesDe(iv);
  ok(iv.evenements.length > 0 && iv.evenements.every(e => e.id.startsWith('var-')), `instantané du Var : ${iv.evenements.length} sorties, toutes du Var`);
  ok(iv.sorties?.length === iv.evenements.length, 'instantané du Var : une ligne de sortie par événement');
  const avecTrajet = [...sv.values()].filter(s => s.trajet_min != null).length;
  ok(avecTrajet / sv.size >= 0.95, `trajet présent pour ${avecTrajet} sur ${sv.size} (95 % au moins)`);
  ok([...sv.values()].every(s => s.producteur), 'producteur présent partout (Licence Ouverte)');
  ok([...sv.values()].every(s => s.trajet_min == null || s.trajet_min <= 60), 'aucun trajet au-delà de 60 min');
} else console.log('passé  instantané du Var absent (' + fv + ')');
const fc = fichierInstantane('chercheurs');
if (fs.existsSync(fc)) {
  const ic = decoder(fs.readFileSync(fc));
  ok(!ic.sorties && ic.evenements.every(e => !e.id.startsWith('var-')), 'instantané des chercheurs : pas de sorties, aucun identifiant du Var');
} else console.log('passé  instantané des chercheurs absent (' + fc + ')');

// 3. Base (lecture seule)
if (process.env.DATABASE_URL) {
  const { pool } = await import('../src/lib/db');
  const c = await pool('role_collecte').connect();
  try {
    await c.query('begin read only');
    await c.query("select set_config('app.espace', 'chercheurs', true)");
    const ch = await c.query(`select id from evenements where espace = 'chercheurs' limit 5`);
    const vu = await c.query(`select count(*)::int n from evenements where espace = 'var'`);
    ok(vu.rows[0].n === 0, 'dans l’espace des chercheurs, aucune sortie du Var visible (RLS)');
    await c.query("select set_config('app.espace', 'var', true)");
    const r = await chargerSorties(c, 'var', ch.rows.map(x => x.id));
    ok(ch.rows.length > 0 && r!.every(x => x[1] === '' && x[0] === null), 'sorties du Var demandées avec des identifiants des chercheurs : rien ramené');
    const v = await c.query(`select id from evenements where espace = 'var' and trajet_min is not null limit 5`);
    const rv = await chargerSorties(c, 'var', v.rows.map(x => x.id));
    ok(v.rows.length > 0 && rv!.every(x => x[0] != null && x[1] !== ''), 'sorties du Var : trajet et producteur lus');
    await c.query('rollback');
  } finally { c.release(); await pool('role_collecte').end(); }
} else console.log('passé  base non configurée (DATABASE_URL)');

process.exit(echecs ? 1 : 0);
