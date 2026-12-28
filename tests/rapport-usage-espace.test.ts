// Rapport d'usage (28/12/2026) : un seul espace à la fois, dates des mails en français, envois rangés par semaine, noms
// de boutons canoniques (sans les marques d'état « -carte » de l'inventaire). Sans base : requêtes simulées.
// Usage : npx tsx tests/rapport-usage-espace.test.ts
import { calculerRapport, rendreTexte, canonique } from '../src/lib/rapport-usage';
let ok = 0, ko = 0;
const v = (c: boolean, m: string) => { if (c) { ok++; console.log('OK', m); } else { ko++; console.log('ÉCHEC', m); } };

// Requêtes notées : chaque lecture d'une table qui porte un espace doit le filtrer, avec la valeur demandée.
const vues: { sql: string; p: unknown[] }[] = [];
const semaine = (j: string) => { const [a, m, d] = j.split('-').map(Number); return new Date(a, m - 1, d); };  // comme node-postgres
const q = async (sql: string, p: unknown[] = []) => {
  vues.push({ sql, p });
  if (sql.includes('from auth."user"')) return [{ id: 'u1', email: 'emeline@univ.fr', inscrit_le: '2026-12-02T10:00:00Z', sujets: 3, personnes: 0, labos: 1, postes: 1, depart_libelle: 'Nîmes' }];
  if (sql.includes('semaine::text lot')) return [{ lot: '2026-12-07', n: 1 }];
  if (sql.includes('from app.envois')) return ['2026-12-07', '2026-12-28', '2026-12-14', '2026-12-21'].map(j => ({ user_id: 'u1', semaine: semaine(j), envoye_le: new Date(j + 'T07:00:00Z'), n: 10 }));
  if (sql.includes('from app.ouvertures_mail')) return [{ lot: '2026-12-07', n: 4 }];
  if (sql.includes("type in ('clic', 'choix')")) return [{ k: '/agenda|lien:/sources?-carte' }];
  return [];
};
const inventaire = { elements: [
  { page: '/agenda', nom: 'lien:/sources' }, { page: '/agenda', nom: 'lien:/sources?-carte' }, { page: '/agenda', nom: 'lien:/sources?-vue' },
  { page: '/agenda', nom: 'marque-site:/agenda?-enregistres' }, { page: '/agenda', nom: 'lien:/agenda?vue=liste' }, { page: '/agenda', nom: 'lien:/agenda?vue=liste&-carte' },
] };
const r = await calculerRapport(q, { espace: 'var', depuis: new Date('2026-12-01T00:00:00Z'), jusqua: new Date('2026-12-29T00:00:00Z'), inventaire });

const TABLES = /app\.(usage|avis|gouts|retours|envois|profils|mots_cles|personnes|jetons_agenda)\b/g;
const fautifs = vues.filter(x => (x.sql.match(TABLES) ?? []).length > (x.sql.match(/espace = \$\d/g) ?? []).length);
v(fautifs.length === 0, `toute lecture d'une table à espace filtre l'espace${fautifs.length ? ' ; sans filtre : ' + fautifs.map(x => x.sql.slice(0, 70)).join(' | ') : ''}`);
v(vues.filter(x => /espace = \$/.test(x.sql)).every(x => x.p.includes('var')), "l'espace demandé est bien passé à chaque requête");
v(!vues.some(x => /'chercheurs'|'var'/.test(x.sql)), 'aucun espace écrit en dur dans les requêtes');

const texte = rendreTexte(r);
v(!/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun) (Dec|Jan|Nov)\b/.test(texte), 'aucune date en anglais');
const l = texte.split('\n').find(x => x.includes('Mail de la semaine')) ?? '';
v(/lundi 7 décembre.*lundi 14 décembre.*lundi 21 décembre.*lundi 28 décembre/.test(l), 'envois en français et dans l’ordre des semaines : ' + l.slice(0, 160));
v(/envoi du lundi 7 décembre : 4 pour 1 mails/.test(texte), 'lot des ouvertures en français');

v(canonique('lien:/sources?-carte') === 'lien:/sources', 'marque d’état retirée');
v(canonique('marque-site:/agenda?-enregistres') === 'marque-site:/agenda', 'marque d’état retirée (marque du site)');
v(canonique('lien:/agenda?vue=liste&-carte') === 'lien:/agenda?vue=liste', 'paramètre posé gardé, marque retirée');
v(canonique('lien:/agenda?-sujet') === 'lien:/agenda?-sujet', 'retrait d’un filtre gardé (autre bouton)');
v(canonique('/agenda|lien:/agenda?vue=calendrier#cal') === '/agenda|lien:/agenda?vue=calendrier#cal', 'ancre gardée');
v(r.jamais.boutons.length === 2, 'inventaire dédoublonné (6 relevés, 3 boutons, 1 touché), clic ancien reconnu : ' + r.jamais.boutons.map(b => b.nom).join(', '));
console.log(`${ok} OK, ${ko} ÉCHEC`);
if (ko) process.exit(1);
