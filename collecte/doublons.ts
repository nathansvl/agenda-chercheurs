// E13 (passe à l'aveugle C2, 21/12/2026) : masque la fiche en trop quand un même événement est en base sous deux fiches
// (règle dans src/lib/doublons.ts). La fiche masquée nomme celle qui la remplace (doublon_de, migration 066) ; les
// enregistrements et retours des personnes passent à la fiche gardée (app.reporter_avis, sans rien lire de qui) ; ce que
// la fiche en trop savait de plus (heure, lieu) passe dans les faits de la fiche gardée. Gratuit, sans IA.
// Usage : npx tsx --env-file=.env.local collecte/doublons.ts [--essai] [--sauvegarde fichier.json]
// Garde-fou : plus de 5 % des fiches à venir d'un coup, rien n'est masqué (une règle qui déraille, pas des doublons).
// Retour arrière : update app.evenements set masque = false, doublon_de = '' where doublon_de <> '';
import pg from 'pg';
import fs from 'node:fs';
import { trouverDoublons, type Candidat } from '../src/lib/doublons';
import { poserEspace } from './espace-tache.mjs';

const essai = process.argv.includes('--essai');
const iSauve = process.argv.indexOf('--sauvegarde');
const c = new pg.Client({ connectionString: process.env.ROLE_COLLECTE_MDP
  ? `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full`
  : process.env.DATABASE_URL });
await c.connect();
await poserEspace(c, 'chercheurs');
if (!(await c.query(`select 1 from information_schema.columns where table_schema = 'app' and table_name = 'evenements' and column_name = 'doublon_de'`)).rowCount) {
  console.log('Colonne doublon_de absente (migration 066 pas encore appliquée) : rien à faire.');
  await c.end(); process.exit(0);
}
const oeuvre = (await c.query(`select 1 from information_schema.columns where table_schema = 'app' and table_name = 'evenements' and column_name = 'oeuvre'`)).rowCount ? 'oeuvre' : 'null::text oeuvre';
const evts = (await c.query(`select id, titre, type, source, lien, to_char(date_debut,'YYYY-MM-DD') date_debut, to_char(date_limite,'YYYY-MM-DD') date_limite,
    ville, lieu, lat, lon, heure_debut, heure_fin, en_ligne, ${oeuvre}, length(texte_source) texte, length(resume) resume, to_char(ajoute_le, 'YYYY-MM-DD"T"HH24:MI:SS') ajoute_le, faits
  from app.evenements where espace = 'chercheurs' and not masque
    and (coalesce(date_fin, date_debut) >= current_date or date_limite >= current_date)
    and not (type in ('appel', 'financement') and date_limite is not null and date_limite < current_date)`)).rows as (Candidat & { heure_fin: string; faits: any })[];
const res = trouverDoublons(evts);
const parId = new Map(evts.map(e => [e.id, e]));
console.log(`${evts.length} fiches à venir, ${res.size} en trop (${(100 * res.size / Math.max(1, evts.length)).toFixed(2)} %).`);
if (essai) { for (const [x, g] of res) console.log(`  ${x}  ->  ${g}  | ${parId.get(x)!.titre.slice(0, 70)}`); await c.end(); process.exit(0); }
if (res.size > evts.length * 0.05) { console.error('Garde-fou : plus de 5 % des fiches seraient masquées, rien n’est fait.'); await c.end(); process.exit(1); }
if (iSauve > 0) fs.writeFileSync(process.argv[iSauve + 1], JSON.stringify([...res].map(([x, g]) => ({ masquee: x, gardee: g, avant: parId.get(x) })), null, 1));
let reportes = 0;
for (const [x, g] of res) {
  const d = parId.get(x)!, k = parId.get(g)!;
  // Ce que la fiche en trop disait de plus : son heure (événement), son lieu (appel). Les faits déjà posés l'emportent.
  const plus: Record<string, string> = {};
  const appel = k.type === 'appel' || k.type === 'financement';
  if (!appel && !k.heure_debut && !k.faits?.heure_debut && d.heure_debut) { plus.heure_debut = d.heure_debut; if (d.heure_fin) plus.heure_fin = d.heure_fin; }
  if (appel && !k.lieu && !k.ville && !k.en_ligne && !k.faits?.journee_lieu && (d.lieu || d.ville)) plus.journee_lieu = d.lieu || d.ville;
  await c.query('begin');
  await c.query(`update app.evenements set masque = true, doublon_de = $2 where id = $1 and not masque`, [x, g]);
  reportes += (await c.query('select app.reporter_avis($1, $2) n', [x, g])).rows[0].n;
  if (Object.keys(plus).length) await c.query(`update app.evenements set faits = $2::jsonb || coalesce(faits, '{}'::jsonb) where id = $1`, [g, JSON.stringify(plus)]);
  await c.query('commit');
}
console.log(`${res.size} fiches masquées comme doublons, ${reportes} enregistrements ou retours reportés sur la fiche gardée.`);
// F9 (passe C3, 24/12/2026) : la page de la fiche masquée n'était plus nulle part. Chaque fiche gardée note les pages de ses
// doublons (faits.autres_liens), que la fiche affiche (« Aussi annoncé sur ») ; recalculé à chaque passage, nouveaux et
// anciens doublons compris, et retiré quand il n'y a plus de doublon.
const masques = (await c.query(`select m.doublon_de g, m.lien, m.source from app.evenements m
  where m.espace = 'chercheurs' and m.masque and m.doublon_de <> '' and m.lien ~ '^https?://' order by m.doublon_de, m.id`)).rows;
const parGardee = new Map<string, { lien: string; source: string }[]>();
for (const m of masques) { const l = parGardee.get(m.g) ?? []; if (!l.some(x => x.lien === m.lien)) l.push({ lien: m.lien, source: m.source }); parGardee.set(m.g, l); }
const gIds = [...parGardee.keys()], gLiens = gIds.map(g => JSON.stringify(parGardee.get(g)));
await c.query('begin');
await c.query(`update app.evenements set faits = faits - 'autres_liens' where espace = 'chercheurs' and faits ? 'autres_liens' and not (id = any($1::text[]))`, [gIds]);
for (let i = 0; i < gIds.length; i += 500)
  await c.query(`update app.evenements e set faits = coalesce(e.faits, '{}'::jsonb) || jsonb_build_object('autres_liens', v.l)
    from (select unnest($1::text[]) id, unnest($2::jsonb[]) l) v where e.id = v.id`, [gIds.slice(i, i + 500), gLiens.slice(i, i + 500)]);
await c.query('commit');
console.log(`${gIds.length} fiches gardées portent les pages de leurs doublons.`);
await c.end();
