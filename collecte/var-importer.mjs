// Importe les sorties d'un espace grand public (ESPACE=var) écrites par collecte/var_collecte.py (étape V3, 08/12/2026).
// Usage : ESPACE=var node --env-file=.env.local collecte/var-importer.mjs sortie.json [--simulation]
//
// Pourquoi un importeur à part plutôt que collecte/importer-json.mjs : les chercheurs n'en changent pas d'un octet, et les
// sorties ont leurs propres champs (familles, enfants, moment, week_end, producteur, source_maj, cle_externe ; migration 051)
// et leur propre dédoublonnage. Une même sortie est publiée par la ville ou la salle, par l'office et par DATAtourisme ;
// les deux derniers partagent l'identifiant Apidae (cle_externe). On garde la première fiche importée (ordre du fichier :
// villes et salles, office, DATAtourisme) et on complète ses champs vides avec les suivantes.
// Doublon reconnu quand :
//   1) même cle_externe ;
//   2) ou même titre (sans accents, casse ni ponctuation), périodes qui se recouvrent, villes compatibles ;
//   3) ou titres proches (titresProches de src/lib/nettoyage.ts, celui des chercheurs), périodes qui se recouvrent, même
//      ville, heures compatibles, même type. Les marchés ne se fusionnent que par la règle 1 ou 2 (« Le marché de
//      Saint-Tropez » n'est pas « Marché aux poissons de Saint-Tropez »), et un concert ne se fond pas dans son festival,
//      ni une visite guidée dans son exposition (types différents ; relevé sur la collecte du 08/12/2026).
// Cloisonnement : role_collecte, app.espace posé sur la session (RLS de la migration 049 : on ne voit et n'écrit que l'espace
// posé), identifiant préfixé « <espace>- » obligatoire (contrainte evenements_prefixe_espace de la migration 051).
// Les familles sont recopiées dans etiquettes (« famille:concerts ») : l'instantané les embarque sans changer de format.
// etiquete_le et acces_lu_le sont posés à l'import : les étapes d'IA des chercheurs (etiqueter.ts, acces.ts) ne prennent
// jamais une sortie, même si leur garde d'espace venait à manquer.
// 09/12/2026 : réservation (« reservation », « libre » ou vide, plus lien et téléphone ; collecte/var_fiches.py). Colonnes de
// la migration 053, écrites seulement si elles existent. En attendant, et toujours, l'importeur écrit à côté du fichier
// lu un fichier « <nom>-extras.json » (identifiant gardé en base -> [état, lien, téléphone]) que collecte/instantane.ts
// range dans le champ « sorties » de l'instantané : l'information s'affiche avant même que la migration soit appliquée.
// 10/12/2026 : même chose pour la phrase de présentation (migration 054, clé « phrase » du fichier extras : id -> [texte, origine]).
import pg from 'pg';
import fs from 'node:fs';
import { coordsFrance } from './geocoder-fr.mjs';
import { decoderEntites, titresProches, villesCompatibles, heuresCompatibles } from '../src/lib/nettoyage.ts';
import { themesParRegles, publicDe, NOEUD } from '../src/lib/var-themes.ts';

const ESPACE = (process.env.ESPACE ?? '').trim();
if (!ESPACE || ESPACE === 'chercheurs') { console.error('ESPACE doit nommer un espace grand public (ESPACE=var).'); process.exit(1); }
const fichier = process.argv[2];
const simulation = process.argv.includes('--simulation');
const brut = JSON.parse(fs.readFileSync(fichier, 'utf8'));
const liste = Array.isArray(brut) ? brut : brut?.evenements;
if (!Array.isArray(liste)) { console.error(`${fichier} : format inattendu.`); process.exit(1); }

const TYPES = new Set(['concert', 'spectacle', 'exposition', 'conference', 'visite', 'marche', 'fete', 'festival', 'sport', 'nature',
  'atelier', 'projection', 'rencontre']);
const FAMILLES = new Set(JSON.parse(fs.readFileSync(new URL('../src/data/espaces.json', import.meta.url), 'utf8'))[ESPACE].familles.map(f => f.code));
const dateValide = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
function defaut(e) {
  if (!e || typeof e !== 'object') return 'pas un objet';
  if (typeof e.id !== 'string' || !e.id.startsWith(ESPACE + '-')) return `identifiant sans le préfixe « ${ESPACE}- »`;
  if (typeof e.titre !== 'string' || !e.titre.trim()) return 'titre manquant';
  if (!dateValide(e.date)) return `date invalide (${e.date})`;
  if (e.date_fin && !dateValide(e.date_fin)) return `date_fin invalide (${e.date_fin})`;
  if (typeof e.lien !== 'string' || !/^https?:\/\//i.test(e.lien.trim())) return 'lien absent ou hors http(s)';
  if (Array.isArray(e.seances) && e.seances.some(d => !dateValide(d))) return 'séance à une date invalide';
  if (!TYPES.has(e.type)) return `type inconnu (${e.type})`;
  if (!Array.isArray(e.familles) || !e.familles.length || e.familles.some(f => !FAMILLES.has(f))) return `familles inconnues (${e.familles})`;
  return '';
}
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const fin = (x) => x.date_fin || (x.seances?.length ? x.seances.at(-1) : null) || x.date;
const recouvre = (a, b) => a.date <= fin(b) && b.date <= fin(a);
// Une partie d'un tout ne se fond pas dans le tout : « Visite guidée de l'exposition X » n'est pas l'exposition X, ni
// « Concert ... - Festival Sacrée Musique » le festival. Vrai si un seul des deux titres nomme une activité et que l'autre nomme un tout (festival, exposition, salon, fête).
const ACTIVITE = /\b(visite|visites|concert|concerts|conference|atelier|ateliers|spectacle|projection|lecture|vernissage|rencontre|stage|chorale|balade)\b/;
const sansAcc = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const activites = (t) => new Set((sansAcc(t).match(new RegExp(ACTIVITE.source, 'g')) ?? []));
const TOUT = /\b(festival|exposition|expo|salon|fete|fetes|saison)\b/;
const partieDe = (a, b) => {
  const x = activites(a), y = activites(b);
  return ([...x].some(m => !y.has(m)) && TOUT.test(sansAcc(b))) || ([...y].some(m => !x.has(m)) && TOUT.test(sansAcc(a)));
};
const hebdo = (t) => /^(le |les )?(petit )?march[eé]s? (du |de |des )?(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|hebdo|proven)/i.test(t);

const c = new pg.Client({ connectionString: `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect();
await c.query(`select set_config('app.espace', $1, false)`, [ESPACE]);
const verif = await c.query(`select app.espace() e`);
if (verif.rows[0].e !== ESPACE) { console.error(`app.espace vaut « ${verif.rows[0].e} » au lieu de « ${ESPACE} » : arrêt.`); process.exit(1); }

// Les sorties à venir déjà en base (quelques centaines) : le dédoublonnage se fait en mémoire.
const enBase = (await c.query(`select id, titre, type, ville, heure_debut heure, to_char(date_debut,'YYYY-MM-DD') date, to_char(date_fin,'YYYY-MM-DD') date_fin,
    array(select to_char(s,'YYYY-MM-DD') from unnest(seances) s) seances, cle_externe, source
  from evenements where coalesce(date_fin, date_debut) >= current_date - 1 or exists (select 1 from unnest(seances) s where s >= current_date - 1)`)).rows;
const parId = new Map(enBase.map(x => [x.id, x]));
// Colonnes de réservation (053) présentes ? Une seule petite requête.
const aResa = (await c.query(`select count(*)::int n from information_schema.columns where table_schema = 'app' and table_name = 'evenements' and column_name = 'reservation_tel'`)).rows[0].n > 0;
const ETATS = new Set(['reservation', 'libre']);
const resaDe = (e) => [ETATS.has(e.reservation) ? e.reservation : '', /^https?:\/\//i.test(e.reservation_lien ?? '') ? e.reservation_lien.trim() : '',
  typeof e.reservation_tel === 'string' ? e.reservation_tel.trim().slice(0, 20) : ''];
const extras = {};
// Complète la réservation gardée pour id avec celle d'une autre fiche de la même sortie (champs vides seulement).
const noterResa = (id, r) => {
  const x = extras[id] ?? ['', '', ''];
  extras[id] = [x[0] || r[0], x[1] || r[1], x[2] || r[2]];
};
// 10/12/2026 : phrase de présentation [texte, origine] (collecte/var_fiches.py, collecte/var-phrases.ts). Colonnes de la
// migration 054, écrites seulement si elles existent ; toujours dans le fichier extras. Pour une sortie publiée par plusieurs
// sources, la phrase de l'organisateur passe devant celle d'un modèle ; une fiche sans phrase ne retire jamais celle gardée.
const aPhrase = (await c.query(`select count(*)::int n from information_schema.columns where table_schema = 'app' and table_name = 'evenements' and column_name = 'phrase_origine'`)).rows[0].n > 0;
const phraseDe = (e) => {
  const t = typeof e.phrase === 'string' ? e.phrase.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  return t && (e.phrase_origine === 'source' || e.phrase_origine === 'modele') ? [t, e.phrase_origine] : null;
};
const phrases = {};
const noterPhrase = (id, p) => {
  if (!p) return;
  const x = phrases[id];
  if (!x || (x[1] === 'modele' && p[1] === 'source')) phrases[id] = p;
};
// Écrit la phrase p sur la sortie id : remplace une phrase vide, ou une phrase de modèle par une phrase de source ; si
// remplacer, la phrase du même type est mise à jour (la source a pu changer son texte).
const ecrirePhrase = async (id, p, remplacer) => {
  if (!p || simulation || !aPhrase) return;
  await c.query(`update evenements set phrase = $2, phrase_origine = $3 where id = $1
      and (phrase = '' or (phrase_origine = 'modele' and $3 = 'source') or ($4 and phrase_origine = $3))`, [id, p[0], p[1], remplacer]);
};

// Migration 062 (culture, 15/12/2026) : œuvre et synopsis des sources culture (collecte/culture), écrits seulement si la
// colonne existe ; le synopsis va dans texte_source (jamais affiché ni dans l'instantané), pour le juge seulement.
const aOeuvre = (await c.query(`select count(*)::int n from information_schema.columns where table_schema = 'app' and table_name = 'evenements' and column_name = 'oeuvre'`)).rows[0].n > 0;
const ecrireOeuvre = async (id, e, garder) => {
  if (simulation || !aOeuvre || (!e.oeuvre && !e.synopsis)) return;
  await c.query(`update evenements set oeuvre = ${garder ? 'coalesce(oeuvre, $2)' : '$2'}, texte_source = coalesce(nullif($3, ''), texte_source) where id = $1`,
    [id, e.oeuvre || null, String(e.synopsis ?? '').slice(0, 2000)]);
};
// V3 (28/12/2026) : faits du Var que les colonnes ne portent pas (séances de chaque jour d'un film, jours de la semaine d'un
// marché, collecte/var_collecte.py et collecte/culture), fusionnés dans la colonne faits (migration 065), qu'aucune autre
// étape du Var n'écrit ; lus par l'instantané (src/lib/tri.ts, chargerEvenements) puis src/lib/var-regles-fiches.ts.
const CLES_FAITS_VAR = new Set(['horaires', 'jours_semaine']);
const ecrireFaitsVar = async (id, e) => {
  const f = Object.fromEntries(Object.entries(e.faits_var ?? {}).filter(([k, v]) => CLES_FAITS_VAR.has(k) && v && (Array.isArray(v) ? v.length : Object.keys(v).length)));
  if (simulation || !Object.keys(f).length) return;
  await c.query(`update evenements set faits = coalesce(faits, '{}'::jsonb) || $2::jsonb where id = $1`, [id, JSON.stringify(f)]);
};
let n = 0, fusions = 0, rejets = 0;
const fusionsDetail = [];
const geo = new Map();
for (const e of liste) {
  const pb = defaut(e);
  if (pb) { rejets++; console.error(`rejeté (${pb}) : ${e?.id}`); continue; }
  for (const k of ['titre', 'resume', 'lieu', 'ville']) if (typeof e[k] === 'string') e[k] = decoderEntites(e[k]).trim();
  // 09/12/2026 : thèmes fins et public par règles (src/lib/var-themes.ts), rangés dans etiquettes (« theme:jazz »,
  // « public:enfants », « age:6-10 ») : aucune colonne nouvelle. Le rapprochement par le sens se fait à l'instantané.
  const cats = [...(e.themes ?? []), ...e.familles.map(f => 'famille:' + f)];
  const pub = publicDe({ titre: e.titre, type: e.type, resume: e.resume, categories: cats, enfants: e.enfants });
  e.tags = [...e.familles.map(f => 'famille:' + f), ...themesParRegles({ titre: e.titre, type: e.type, resume: e.resume, categories: cats }).map(t => 'theme:' + t),
    'public:' + pub.code, ...(pub.ageMin != null ? [`age:${pub.ageMin}-${pub.ageMax ?? ''}`] : [])];
  // 09/12/2026 : sources pro (collecte/var_pro) : codes de la taxonomie posés par la source (« pro.formation.orientation »),
  // gardés tels quels, parce que les thèmes de la branche Professionnel sont « contexte » et qu'un mot de catégorie n'y suffit pas.
  for (const code of e.themes_codes ?? []) if (NOEUD.has(code) && !e.tags.includes('theme:' + code)) e.tags.push('theme:' + code);
  // Doublon d'une fiche déjà gardée (en base ou plus haut dans ce fichier) ?
  if (!parId.has(e.id)) {
    const autres = [...parId.values()].filter(x => x.id !== e.id && recouvre(x, e));
    const meme = (e.cle_externe && autres.find(x => x.cle_externe && x.cle_externe === e.cle_externe))
      || autres.find(x => norm(x.titre) === norm(e.titre) && villesCompatibles(x.ville, e.ville))
      || (!hebdo(e.titre) && e.type !== 'marche' && autres.find(x => x.type === e.type && norm(x.ville) === norm(e.ville)
        && heuresCompatibles(x.heure, e.heure) && titresProches(x.titre, e.titre) && !partieDe(x.titre, e.titre)));
    if (meme) {
      fusions++;
      noterResa(meme.id, resaDe(e));
      fusionsDetail.push(`${e.id} -> ${meme.id} (${e.titre} | ${meme.titre})`);
      if (!simulation) await c.query(`update evenements set
          heure_debut = coalesce(nullif(heure_debut,''), $2), heure_fin = coalesce(nullif(heure_fin,''), $3),
          lieu = case when lieu = '' then $4 else lieu end,
          lat = coalesce(lat, $5), lon = coalesce(lon, $6),
          resume = case when resume = '' then $7 else resume end,
          prix = coalesce(nullif(prix,''), $8), gratuit = coalesce(gratuit, $9),
          familles = (select array(select distinct f from unnest(familles || $10::text[]) f)),
          etiquettes = (select array(select distinct f from unnest(etiquettes || $16::text[]) f)),
          enfants = case when enfants or $11 then true else enfants end,
          moment = case when moment = '' then $12 else moment end,
          cle_externe = case when cle_externe = '' then $13 else cle_externe end,
          producteur = case when producteur = '' then $14 else producteur end,
          source_maj = greatest(source_maj, $15::date)
        where id = $1`,
        [meme.id, e.heure ?? '', e.fin ?? '', e.lieu ?? '', e.lat ?? null, e.lon ?? null, e.resume ?? '', e.prix ?? '', e.gratuit ?? null,
          e.familles, !!e.enfants, e.moment ?? '', e.cle_externe ?? '', e.producteur ?? '', e.source_maj || null, e.tags]);
      if (!simulation && aResa) {
        const r = resaDe(e);
        await c.query(`update evenements set reservation = case when reservation = '' then $2 else reservation end,
            reservation_lien = case when reservation_lien = '' then $3 else reservation_lien end,
            reservation_tel = case when reservation_tel = '' then $4 else reservation_tel end where id = $1`, [meme.id, ...r]);
      }
      noterPhrase(meme.id, phraseDe(e));
      await ecrireFaitsVar(meme.id, e);
      await ecrirePhrase(meme.id, phraseDe(e), false);
      await ecrireOeuvre(meme.id, e, true);
      if (!meme.cle_externe && e.cle_externe) meme.cle_externe = e.cle_externe;
      continue;
    }
  }
  // Coordonnées : celles de la source, sinon la commune (Base adresse nationale, une requête par commune et par passage).
  let lat = e.lat ?? null, lon = e.lon ?? null;
  if ((lat == null || lon == null) && e.ville) {
    const cle = `${norm(e.ville)}|${e.lieu ?? ''}`;
    if (!geo.has(cle)) { try { const f = await coordsFrance(e.ville, e.lieu ?? '', ''); geo.set(cle, f ? [f.lat, f.lon] : [null, null]); } catch { geo.set(cle, [null, null]); } }
    [lat, lon] = geo.get(cle);
  }
  if (!simulation) {
    await c.query(`insert into evenements (id, titre, type, date_debut, heure_debut, heure_fin, date_fin, lieu, ville, pays, lat, lon, en_ligne,
        resume, langue, themes, lien, source, source_url, prix, gratuit, seances, familles, enfants, moment, week_end, producteur,
        source_maj, cle_externe, verifie_le, etiquete_le, acces_lu_le, etiquettes)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'FR',$10,$11,$28,$12,'fr',$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,current_date,now(),now(),
        $27::text[])
      on conflict (id) do update set titre=$2, type=$3, date_debut=$4, heure_debut=$5, heure_fin=$6, date_fin=$7, lieu=$8, ville=$9,
        lat=$10, lon=$11, resume=$12, themes=$13, lien=$14, source=$15, source_url=$16, prix=$17, gratuit=$18, seances=$19, familles=$20,
        enfants=$21, moment=$22, week_end=$23, producteur=$24, source_maj=$25, cle_externe=$26, en_ligne=$28, verifie_le=current_date,
        etiquettes=$27::text[]`,
      [e.id, e.titre, e.type, e.date, e.heure ?? '', e.fin ?? '', e.date_fin || null, e.lieu ?? '', e.ville ?? '', lat, lon,
        (e.resume ?? '').slice(0, 600), e.themes ?? [], e.lien, e.source, e.source_url ?? '', e.prix ?? '', e.gratuit ?? null, e.seances ?? [],
        e.familles, e.enfants ?? null, e.moment ?? '', e.week_end ?? null, e.producteur ?? '', e.source_maj || null, e.cle_externe ?? '', e.tags, !!e.en_ligne]);
    if (aResa) await c.query(`update evenements set reservation = $2, reservation_lien = $3, reservation_tel = $4 where id = $1`, [e.id, ...resaDe(e)]);
    await ecrireOeuvre(e.id, e, false);
    await ecrireFaitsVar(e.id, e);
  }
  await ecrirePhrase(e.id, phraseDe(e), true);
  noterPhrase(e.id, phraseDe(e));
  noterResa(e.id, resaDe(e));
  parId.set(e.id, { id: e.id, titre: e.titre, type: e.type, ville: e.ville, heure: e.heure ?? '', date: e.date, date_fin: e.date_fin, seances: e.seances ?? [], cle_externe: e.cle_externe ?? '', source: e.source });
  n++;
}
// Toujours écrit (simulation comprise) : lu par collecte/instantane.ts (--extras), aucun secret ni donnée personnelle.
const fichierExtras = process.env.VAR_EXTRAS || fichier.replace(/\.json$/i, '') + '-extras.json';
fs.writeFileSync(fichierExtras, JSON.stringify({ ecrit_le: new Date().toISOString(), reservation: Object.fromEntries(Object.entries(extras).filter(([, r]) => r.some(Boolean))),
  phrase: phrases }));
if (process.env.VAR_FUSIONS) fs.writeFileSync(process.env.VAR_FUSIONS, fusionsDetail.join('\n') + '\n');
console.log(`${ESPACE} : ${n} sorties insérées ou mises à jour, ${fusions} doublons fusionnés dans une fiche déjà gardée, ${rejets} rejetées${simulation ? ' (simulation, rien écrit)' : ''}.`);
await c.end();
if (rejets && rejets === liste.length) process.exit(5);
if (rejets) process.exit(4);
