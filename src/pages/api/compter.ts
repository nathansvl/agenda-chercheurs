// F01, F02, F10 : compteurs en direct pendant la saisie des sujets et des personnes suivies (bienvenue et réglages).
// Même tri que l'agenda (classer, compterSujets) : un compteur annonce exactement ce que la liste montrera.
// Les sujets pas encore enregistrés sont cherchés tels qu'écrits ; leurs traductions viennent à l'enregistrement.
import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';
import { lireProfil, profilVide, TEMPS, TYPES, lignes, exceptionPour, avecDepartLabo } from '../../lib/profil';
import { labosDe } from '../../lib/labo';
import { disciplinesDe, pontsProposes } from '../../lib/ponts';
import { suggerer } from '../../lib/suggestions';
import { chargerDonnees, compterDetail, listeAffichee, compterNoms, construireSujet, voisins, normaliser, domainesDe, chargerEmpreintesSujets, nombreInteret, nombrePourToi } from '../../lib/tri';

const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

// 058 (sujets suivis ensemble par au moins 3 comptes, appliquée le 14/12/2026) : on vérifie qu'elle existe. Une présence est
// gardée pour toute la vie de l'instance ; une absence n'est gardée que 10 minutes (avant, une instance démarrée avant
// l'application de la migration s'en passait jusqu'à son arrêt).
let avecPartages: boolean | null = null, partagesVuLe = 0;

export const POST: APIRoute = async ({ locals, request }) => {
  const user = locals.user;
  if (!user) return json({ erreur: 'connexion' }, 401);
  let b: any;
  try { b = await request.json(); } catch { return json({ erreur: 'format' }, 400); }
  // Absents de la requête (écran du trajet) : les sujets et personnes enregistrés comptent tels quels.
  const avecSujets = Array.isArray(b.sujets), avecNoms = Array.isArray(b.suivies);
  const sujetsDemandes0 = lignes(avecSujets ? b.sujets.join('\n') : '');
  const nomsDemandes0 = lignes(avecNoms ? b.suivies.join('\n') : '', 40);

  // UA9 (30/11/2026) : la limite se prend dans sa propre transaction courte, jamais au début du long calcul qui suit.
  const permis = await commeUtilisateur(user.id, async c => (await c.query('select app.autoriser($1, 400, $2::interval) ok', [`compter:${user.id}`, '10 minutes'])).rows[0].ok);
  const r = !permis ? null : await commeUtilisateur(user.id, async c => {
    const enBase = await lireProfil(c, user.id);
    const p = { ...(enBase ?? profilVide(user.id)) };
    // Réglages en cours de saisie (pas encore enregistrés) : ils changent ce que la liste montrerait.
    if (['train', 'voiture', 'les_deux'].includes(b.transport)) p.transport = b.transport;
    if (typeof b.sans_tgv === 'boolean') p.sans_tgv = b.sans_tgv;
    if (TEMPS.includes(Number(b.temps_max))) p.temps_max_min = Number(b.temps_max);
    if (TEMPS.includes(Number(b.temps_exception))) p.temps_exception_min = Math.max(p.temps_max_min, Number(b.temps_exception));
    else if (TEMPS.includes(Number(b.temps_max))) p.temps_exception_min = exceptionPour(p.temps_max_min);
    if (Array.isArray(b.types)) { const t = b.types.filter((x: string) => (TYPES as readonly string[]).includes(x)); p.types = t.length ? t : [...TYPES]; }
    if (['les_deux', 'sur_place', 'visio'].includes(b.format)) p.format = b.format;
    if (Number.isFinite(b.lat) && Number.isFinite(b.lon) && Math.abs(b.lat) <= 90 && Math.abs(b.lon) <= 180) {
      p.depart_lat = Math.round(b.lat * 100) / 100; p.depart_lon = Math.round(b.lon * 100) / 100;
    }
    // LOG02 (revue du 14/12/2026) : les domaines et laboratoires saisis sur le même écran comptent comme une fois enregistrés.
    // La discipline servait aux domaines (b.disciplines) mais le tri lisait l'ancienne (p.discipline, vide à l'accueil) pour
    // la proximité, les jugements et la règle du domaine seul, et les labos n'étaient pas envoyés : « 4 à venir » à l'accueil,
    // autre chose dans l'agenda. Même construction que l'enregistrement (fusionner : disciplines jointes par « ; »).
    if (Array.isArray(b.disciplines)) p.discipline = [...new Set(disciplinesDe(b.disciplines.slice(0, 6).map(String).join('\n')))].join(' ; ').slice(0, 300);
    if (Array.isArray(b.labos)) {
      const departLabo = (enBase as any)?.depart_origine === 'labo';
      p.labos = labosDe(b.labos.slice(0, 12).map((x: unknown) => { try { return typeof x === 'string' ? JSON.parse(x) : x; } catch { return null; } }));
      if (departLabo) Object.assign(p, avecDepartLabo({ ...p, depart_libelle: '', depart_lat: null, depart_lon: null, depart_origine: undefined } as any));
    }
    const sujetsDemandes = avecSujets ? sujetsDemandes0 : p.mots;
    const nomsDemandes = avecNoms ? nomsDemandes0 : p.suivies;
    p.suivies = nomsDemandes;
    p.mots = sujetsDemandes;
    // Équivalents déjà connus pour un sujet enregistré ; sinon le sujet tel qu'écrit.
    // R20 (30/11/2026) : une seule lecture des sujets enregistrés (elle était faite deux fois).
    const enregistres = (await c.query(`select mot, expansions, proches from mots_cles where user_id = $1 and liste = 'privilegier'`, [user.id])).rows;
    const connus = new Map(enregistres.map(x => [normaliser(x.mot), x.expansions as string[]]));
    const proches = new Map<string, string[]>(enregistres.map(x => [normaliser(x.mot), (x.proches ?? []) as string[]]));
    // Pas encore enregistré : les traductions déjà calculées pour le même sujet sur un autre compte (023), sans attendre.
    const manquants = sujetsDemandes.filter(m => !connus.get(normaliser(m))?.length);
    if (manquants.length) for (const x of (await c.query('select mot, expansions, proches from app.expansions_connues($1)', [manquants])).rows)
      for (const m of manquants) if (normaliser(m) === normaliser(x.mot)) { connus.set(normaliser(m), x.expansions); proches.set(normaliser(m), x.proches ?? []); }
    const sujets = sujetsDemandes.map(m => construireSujet(m, connus.get(normaliser(m)) ?? [], proches.get(normaliser(m)) ?? []));
    const d = await chargerDonnees(c, p);
    // Le domaine compte comme dans l'agenda (sujet léger), pour que le compteur annonce ce que la liste montrera.
    // R16 (30/11/2026) : même construction que l'agenda (domainesDe), et les domaines entrent aussi dans le compte de
    // chaque sujet et de ses voisins, sinon un sujet trouvé en partie plus le domaine était annoncé à 0.
    const domaines = domainesDe(disciplinesDe(p.discipline), sujetsDemandes);
    // Tri par le sens : mêmes empreintes que l'agenda (un sujet tout neuf n'en a pas encore : règles seules).
    await chargerEmpreintesSujets(c, [...sujets, ...domaines]);
    // R20 (30/11/2026) : le classement de la liste sert aussi à « pour toi » (A7), au lieu d'un troisième classement.
    // D8 (tests C1, 14/12/2026) : « rénovation urbaine 4 à venir » à l'accueil, puis 0 à la visite suivante ; pastille à 7 et
    // réglages à un autre nombre. Les compteurs comptent désormais la liste que la page Agenda montrera (listeAffichee :
    // classement par Opus compris, événements du jour finis retirés), comme les pastilles et les réglages.
    // E9 (passe C2) : un trajet en cours de réglage ne périme pas le classement (tri.ts, trierAvec) : le profil de référence est
    // celui de la requête avec le trajet enregistré. Si autre chose a changé (sujets, domaine, laboratoire), son empreinte ne
    // correspond pas au classement, qui reste périmé comme avant.
    const classementDe = enBase ? { ...p, transport: enBase.transport, sans_tgv: enBase.sans_tgv, temps_max_min: enBase.temps_max_min, temps_exception_min: enBase.temps_exception_min } : undefined;
    const { comptes, base } = compterDetail(d, p, sujets, domaines, undefined, await listeAffichee(c, p, d, [...sujets, ...domaines], { classementDe }));
    // P4-05 : même calcul que la page Agenda et les réglages (nombrePourToi, nombreInteret).
    const pourToi = nombrePourToi(base);
    // C1 et C2 (11/12/2026) : suggestions de sujets pendant la saisie, tirées de l'agenda en mémoire (src/lib/suggestions.ts).
    // Lectures de la base : les ponts déjà calculés pour ces sujets (clé indexée) et, si 058 est appliquée, les sujets
    // suivis ensemble par d'autres comptes. Rien n'est écrit, aucun modèle appelé.
    let suggestions: ReturnType<typeof suggerer> = [];
    if (b.inspirer === true && locals.espace !== 'var' && (sujets.length || domaines.length)) {
      const dernier = typeof b.dernier === 'string' ? b.dernier.slice(0, 200) : '';
      const ponts = sujetsDemandes.length ? await pontsProposes(c, user.id, sujetsDemandes, p.discipline) : [];
      if (avecPartages === null || (!avecPartages && Date.now() - partagesVuLe > 600_000)) {
        avecPartages = !!(await c.query(`select to_regprocedure('app.sujets_suivis_avec(text[])') f`)).rows[0].f;
        partagesVuLe = Date.now();
      }
      const partages = avecPartages && sujetsDemandes.length ? (await c.query('select avec, mot from app.sujets_suivis_avec($1)', [sujetsDemandes])).rows : [];
      suggestions = suggerer(d, {
        sujets, domaines, langue: locals.langue,
        disciplines: p.discipline,
        refuses: Array.isArray(b.refuses) ? b.refuses.map(String).slice(0, 40) : [],
        dernier, ponts, partages,
      });
    }
    return {
      suggestions,
      total: d.prep.length,
      // Sans point de départ, le compte est fait à toutes distances (l'écran le dit).
      avec_trajet: p.depart_lat != null && p.depart_lon != null,
      pour_toi: pourToi,
      // D8 : un sujet déjà enregistré mais pas encore traduit disait « ses traductions seront cherchées à l'enregistrement ».
      sujets: comptes.map((x, i) => ({ ...x, enregistre: enregistres.some(r => normaliser(r.mot) === normaliser(x.mot)), voisins: x.liste + x.loin === 0 ? voisins(d, p, sujets[i], sujetsDemandes, domaines) : [] })),
      noms: (await compterNoms(c, nomsDemandes)).map(x => ({ ...x, liste: nombreInteret(base, { genre: 'personne', libelle: x.nom }) })),
    };
  });
  if (!r) return json({ erreur: 'limite' }, 429);
  return json(r);
};
