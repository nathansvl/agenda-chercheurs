// Insère des événements au format de la collecte dans la base, avec le rôle role_collecte (aucun accès aux profils).
// Usage : node --env-file=.env.local collecte/importer-json.mjs fichier.json [--ancien] [--doublons fichier.txt]
//   --ancien : convertit l'historique de l'ancien agenda (data/evenements.json).
// 30/11/2026 (R13) : chaque événement est contrôlé (identifiant, titre, dates réelles au format AAAA-MM-JJ, lien en http(s),
// listes) puis importé dans son propre essai : un événement mal formé est écarté et journalisé, les suivants s'importent.
// Code de sortie 4 s'il y a eu des rejets, pour que l'étape apparaisse en échec dans la tâche GitHub ; 1 pour une panne.
// 30/11/2026 (C3) : code 5 quand TOUS les événements du fichier ont été rejetés (tout le lot serait perdu) ; code 1
// pour un fichier qui n'est ni une liste ni {"evenements": [...]} (C2).
// 30/11/2026 (C5) : un identifiant inventé par l'IA (« 2027-03-12-seminaire-histoire ») reçoit un suffixe tiré de l'adresse
// de sa page, et un identifiant déjà pris par un événement au titre différent passe au suffixe suivant : deux événements
// différents ne s'écrasent plus. (C6) : la mise à jour garde « masque » ; seul l'historique de l'ancien agenda peut masquer.
import pg from 'pg';
import fs from 'node:fs';
import crypto from 'node:crypto';
// Passe 3 (01/12/2026, P3-17) : géocodage avec code postal et métropole d'abord, entités HTML décodées, langue lue dans le
// titre et le résumé, doublons entre sources reconnus par date, lieu et titre proche.
import { coordsFrance, codePostal, pointAdresse, OUTRE_MER, nomCompatible, webinaireSansLieu } from './geocoder-fr.mjs';
import { appelDuCongres } from './appel-du-congres.mjs';
import { decoderEntites, langueDuTexte, resumeRedige, titresProches, villesCompatibles, heuresCompatibles, nettoyerTitreBrut, fermerParentheses } from '../src/lib/nettoyage.ts';
import { mentionFormationContinue } from './formation-continue.mjs';
import { pageFermee } from './listes/extraire.mjs';
import { lireFaits } from '../src/lib/faits-pratiques.ts';
// P8-20 et P9-05 (passes 8 et 9) : un colloque de l'ENS de Lyon à « 01:00 », exporté pour 1 h du matin : une date sans
// heure lue comme minuit UTC devient 01:00 ou 02:00 à Paris. Une heure de début avant 6 h sans heure de fin n'est pas gardée.
const heures = (h, fin) => { const x = String(h ?? ''), f = String(fin ?? ''); return /^0[0-5]:\d{2}$/.test(x) && !/^\d{2}:\d{2}$/.test(f) ? ['', ''] : [x, f]; };

const fichier = process.argv[2];
const ancien = process.argv.includes('--ancien');
// --doublons fichier : y ajoute les identifiants écartés comme doublons, pour que les collecteurs ne rouvrent plus leur page.
const fichierDoublons = process.argv.includes('--doublons') ? process.argv[process.argv.indexOf('--doublons') + 1] : null;
const brut = JSON.parse(fs.readFileSync(fichier, 'utf8'));
const liste = ancien ? brut.evenements : (Array.isArray(brut) ? brut : brut?.evenements);
if (!Array.isArray(liste)) { console.error(`${fichier} : format inattendu (ni liste, ni {"evenements": [...]}).`); process.exit(1); }

const TYPES = ['colloque', 'seminaire', 'appel', 'soutenance', 'conference', 'rencontre', 'exposition', 'projection', 'festival', 'ecole', 'atelier', 'financement', 'en_ligne', 'audience', 'visite', 'spectacle'];
function devinerType(e) {
  if (e.type && TYPES.includes(e.type)) return e.type;
  const t = (e.titre + ' ' + (e.resume ?? '')).toLowerCase();
  if (/appel à (communication|contribution|poster)|call for paper/.test(t)) return 'appel';
  if (/soutenance/.test(t)) return 'soutenance';
  if (/colloque|journée d'étude|journées d'étude|congrès|symposium/.test(t)) return 'colloque';
  if (/séminaire|seminar/.test(t)) return 'seminaire';
  if (/exposition/.test(t)) return 'exposition';
  if (/projection|ciné/.test(t)) return 'projection';
  if (/festival/.test(t)) return 'festival';
  if (/lecture|rencontre avec|librairie|dédicace/.test(t)) return 'rencontre';
  return 'conference';
}

const cache = new Map();
const cacheAdresse = new Map();
// Coordonnées de la ville : Base adresse nationale en France ; ailleurs, Nominatim (OpenStreetMap), une requête par seconde au plus.
let dernierNominatim = 0;
async function coords(ville, lieu, pays = 'FR', contexte = '') {
  if (/en ligne/i.test(ville ?? '')) return [null, null];
  if (!ville && !(pays === 'FR' && lieu)) return [null, null];
  // Même commune, même code postal du lieu, même mention de l'outre-mer : même réponse (une requête par commune et par passage).
  const q = pays === 'FR' ? `${ville}|FR|${codePostal(lieu)}|${OUTRE_MER.test(`${ville} ${lieu} ${contexte}`)}` : `${ville}|${pays}`;
  if (cache.has(q)) return cache.get(q);
  let r = [null, null];
  try {
    if (!pays || pays === 'FR') {
      // Code postal du lieu, puis métropole avant l'outre-mer (collecte/geocoder-fr.mjs).
      const f = await coordsFrance(ville, lieu ?? '', contexte);
      if (f) r = [f.lat, f.lon, f.ville];
    } else if (ville) {
      const attente = dernierNominatim + 1100 - Date.now();
      if (attente > 0) await new Promise(ok => setTimeout(ok, attente));
      dernierNominatim = Date.now();
      const u = `https://nominatim.openstreetmap.org/search?format=json&limit=1&city=${encodeURIComponent(ville)}&countrycodes=${encodeURIComponent(pays.toLowerCase())}`;
      const j = await (await fetch(u, { headers: { 'User-Agent': 'aux-aguets-collecte/1.0 (https://auxaguets.org)' } })).json();
      if (j[0]) r = [Number(j[0].lat), Number(j[0].lon)];
    }
  } catch {}
  cache.set(q, r);
  return r;
}

// Plateformes prédatrices ou payantes : tout événement qui y renvoie est écarté, quelle que soit la source.
const EXCLUS = JSON.parse(fs.readFileSync(new URL('./domaines-exclus.json', import.meta.url), 'utf8')).domaines;
const exclu = (e) => {
  const t = `${e.lien ?? ''} ${e.source_url ?? ''} ${e.texte_source ?? ''}`.toLowerCase();
  return EXCLUS.find(d => new RegExp('(^|[^a-z0-9-])' + d.split('.').join('\\.') + '(?![a-z0-9-])').test(t));
};

const c = new pg.Client({ connectionString: `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full` });
await c.connect();
// 08/12/2026 (V3, reste de V2) : ESPACE pose app.espace sur la session (RLS de la migration 049) et impose le préfixe
// « <espace>- » aux identifiants d'un espace grand public. Sans ESPACE (toute la collecte des chercheurs), rien ne change :
// app.espace() vaut « chercheurs » par défaut.
const ESPACE = (process.env.ESPACE ?? '').trim();
if (ESPACE) await c.query(`select set_config('app.espace', $1, false)`, [ESPACE]);
// Migration 061 (formation continue, 14/12/2026) : la colonne n'est écrite que si elle existe, pour que l'import marche avant
// comme après la migration.
const avecFormation = (await c.query(`select 1 from information_schema.columns where table_schema = 'app' and table_name = 'evenements'
    and column_name = 'formation_continue'`)).rowCount > 0;
// Migration 062 (culture, 15/12/2026) : colonne « oeuvre », écrite seulement si elle existe.
const avecOeuvre = (await c.query(`select 1 from information_schema.columns where table_schema = 'app' and table_name = 'evenements'
    and column_name = 'oeuvre'`)).rowCount > 0;
// D8 (22/12/2026) : colonne « faits » (migration 066). Une source aux droits réservés ne garde aucun texte en base ; le
// collecteur passe le texte lu dans texte_faits, et les faits pratiques en sont tirés ici, par règles (src/lib/faits-pratiques.ts).
const avecFaits = (await c.query(`select 1 from information_schema.columns where table_schema = 'app' and table_name = 'evenements'
    and column_name = 'faits'`)).rowCount > 0;
const CLES_PAGE = ['prix', 'gratuit', 'inscription', 'inscription_lien', 'visio_lien', 'journee_debut', 'journee_fin', 'inscription_avant', 'visio_demande', 'visio_contact'];
const hote = (u) => { try { return new URL(String(u)).hostname.replace(/^www\./, ''); } catch { return ''; } };
// Une œuvre (film, exposition, spectacle, ciné-débat) qui double un événement ordinaire d'une autre source : si les deux
// viennent du même site, la fiche de la source culture (séances, œuvre) remplace l'ancienne, masquée ; sinon l'ancienne est
// gardée et reçoit l'œuvre (jugée et rangée comme elle). Rend vrai si l'événement de la source culture doit être sauté.
async function doublonOeuvre(e, autreId) {
  const x = (await c.query('select lien, source_url from evenements where id = $1', [autreId])).rows[0];
  if (x && [hote(x.lien), hote(x.source_url)].includes(hote(e.lien))) {
    await c.query('update evenements set masque = true where id = $1', [autreId]);
    console.log(`remplacé par la source culture (${e.id}) : ${autreId}`);
    return false;
  }
  if (avecOeuvre) await c.query('update evenements set oeuvre = coalesce(oeuvre, $2) where id = $1', [autreId, e.oeuvre]);
  return true;
}
// Migration 063 (annonce par une source fermée, 14/12/2026) : même précaution.
const avecAnnonce = (await c.query(`select 1 from information_schema.columns where table_schema = 'app' and table_name = 'evenements'
    and column_name = 'annonce_inscription'`)).rowCount > 0;
let n = 0, doublons = 0, ecartes = 0;
// Contrôles avant l'import : une date « 2026-02-30 », un titre ou un lien absent faisaient échouer tout le fichier.
const dateValide = (v) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(v + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};
function defaut(e) {
  if (!e || typeof e !== 'object') return 'pas un objet';
  if (typeof e.id !== 'string' || !e.id.trim()) return 'identifiant manquant';
  if (ESPACE && ESPACE !== 'chercheurs' && !e.id.startsWith(ESPACE + '-')) return `identifiant sans le préfixe « ${ESPACE}- »`;
  if (typeof e.titre !== 'string' || !e.titre.trim()) return 'titre manquant';
  if (!dateValide(e.date)) return `date invalide (${e.date})`;
  for (const k of ['date_fin', 'date_limite']) if (e[k] && !dateValide(e[k])) return `${k} invalide (${e[k]})`;
  // 14/12/2026 : une page réservée aux abonnés (archives d'une liste) n'est jamais un lien ; un événement annoncé par une
  // source fermée (annonce_par) peut n'avoir aucun lien, sa fiche porte le contenu de l'annonce.
  if (!ancien && typeof e.lien === 'string' && pageFermee(e.lien) && e.annonce_par) e.lien = '';
  if (!ancien && !(e.annonce_par && avecAnnonce && e.lien === '') && (typeof e.lien !== 'string' || !/^https?:\/\//i.test(e.lien.trim()) || pageFermee(e.lien)))
    return 'lien absent, hors http(s) ou page fermée';
  for (const k of ['themes', 'disciplines', 'seances']) if (e[k] != null && !Array.isArray(e[k])) return `${k} n'est pas une liste`;
  if (Array.isArray(e.seances) && e.seances.some(d => !dateValide(d))) return 'séance à une date invalide';
  return '';
}
// C5 : identifiant libre pour un événement venu de l'IA. Même suffixe pour la même page, donc une nouvelle lecture de la
// même page met à jour son événement ; un identifiant déjà pris par un autre titre passe à « -2 », « -3 »...
const IA_ID = /^\d{4}-\d{2}-\d{2}-/;
const memeTitre = `regexp_replace(lower(public.unaccent_immutable(titre)), '[^a-z0-9]+', '', 'g') = regexp_replace(lower(public.unaccent_immutable($2)), '[^a-z0-9]+', '', 'g')`;
async function identifiant(e) {
  if (ancien || !IA_ID.test(e.id)) return e.id;
  const page = String(e.source_url || e.lien || '').trim();
  const base = `${e.id}-${crypto.createHash('sha1').update(page).digest('hex').slice(0, 6)}`;
  for (let k = 1; k <= 20; k++) {
    const id = k === 1 ? base : `${base}-${k}`;
    const r = await c.query(`select ${memeTitre} meme from evenements where id = $1`, [id, e.titre]);
    if (!r.rowCount || r.rows[0].meme) return id;
  }
  throw new Error("identifiant déjà pris 20 fois par d'autres événements");
}
// D20 (14/12/2026) : l'appel annoncé dans une fiche de congrès devient aussi une fiche « appel » (collecte/appel-du-congres.mjs).
const jourImport = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date());
if (!ancien) for (const e of [...liste]) { try { const a = defaut(e) ? null : appelDuCongres(e, devinerType(e), jourImport); if (a) liste.push({ ...a, _congres: e.titre }); } catch { /* fiche mal formée : rejetée plus bas */ } }
let rejets = 0;
for (const e of liste) {
  const pb = (() => { try { return defaut(e); } catch (err) { return err.message; } })();
  if (pb) { rejets++; console.error(`rejeté (${pb}) : ${e?.id ?? JSON.stringify(e)?.slice(0, 120)}`); continue; }
  try {
    for (const k of ['titre', 'resume', 'lieu', 'ville', 'intervenants']) if (typeof e[k] === 'string') e[k] = decoderEntites(e[k]).trim();
    // AFF23 (revue du 14/12/2026) : titre d'emploi du temps et parenthèse orpheline du lieu.
    e.titre = nettoyerTitreBrut(e.titre);
    if (typeof e.lieu === 'string') e.lieu = fermerParentheses(e.lieu);
    // Langue lue dans le titre et le résumé (sauf résumé rédigé par notre recherche) ; sans indice net, celle de la source.
    e.langue = langueDuTexte(e.titre, e.resume ?? '', !resumeRedige(e.source, e.id)) ?? e.langue;
    e.id = await identifiant(e);
    const domaine = exclu(e);
    if (domaine) { ecartes++; console.log(`écarté (${domaine}) : ${e.id}`); continue; }
    // Même titre et même date qu'un événement déjà en base sous un autre identifiant (autre source) : doublon, on garde le premier.
    // Titres comparés sans accents, sans casse ni ponctuation.
    if (!ancien) {
      const d = await c.query(`select id from evenements where id <> $1 and date_debut = $2::date
          and regexp_replace(lower(public.unaccent_immutable(titre)), '[^a-z0-9]+', '', 'g') = regexp_replace(lower(public.unaccent_immutable($3)), '[^a-z0-9]+', '', 'g')
          and not exists (select 1 from evenements x where x.id = $1) ${e.oeuvre && avecOeuvre ? 'and oeuvre is null' : ''} limit 1`, [e.id, e.date, e.titre]);
      if (d.rowCount && e.oeuvre && !(await doublonOeuvre(e, d.rows[0].id))) { /* la fiche culture prend la place */ }
      else if (d.rowCount) { doublons++; if (fichierDoublons) fs.appendFileSync(fichierDoublons, e.id + String.fromCharCode(10)); continue; }
      // Passe 3 : même jour, lieu compatible (même ville, ou l'une inconnue), heure compatible et titre proche
      // (« Ritvo: Appropriating the Wild » et « Appropriating the Wild », « Actualité du droit du travail » et
      // « Rencontre du dialogue social, Actualité du droit du travail (Metz) ») : doublon d'une autre source.
      // Appel tiré d'un congrès : déjà présent comme appel d'une autre source (même date limite, titre proche), on le laisse.
      if (e._congres) {
        const p = await c.query(`select id, titre from evenements where id <> $1 and type = 'appel' and date_limite = $2::date and not masque`, [e.id, e.date_limite]);
        const meme = p.rows.find(x => titresProches(x.titre, e._congres) || titresProches(x.titre, e.titre));
        if (meme) { doublons++; console.log(`appel déjà connu (${meme.id}) : ${e.id}`); continue; }
      }
      // LOG09 (revue du 14/12/2026) : un vrai appel (Calenda, listes...) arrivé après la fiche tirée d'un congrès faisait
      // doublon (même congrès, même date limite) : il est gardé, et la fiche tirée (identifiant en « -appel ») est masquée.
      if (!e._congres && ['appel', 'financement'].includes(devinerType(e)) && e.date_limite) {
        const p = await c.query(`select id, titre from evenements where id <> $1 and type = 'appel' and date_limite = $2::date and not masque
            and id ~ '(^appel-|-appel($|-))'`, [e.id, e.date_limite]);
        const sansPrefixe = (t) => String(t).replace(/^(appel à communications|call for papers)\s*:\s*/i, '');
        for (const x of p.rows) if (titresProches(sansPrefixe(x.titre), sansPrefixe(e.titre))) {
          await c.query('update evenements set masque = true where id = $1', [x.id]);
          console.log(`appel tiré masqué (${x.id}), remplacé par ${e.id}`);
        }
      }
      if (!['appel', 'financement'].includes(devinerType(e))) {
        // Deux œuvres (le même film dans deux salles de la même ville) ne sont jamais des doublons : l'identifiant suffit.
        const p = await c.query(`select id, titre, ville, heure_debut from evenements where id <> $1 and date_debut = $2::date and not masque
            and type not in ('appel', 'financement') and not exists (select 1 from evenements x where x.id = $1)
            ${e.oeuvre && avecOeuvre ? 'and oeuvre is null' : ''}`, [e.id, e.date]);
        const enLigneE = !!e.en_ligne || /en ligne/i.test(e.ville ?? '');
        const meme = p.rows.find(x => (enLigneE || villesCompatibles(x.ville, e.ville)) && heuresCompatibles(x.heure_debut, e.heure ?? e.heure_debut) && titresProches(x.titre, e.titre));
        if (meme && e.oeuvre && !(await doublonOeuvre(e, meme.id))) { /* la fiche culture prend la place */ }
        else if (meme) { doublons++; console.log(`doublon de ${meme.id} : ${e.id}`); if (fichierDoublons) fs.appendFileSync(fichierDoublons, e.id + String.fromCharCode(10)); continue; }
      }
    }
    const masque = ancien && ((brut.masques ?? []).includes(e.id) || (brut.ecartes ?? []).includes(e.id));
    const enLigne = !!e.en_ligne || /en ligne/i.test(e.ville ?? '') || webinaireSansLieu(e.titre, e.lieu);
    let [lat, lon, villeBan] = e.lat != null ? [e.lat, e.lon] : enLigne ? [null, null] : await coords(e.ville, e.lieu, (e.pays || 'FR').toUpperCase(), `${e.titre} ${e.resume ?? ''}`);
    // F4 (passe C3, 24/12/2026) : le point de l'adresse quand le lieu l'écrit (numéro, voie, code postal), plutôt que le centre
    // de la commune (tous les lieux de Paris au même point). Seulement pour un point calculé ici, jamais celui de la source.
    if (e.lat == null && lat != null && (!e.pays || e.pays === 'FR') && e.lieu) {
      const k = `${e.ville ?? ''}|${e.lieu}`;
      if (!cacheAdresse.has(k)) cacheAdresse.set(k, await pointAdresse(e.lieu, villeBan ?? e.ville ?? '', { lat, lon }).catch(() => null));
      const a = cacheAdresse.get(k);
      if (a) { [lat, lon] = [a.lat, a.lon]; if (a.commune) { e.ville = a.commune; villeBan = a.commune; } }
    }
    // Une ville qui n'en est pas une (« France ») ou que le code postal du lieu contredit prend le nom de la commune trouvée.
    // E7 (15/12/2026) : le motif du code postal portait des caractères de contrôle (0x08) à la place de \b et ne trouvait
    // jamais rien. Et une « ville » qui n'est pas la commune du point (« Sorbonne », « Salle 105 », Caen pour un lieu au
    // Havre) prend le nom de la commune : la fiche et le tri (qui rapproche les lieux par la ville) ne voient que des communes.
    if (villeBan && (!e.ville || /^(france|frankreich|francia)$/i.test(e.ville.trim()) || (e.lieu && /\b\d{5}\b/.test(e.lieu)) || !nomCompatible(villeBan, e.ville))) e.ville = villeBan;
    await c.query(`insert into evenements (id, titre, type, date_debut, heure_debut, heure_fin, date_fin, date_limite, lieu, ville, pays, lat, lon, en_ligne,
        intervenants, resume, langue, themes, disciplines, acces, lien, source, verifie_le, masque, seances)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25)
      on conflict (id) do update set titre=$2, type=$3, date_debut=$4, heure_debut=$5, heure_fin=$6, date_fin=$7, date_limite=$8, lieu=$9, ville=$10, pays=$11,
        lat=$12, lon=$13, en_ligne=$14, intervenants=$15, resume=$16, langue=$17, themes=$18, disciplines=$19, acces=$20, lien=$21, source=$22, verifie_le=$23, masque=evenements.masque or excluded.masque, seances=$25`,
      [e.id, e.titre, devinerType(e), e.date, ...heures(e.heure ?? e.heure_debut ?? '', e.fin ?? e.heure_fin ?? ''), e.date_fin || null, e.date_limite || null,
        e.lieu ?? '', enLigne ? '' : (e.ville ?? ''), e.pays ?? 'FR', lat, lon, enLigne, e.intervenants ?? '', e.resume ?? '', e.langue ?? 'fr',
        e.themes ?? [], e.disciplines ?? [], e.acces ?? '', e.lien, e.source ?? (ancien ? 'ancien-agenda' : ''), e.verifie_le ?? e.ajoute_le ?? null, masque, e.seances ?? []]);
      if (e.source_url || e.verifie_par) await c.query(`update evenements set source_url = coalesce(nullif($2,''), source_url), verifie_par = coalesce(nullif($3,''), verifie_par) where id = $1`,
      [e.id, e.source_url ?? '', e.verifie_par ?? (process.env.VERIFIE_PAR ?? '')]);
    if (e.texte_source || e.visio != null || e.prix || e.jauge)
      await c.query(`update evenements set texte_source = coalesce(nullif($2,''), texte_source), visio = coalesce($3, visio), visio_citation = coalesce(nullif($4,''), visio_citation),
          prix = coalesce(nullif($5,''), prix), gratuit = coalesce($6, gratuit), jauge = coalesce(nullif($7,''), jauge) where id = $1`,
        [e.id, (e.texte_source ?? '').slice(0, 8000), e.visio ?? null, e.visio_citation ?? '', e.prix ?? '', e.gratuit ?? null, e.jauge ?? '']);
    if (avecFaits && e.texte_faits) {
      // Les faits de la page sont notés « page » : collecte/faits.ts ne les efface pas faute de texte en base.
      const [h0] = heures(e.heure ?? e.heure_debut ?? '', e.fin ?? e.heure_fin ?? '');
      const f = lireFaits({ titre: e.titre, type: devinerType(e), source: e.source ?? '', texte_source: String(e.texte_faits), resume: e.resume ?? '', acces: e.acces ?? '',
        jauge: e.jauge ?? '', lien: e.lien ?? '', date_debut: e.date, date_fin: e.date_fin || null, date_limite: e.date_limite || null, seances: e.seances ?? [],
        heure_debut: h0, prix: e.prix ?? '', gratuit: e.gratuit ?? null, lieu: e.lieu ?? '', ville: e.ville ?? '', en_ligne: enLigne, visio: e.visio ?? null });
      await c.query(`update evenements set faits = (coalesce(faits, '{}'::jsonb) - $3::text[]) || $2::jsonb, faits_lus_le = now() where id = $1`,
        [e.id, JSON.stringify({ ...f, ...(e.texte_source ? {} : { page: jourImport }) }), CLES_PAGE]);
    }
    if (avecAnnonce && e.annonce_par)
      await c.query('update evenements set annonce_par = $2, annonce_genre = $3, annonce_inscription = $4 where id = $1',
        [e.id, String(e.annonce_par).slice(0, 80), e.annonce_genre === 'compte' ? 'compte' : 'liste', /^https:\/\//i.test(e.annonce_inscription ?? '') ? e.annonce_inscription : '']);
    // Formation continue : seulement « vrai » quand la source le dit ; jamais remis à faux par une source muette.
    if (avecOeuvre && (e.oeuvre || (e.source ?? '').startsWith('culture-')))
      await c.query('update evenements set oeuvre = $2 where id = $1 and oeuvre is distinct from $2', [e.id, e.oeuvre || null]);
    if (avecFormation && (e.formation_continue === true || mentionFormationContinue(e.texte_source)))
      await c.query('update evenements set formation_continue = true where id = $1 and formation_continue is not true', [e.id]);
    n++;
  } catch (err) { rejets++; console.error(`rejeté à l'import (${err.message}) : ${e.id}`); }
}
// Formation continue sur des fiches déjà en base (14/12/2026) : un collecteur qui relit une fiche connue sans la réimporter
// (univ-droit, --formation-vues) donne seulement la liste des identifiants dont la source porte la mention.
if (avecFormation && Array.isArray(brut?.formation_continue) && brut.formation_continue.length) {
  const r = await c.query('update evenements set formation_continue = true where id = any($1::text[]) and formation_continue is not true',
    [brut.formation_continue.map(String)]);
  console.log(`formation continue : ${r.rowCount} fiches déjà connues marquées (${brut.formation_continue.length} relevées).`);
}
// 01/12/2026 (diagnostic de couverture) : sources.evenements_trouves n'était jamais mis à jour (0 partout). Recompté ici à
// chaque import, par l'adresse d'origine des événements (source_url), seulement pour les lignes qui changent.
try {
  const r = await c.query(`update app.sources s set evenements_trouves = x.n
    from (select s2.url, count(e.id)::int n from app.sources s2 left join evenements e on e.source_url = s2.url group by s2.url) x
    where x.url = s.url and s.evenements_trouves is distinct from x.n`);
  if (r.rowCount) console.log(`compteur d'événements mis à jour pour ${r.rowCount} sources.`);
} catch (err) { console.error(`compteur des sources non mis à jour : ${err.message}`); }
console.log(`${n} événements insérés ou mis à jour, ${doublons} doublons d'une autre source laissés de côté, ${ecartes} écartés (plateformes prédatrices), ${rejets} rejetés (mal formés).`);
await c.end();
if (rejets && rejets === liste.length) process.exit(5);
if (rejets) process.exit(4);
