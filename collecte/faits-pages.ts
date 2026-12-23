// D8 (22/12/2026) : faits pratiques des fiches dont la source ne garde aucun texte (labos-rnsr, agendas-france, H-Soz-Kult :
// droits réservés, « faits et lien seulement »). La page de la fiche est relue poliment (collecte/relire-pages.py) ; ici, les
// faits en sont tirés par règles (src/lib/faits-pratiques.ts), sans IA, puis écrits dans la colonne faits avec la date de
// lecture (« page »). Le texte de la page n'est jamais écrit en base.
// Usage :
//   npx tsx --env-file=.env.local collecte/faits-pages.ts liste <fiches.json> [--toutes]
//       fiches à venir de ces sources dont la page n'a jamais été lue (--toutes : même celles déjà lues) ;
//   npx tsx --env-file=.env.local collecte/faits-pages.ts ecrire <pages.jsonl> [--essai]
//       tire les faits des pages lues et les écrit (--essai : n'écrit rien, compte seulement).
import pg from 'pg';
import { readFileSync, writeFileSync } from 'node:fs';
import { lireFaits, retirerGabarit } from '../src/lib/faits-pratiques';

export const SOURCES_SANS_TEXTE = ['labos-rnsr', 'agendas-france', 'hsozkult'];
// Clés que la lecture d'une page remplace (heure_debut, heure_fin et journee_lieu peuvent venir du dédoublonnage : gardées).
export const CLES_PAGE = ['prix', 'gratuit', 'inscription', 'inscription_lien', 'visio_lien', 'journee_debut', 'journee_fin'];

const [action, fichier] = process.argv.slice(2);
const c = new pg.Client({ connectionString: process.env.ROLE_COLLECTE_MDP
  ? `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP)}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full`
  : process.env.DATABASE_URL });
await c.connect();
await c.query("select set_config('app.espace', 'chercheurs', false)");
const A_VENIR = `(coalesce(date_fin, date_debut) >= current_date or date_limite >= current_date)`;

if (action === 'liste') {
  const r = await c.query(`select id, lien, source from app.evenements where espace = 'chercheurs' and not masque and source = any($1::text[])
      and coalesce(texte_source, '') = '' and lien ~ '^https?://' and ${A_VENIR}
      ${process.argv.includes('--toutes') ? '' : "and not coalesce(faits, '{}'::jsonb) ? 'page'"} order by source, lien`, [SOURCES_SANS_TEXTE]);
  writeFileSync(fichier, JSON.stringify(r.rows));
  console.log(`${r.rowCount} fiches à relire.`);
} else if (action === 'ecrire') {
  const essai = process.argv.includes('--essai');
  const pages = new Map<string, { statut: string; texte: string; url: string }>();
  for (const l of readFileSync(fichier, 'utf8').split('\n')) { if (!l.trim()) continue; try { const p = JSON.parse(l); pages.set(p.id, p); } catch { /* ligne coupée */ } }
  const ok = [...pages].filter(([, p]) => p.statut === 'ok' && p.texte).map(([id]) => id);
  const evts = (await c.query(`select id, titre, type, source, resume, acces, jauge, lien, to_char(date_debut,'YYYY-MM-DD') date_debut,
      to_char(date_fin,'YYYY-MM-DD') date_fin, to_char(date_limite,'YYYY-MM-DD') date_limite, array(select to_char(s,'YYYY-MM-DD') from unnest(seances) s order by s) seances,
      heure_debut, prix, gratuit, lieu, ville, en_ligne, visio
    from app.evenements where id = any($1::text[]) and coalesce(texte_source, '') = ''`, [ok])).rows;
  const jour = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date());
  const compte: Record<string, number> = {};
  const ids: string[] = [], faits: string[] = [];
  const lues = evts.map(e => { const p = pages.get(e.id)!; let hote = ''; try { hote = new URL(p.url).host; } catch { /* adresse illisible */ }
    return { id: e.id, hote, f: lireFaits({ ...e, texte_source: p.texte }) as Record<string, unknown> }; });
  const { retires } = retirerGabarit(lues);
  for (const { id, f } of lues) {
    for (const k of Object.keys(f)) compte[k] = (compte[k] ?? 0) + 1;
    ids.push(id); faits.push(JSON.stringify({ ...f, page: jour }));
  }
  console.log(`${retires} faits de gabarit retirés (même valeur sur la moitié des pages d'un site).`);
  if (!essai) for (let i = 0; i < ids.length; i += 500) {
    // Le dédoublonnage a pu poser l'heure ou le lieu d'une fiche en trop : gardés si la page n'en dit rien.
    await c.query(`update app.evenements e set faits = (coalesce(e.faits, '{}'::jsonb) - $3::text[]) || v.f, faits_lus_le = now()
      from (select unnest($1::text[]) id, unnest($2::jsonb[]) f) v where e.id = v.id`, [ids.slice(i, i + 500), faits.slice(i, i + 500), CLES_PAGE]);
  }
  const statuts: Record<string, number> = {};
  for (const p of pages.values()) statuts[p.statut] = (statuts[p.statut] ?? 0) + 1;
  console.log(`${pages.size} pages (${Object.entries(statuts).map(([k, n]) => `${k} ${n}`).join(', ')}) ; ${evts.length} fiches${essai ? ' (essai, rien écrit)' : ' écrites'} : ${Object.entries(compte).map(([k, n]) => `${k} ${n}`).join(', ') || 'aucun fait'}.`);
} else {
  console.log('Usage : faits-pages.ts liste <fiches.json> | ecrire <pages.jsonl> [--essai]');
}
await c.end();
