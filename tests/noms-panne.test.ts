// Suggestions de noms (28/12/2026) : un annuaire qui ne répond pas ne fait plus attendre chaque frappe jusqu'au bout du
// budget. Sans réseau : fetch simulé (theses.fr muet jusqu'à l'abandon, OpenAlex en 50 ms).
// Usage : npx tsx tests/noms-panne.test.ts
import { proposerNoms, santeAnnuaire, remettreAnnuaires, DELAI_THESES_MS, type Temps } from '../src/lib/noms-propositions';
let ok = 0, ko = 0;
const v = (c: boolean, m: string) => { if (c) { ok++; console.log('OK', m); } else { ko++; console.log('ÉCHEC', m); } };
let thesesRepond = false, appelsTheses = 0;
const vivant = setInterval(() => {}, 1000);   // AbortSignal.timeout ne garde pas le processus en vie
globalThis.fetch = (async (u: string, o: { signal?: AbortSignal }) => {
  if (String(u).includes('theses.fr')) {
    appelsTheses++;
    if (thesesRepond) return new Response(JSON.stringify({ personnes: [{ prenom: 'Corine', nom: 'Pelluchon', disciplines: ['Philosophie'], etablissements: ['Paris 1'] }] }));
    return new Promise((_, ko) => o.signal?.addEventListener('abort', () => ko(Object.assign(new Error('délai'), { name: 'TimeoutError' }))));
  }
  await new Promise(r => setTimeout(r, 50));
  return new Response(JSON.stringify({ results: [{ display_name: 'Corine Pelluchon', works_count: 40, hint: 'Université Gustave Eiffel' }] }));
}) as any;
const saisir = async (q: string) => { const temps: Temps = []; const t = Date.now(); const r = await proposerNoms(q, new Map(), undefined, temps); return { ms: Date.now() - t, r, temps }; };

remettreAnnuaires();
const a = await saisir('corine pel');
v(a.ms >= DELAI_THESES_MS - 100 && a.ms < DELAI_THESES_MS + 400, `1re frappe, theses.fr muet : attendu 1,5 s au plus au lieu du budget entier de 2,5 s (${a.ms} ms)`);
v(a.temps.some(x => x.source === 'theses' && x.issue === 'echec'), 'issue « echec » notée pour Server-Timing');
const b = await saisir('corine pell');
v(b.ms < DELAI_THESES_MS + 400, `2e frappe : 1,5 s au plus (${b.ms} ms)`);
v(santeAnnuaire('theses').enPanne, 'après deux échecs de suite, theses.fr est mis de côté');
const c = await saisir('corine pellu');
v(c.ms < 400, `3e frappe : réponse sans attendre theses.fr (${c.ms} ms)`);
v(c.r.some(n => n.nom === 'Corine Pelluchon'), 'OpenAlex répond toujours');
v(c.temps.some(x => x.source === 'theses' && x.issue === 'panne'), 'issue « panne » notée');
const avant = appelsTheses;
await saisir('corine pellucho');
v(appelsTheses === avant, 'pas de nouvel essai dans la minute qui suit');
// theses.fr revient : l'essai en arrière-plan (une fois par minute) le remet en service.
thesesRepond = true;
v(santeAnnuaire('theses').essai > 0, 'un essai en arrière-plan est parti à la 3e frappe');
remettreAnnuaires();
const d = await saisir('jean dupo');
v(d.temps.some(x => x.source === 'theses' && x.issue === 'ok') && !santeAnnuaire('theses').enPanne, 'theses.fr répond : en service, sans panne');
clearInterval(vivant);
console.log(`${ok} OK, ${ko} ÉCHEC`);
if (ko) process.exit(1);
