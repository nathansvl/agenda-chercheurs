// Agenda préparé au build (14/12/2026 ; diagnostic dans cadrage/lenteur-agenda/diagnostic.md, choix dans ETAT-DE-L-ART.md,
// « Agenda préparé au build »). Lancé par `npm run build` juste après collecte/instantane-telecharger.mjs, sur la machine de
// build de Vercel (même Node que les fonctions) : prépare l'agenda comme le ferait une instance neuve, avec les fonctions du
// site (src/lib/tri.ts, src/lib/recherche.ts), et l'écrit dans instantane/etat-<jour>.bin (et instantane/etat.json, quel fichier pour quel jour), embarqué dans la fonction
// (astro.config.mjs). Le site ne fait plus que le relire (src/lib/etat-prepare.ts).
//
// Jours préparés : celui du build, et le lendemain si le build a lieu après 17 h à Paris (l'instantané du soir sert jusqu'au
// passage de la collecte de nuit) ; si sa liste est la même, le même état vaut pour les deux jours. ETAT_JOURS=2026-12-14,2026-12-15 pour les imposer.
// La préparation de l'agenda ne touche jamais la base. Seule exception (22/12/2026, décision D5 ; cadrage/reprise-22-12/build.md) :
// une lecture des sujets et des disciplines des inscrits réels (comptes de test exclus par app.est_compte_test), en textes
// dédupliqués, sans identifiant ni adresse, par role_suivi (lecture seule), puis des empreintes de ces sujets (role_app, table
// sans donnée personnelle). Leurs correspondances et similarités avec les fiches sont rangées dans l'état (tri.ts,
// _sujetsPourEtat). Base injoignable ou ETAT_SUJETS=off : état préparé sans elles, le site les calcule comme avant.
// Ne fait jamais échouer le build : sans état préparé, le site prépare à la volée, comme avant.
// ETAT_PREPARE=off au build : rien n'est préparé.
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';

// 28/12/2026 (étanchéité stricte) : ce script ne prépare que l'agenda des chercheurs ; il le dit, au lieu de compter sur un
// défaut (espaceCourant lève une erreur sans espace).
process.env.ESPACE = 'chercheurs';
const t0 = performance.now();
const DOSSIER = 'instantane';
try {
  const menage = () => { for (const f of fs.existsSync(DOSSIER) ? fs.readdirSync(DOSSIER) : []) if (/^etat[-.]/.test(f)) fs.rmSync(path.join(DOSSIER, f), { force: true }); };
  menage();
  if (process.env.ETAT_PREPARE === 'off') { console.log('[etat] coupé (ETAT_PREPARE=off) : rien de préparé'); process.exit(0); }
  const [{ empreinteEtat }, tri, rech, inst, et] = await Promise.all([
    import('./empreinte-code.mjs'), import('../src/lib/tri'), import('../src/lib/recherche'), import('../src/lib/instantane'), import('../src/lib/etat-prepare')]);
  const prox = await import('../src/lib/proximite');
  const hors = await import('../src/lib/hors-recherche');
  const labo = await import('../src/lib/labo');
  const i = inst.instantane('chercheurs');
  if (!i) { console.log('[etat] pas d\'instantané valable : rien de préparé (le site préparera à la volée)'); process.exit(0); }
  const code = empreinteEtat();
  // La préparation ne doit jamais toucher la base : un client qui refuse toute requête.
  const sansBase = { query: async () => { throw new Error('la préparation au build ne lit pas la base'); } } as any;
  const heureParis = Number(new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
  const ajd = tri.aujourdhui();
  const jours = process.env.ETAT_JOURS ? process.env.ETAT_JOURS.split(',').map(s => s.trim()).filter(Boolean)
    : [ajd, ...(heureParis >= 17 ? [tri.jourPlus(ajd, 1)] : [])];
  const fichierInst = fs.readFileSync(inst.cheminInstantane('chercheurs'));
  const empreinteInst = { sha1: et.empreinteFichier(fichierInst), octets: fichierInst.length };
  // Jours regroupés par liste identique : un état par liste.
  const groupes: { ids: string[]; jours: string[] }[] = [];
  for (const jour of jours) {
    // F7 (C3) : même liste que le site, sans la vie interne ni l'orientation (src/lib/hors-recherche.ts).
    const ids = i.evenements.filter(e => inst.aVenir(e, jour) && !hors.horsRecherche(e)).map(e => e.id);
    const g = groupes.find(x => x.ids.join(',') === ids.join(','));
    if (g) g.jours.push(jour); else groupes.push({ ids, jours: [jour] });
  }
  const sujets = await lireSujets(tri);
  const manifeste: Record<string, string> = {};
  for (const { ids, jours: js } of groupes) {
    const t1 = performance.now();
    const p = await tri._preparerPourEtat(sansBase, js[0]);
    if (p.prep.length !== ids.length || p.prep.some((x, k) => x.e.id !== ids[k])) throw new Error(`liste préparée différente de la liste du ${js[0]}`);
    const index = rech._indexPourEtat({ prep: p.prep } as any);
    // Sans l'empreinte sémantique : le site la reprend des vecteurs rangés à côté (chargerEmpreintesEvenements).
    const prep = p.prep.map(x => ({ e: x.e, champs: x.champs }));
    const t2 = performance.now();
    const sj = sujets ? tri._sujetsPourEtat({ prep: p.prep, jugements: p.jugements } as any, sujets) : null;
    if (sj) console.log(`[etat] sujets des inscrits : ${sj.corr.size} formes, ${sj.sens.size} empreintes, ${[...sj.corr.values()].reduce((n, m) => n + m.size, 0)} correspondances, ${Math.round(performance.now() - t2)} ms`);
    const b = et.encoderEtat({ version: et.VERSION_ETAT, code, node: Number(process.versions.node.split('.')[0]), genere_le: i.genere_le, instantane: empreinteInst, jours: js, ids, prep,
      jugements: p.jugements ?? null, traductions: p.traductions, index: v8.serialize(index), modele: i.modele, vecteurs_depuis: i.vecteurs_depuis, vecteurs: i.vecteurs,
      frequences: tri.frequencesRacines(p.prep), noms: tri._prefiltreNomsPourEtat(p.prep.map(x => x.e)),
      sous_champs: p.prep.map(x => prox.sousChampsEvenement(x.e)), textes_labo: p.prep.map(x => labo.textesLaboPourEtat(x.e)), sujets: sj });
    // Relu avant d'être écrit.
    const relu = et.decoderEtat(b);
    if (relu.prep.length !== ids.length) throw new Error('relecture incohérente');
    const nom = `etat-${js[0]}.bin`;
    fs.writeFileSync(path.join(DOSSIER, nom + '.tmp'), b); fs.renameSync(path.join(DOSSIER, nom + '.tmp'), path.join(DOSSIER, nom));
    for (const j of js) manifeste[j] = nom;
    console.log(`[etat] ${js.join(', ')} : ${ids.length} événements, ${(b.length / 1e6).toFixed(2)} Mo, ${Math.round(performance.now() - t1)} ms (code ${code}, instantané du ${i.genere_le})`);
  }
  // Le manifeste en dernier : sans lui, aucun état n'est repris.
  fs.writeFileSync(path.join(DOSSIER, et.MANIFESTE_ETAT), JSON.stringify(manifeste));
  console.log(`[etat] fini en ${Math.round(performance.now() - t0)} ms`);
  process.exit(0);
} catch (e) {
  for (const f of fs.existsSync(DOSSIER) ? fs.readdirSync(DOSSIER) : []) if (/^etat[-.]/.test(f)) fs.rmSync(path.join(DOSSIER, f), { force: true });
  console.warn(`[etat] non préparé (${(e as Error).message}) : le site préparera l'agenda à la volée`);
  process.exit(0);
}

/** Sujets des inscrits réels, construits comme le site les construit (sujetsDe, domainesDe), empreintes comprises ; null si la
 *  base ne répond pas. Rien de personnel n'en sort : des textes de sujets et de disciplines, dédupliqués. */
async function lireSujets(tri: typeof import('../src/lib/tri')): Promise<import('../src/lib/tri').Sujet[] | null> {
  if (process.env.ETAT_SUJETS === 'off') { console.log('[etat] sujets des inscrits coupés (ETAT_SUJETS=off)'); return null; }
  const t0 = performance.now();
  try {
    const { pool } = await import('../src/lib/db');
    const reels = `from app.profils p join auth."user" u on u.id = p.user_id where p.espace = 'chercheurs' and not app.est_compte_test(u.email)`;
    const s = pool('role_suivi');
    const [mots, disc] = await Promise.all([
      s.query(`select distinct m.mot, m.expansions, m.proches from app.mots_cles m where m.espace = 'chercheurs' and m.liste = 'privilegier' and m.user_id in (select p.user_id ${reels})`),
      s.query(`select distinct p.discipline ${reels} and coalesce(p.discipline, '') <> ''`)]);
    const lignes = mots.rows as { mot: string; expansions: string[] | null; proches: string[] | null }[];
    const res: import('../src/lib/tri').Sujet[] = [];
    for (const x of lignes) {
      res.push(tri.construireSujet(x.mot, x.expansions ?? [], x.proches ?? []));
      // Sujet encore sans traductions : le site reprend celles du même sujet chez un autre compte (sujetsDe, expansions_connues).
      if (!x.expansions?.length) for (const y of lignes) if ((y.expansions?.length ?? 0) > 1 && tri.normaliser(y.mot) === tri.normaliser(x.mot))
        res.push(tri.construireSujet(x.mot, y.expansions!, x.proches?.length ? x.proches : (y.proches ?? [])));
    }
    for (const r of disc.rows) res.push(...tri.domainesDe(r.discipline, []));
    const uniques = [...new Set(res)];
    const c = await pool('role_app').connect();
    try { await tri.chargerEmpreintesSujets(c, uniques); } finally { c.release(); }
    console.log(`[etat] sujets lus : ${lignes.length} sujets et ${disc.rows.length} disciplines distincts, ${uniques.filter(x => x.vec).length}/${uniques.length} avec empreinte, ${Math.round(performance.now() - t0)} ms`);
    return uniques;
  } catch (e) {
    console.warn(`[etat] sujets des inscrits non lus (${(e as Error).message}) : calculés à la volée par le site`);
    return null;
  }
}
