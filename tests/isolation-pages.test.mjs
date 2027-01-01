// Isolation des pages entre espaces (28/12/2026, N22 de l'essai R2 tour 2 ; étanchéité stricte, décision de Nathan), sur
// un serveur lancé (dev ou preview). Aucune lecture de la base par le test lui-même, aucun envoi.
// Parcourt toutes les routes publiques de src/pages (hors /api, /admin, /essais et routes à paramètres), plus des adresses
// inconnues, sur l'hôte de chaque espace :
//  - sur un autre espace que les chercheurs, chaque page est servie par une coque de cet espace (<body class="var…">) ou
//    renvoie vers /bienvenue ou / ; jamais le gabarit des chercheurs, ni leurs mots (tutoiement, « séminaire ») ;
//  - sur les chercheurs, aucune page ne sert une coque du Var ni « Aux aguets Var ».
// Usage : node tests/isolation-pages.test.mjs [port]   (défaut 4797 ; code de sortie 1 au moindre écart)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const PORT = Number(process.argv[2] || 4797);
let echecs = 0;
const ok = (cond, msg) => { console.log((cond ? 'ok    ' : 'ÉCHEC ') + msg); if (!cond) echecs++; };
const get = (hote, chemin, cookie = '') => new Promise((res, rej) => {
  const r = http.get({ host: '127.0.0.1', port: PORT, path: chemin, headers: { Host: `${hote}:${PORT}`, Accept: 'text/html', ...(cookie ? { Cookie: cookie } : {}) } }, (rep) => {
    let corps = ''; rep.setEncoding('utf8'); rep.on('data', d => corps += d); rep.on('end', () => res({ code: rep.statusCode, lieu: rep.headers.location || '', html: /text\/html/.test(rep.headers['content-type'] || ''), corps }));
  });
  r.on('error', rej); r.setTimeout(60000, () => r.destroy(new Error('délai')));
});

// Routes publiques lues dans src/pages : un fichier .astro ou .ts, sans paramètre ni dossier réservé.
const routes = [];
const parcourir = (d, base) => {
  for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    if (f.isDirectory()) { if (!['api', 'admin', 'essais', 'coque-agenda'].includes(f.name)) parcourir(path.join(d, f.name), `${base}/${f.name}`); continue; }
    if (!/\.(astro|ts)$/.test(f.name) || f.name.includes('[')) continue;
    const nom = f.name.replace(/\.(astro|ts)$/, '');
    if (['404', '500'].includes(nom)) continue;
    routes.push(nom === 'index' ? (base || '/') : `${base}/${nom}`);
  }
};
parcourir('src/pages', '');
const INCONNUES = ['/nimporte', '/comment', '/confidentialite', '/mentions-legales', '/contact', '/aide', '/plan-du-site', '/var/nimporte', '/abonnement/nimporte'];
const VAR = 'var.localhost', CH = 'localhost';
// Profil du Var déjà réglé, pour voir les pages et non le renvoi vers /bienvenue.
const PROFIL = 'aa_var=' + encodeURIComponent(JSON.stringify({ commune: '83070', trajet: 45, fait: true }));
const coqueVar = c => /<body class="var\b/.test(c);
// Gabarit des chercheurs (src/layouts/Page.astro) : son <html> porte les messages de l'agenda (data-ecarte…).
const gabaritChercheurs = c => /<html[^>]*\bdata-ecarte=/.test(c);
const sansCode = c => c.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '');
const motsChercheurs = c => /\b(ton agenda|tes sujets|séminaires?|colloques?|chercheurs?)\b/i.test(sansCode(c));

console.log(`${routes.length} routes publiques, ${INCONNUES.length} adresses inconnues`);
for (const chemin of [...routes, ...INCONNUES]) {
  const v = await get(VAR, chemin, PROFIL);
  const renvoi = v.code >= 300 && v.code < 400;
  const versVar = renvoi && /^(https?:\/\/[^/]+)?\/(bienvenue)?(\?|$)/.test(v.lieu);
  // Une page HTML du Var : jamais le gabarit ni les mots des chercheurs ; une page entière (avec <body>) a la coque du Var.
  // Les réponses qui ne sont pas des pages (JSON des suggestions, calendrier) ne sont jugées que sur leurs mots.
  const page = v.html && /<body/.test(v.corps);
  const bon = renvoi ? versVar : !gabaritChercheurs(v.corps) && !motsChercheurs(v.corps) && (!page || coqueVar(v.corps) || !/<html/.test(v.corps) || /Aux aguets Var|var@auxaguets/.test(v.corps));
  ok(bon, `Var ${chemin} : ${renvoi ? `renvoi vers ${v.lieu}` : `${v.code}, ${gabaritChercheurs(v.corps) ? 'gabarit des chercheurs' : coqueVar(v.corps) ? 'coque du Var' : page ? 'page sans coque' : 'pas une page'}${motsChercheurs(v.corps) ? ', mots des chercheurs' : ''}`}`);
  const c = await get(CH, chemin);
  ok(!coqueVar(c.corps) && !/Aux aguets Var/.test(sansCode(c.corps)), `chercheurs ${chemin} : ${c.code}${c.lieu ? ' vers ' + c.lieu : ''}, rien du Var`);
}
// robots.txt par domaine (01/01/2027) : servi en texte des deux côtés, avec les interdits propres à chaque espace.
for (const [hote, attendu, absent] of [[CH, '/reglages', '/abonnement/gerer'], [VAR, '/abonnement/gerer', '/reglages']]) {
  const r = await get(hote, '/robots.txt');
  ok(r.code === 200 && /^User-agent: \*/m.test(r.corps) && r.corps.includes(`Disallow: ${attendu}\n`) && !r.corps.includes(`Disallow: ${absent}\n`),
    `${hote === VAR ? 'Var' : 'chercheurs'} /robots.txt : ${r.code}, interdits de son espace`);
}
console.log(echecs ? `\n${echecs} échec(s)` : '\nisolation des pages : tout est bon');
process.exit(echecs ? 1 : 0);
