// Agenda préparé au build (14/12/2026 ; diagnostic dans cadrage/lenteur-agenda/diagnostic.md, choix dans ETAT-DE-L-ART.md,
// « Agenda préparé au build »). Lancé par `npm run build` juste après collecte/instantane-telecharger.mjs, sur la machine de
// build de Vercel (même Node que les fonctions) : prépare l'agenda comme le ferait une instance neuve, avec les fonctions du
// site (src/lib/tri.ts, src/lib/recherche.ts), et l'écrit dans instantane/etat-<jour>.bin (et instantane/etat.json, quel fichier pour quel jour), embarqué dans la fonction
// (astro.config.mjs). Le site ne fait plus que le relire (src/lib/etat-prepare.ts).
//
// Jours préparés : celui du build, et le lendemain si le build a lieu après 17 h à Paris (l'instantané du soir sert jusqu'au
// passage de la collecte de nuit) ; si sa liste est la même, le même état vaut pour les deux jours. ETAT_JOURS=2026-12-14,2026-12-15 pour les imposer.
// Aucun accès à la base. Ne fait jamais échouer le build : sans état préparé, le site prépare à la volée, comme avant.
// ETAT_PREPARE=off au build : rien n'est préparé.
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';

const t0 = performance.now();
const DOSSIER = 'instantane';
try {
  const menage = () => { for (const f of fs.existsSync(DOSSIER) ? fs.readdirSync(DOSSIER) : []) if (/^etat[-.]/.test(f)) fs.rmSync(path.join(DOSSIER, f), { force: true }); };
  menage();
  if (process.env.ETAT_PREPARE === 'off') { console.log('[etat] coupé (ETAT_PREPARE=off) : rien de préparé'); process.exit(0); }
  const [{ empreinteEtat }, tri, rech, inst, et] = await Promise.all([
    import('./empreinte-code.mjs'), import('../src/lib/tri'), import('../src/lib/recherche'), import('../src/lib/instantane'), import('../src/lib/etat-prepare')]);
  const prox = await import('../src/lib/proximite');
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
    const ids = i.evenements.filter(e => inst.aVenir(e, jour)).map(e => e.id);
    const g = groupes.find(x => x.ids.join(',') === ids.join(','));
    if (g) g.jours.push(jour); else groupes.push({ ids, jours: [jour] });
  }
  const manifeste: Record<string, string> = {};
  for (const { ids, jours: js } of groupes) {
    const t1 = performance.now();
    const p = await tri._preparerPourEtat(sansBase, js[0]);
    if (p.prep.length !== ids.length || p.prep.some((x, k) => x.e.id !== ids[k])) throw new Error(`liste préparée différente de la liste du ${js[0]}`);
    const index = rech._indexPourEtat({ prep: p.prep } as any);
    // Sans l'empreinte sémantique : le site la reprend des vecteurs rangés à côté (chargerEmpreintesEvenements).
    const prep = p.prep.map(x => ({ e: x.e, champs: x.champs }));
    const b = et.encoderEtat({ version: et.VERSION_ETAT, code, node: Number(process.versions.node.split('.')[0]), genere_le: i.genere_le, instantane: empreinteInst, jours: js, ids, prep,
      jugements: p.jugements ?? null, traductions: p.traductions, index: v8.serialize(index), modele: i.modele, vecteurs_depuis: i.vecteurs_depuis, vecteurs: i.vecteurs,
      frequences: tri.frequencesRacines(p.prep), noms: tri._prefiltreNomsPourEtat(p.prep.map(x => x.e)),
      sous_champs: p.prep.map(x => prox.sousChampsEvenement(x.e)), textes_labo: p.prep.map(x => labo.textesLaboPourEtat(x.e)) });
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
