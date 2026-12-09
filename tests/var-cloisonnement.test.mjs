// Cloisonnement des pages du Var (09/12/2026), sur un serveur lancé (dev ou preview). Aucune lecture de la base.
//  - sur l'hôte du Var : /, /bienvenue, /reglages, /var/mail répondent et parlent de sorties ;
//  - sur l'hôte des chercheurs : /var, /var/bienvenue, /var/reglages, /var/mail sont introuvables (404),
//    /bienvenue et /reglages restent ceux des chercheurs (jamais une page du Var) ;
//  - le profil du Var (cookie aa_var) ne change rien chez les chercheurs.
// Usage : node tests/var-cloisonnement.test.mjs [port]   (défaut 4797 ; code de sortie 1 au moindre écart)
import http from 'node:http';

const PORT = Number(process.argv[2] || 4797);
let echecs = 0;
const ok = (cond, msg) => { console.log((cond ? 'ok    ' : 'ÉCHEC ') + msg); if (!cond) echecs++; };
const get = (hote, chemin, cookie = '') => new Promise((res, rej) => {
  const r = http.get({ host: '127.0.0.1', port: PORT, path: chemin, headers: { Host: `${hote}:${PORT}`, ...(cookie ? { Cookie: cookie } : {}) } }, (rep) => {
    let corps = ''; rep.setEncoding('utf8'); rep.on('data', d => corps += d); rep.on('end', () => res({ code: rep.statusCode, lieu: rep.headers.location || '', corps }));
  });
  r.on('error', rej); r.setTimeout(30000, () => r.destroy(new Error('délai')));
});
const VAR = 'var.localhost', CH = 'localhost';
const PROFIL = 'aa_var=' + encodeURIComponent(JSON.stringify({ commune: '83070', trajet: 45, fait: true }));

let r = await get(VAR, '/');
ok(r.code === 302 && r.lieu.endsWith('/bienvenue'), 'Var, première visite : renvoi vers /bienvenue');
r = await get(VAR, '/', PROFIL);
ok(r.code === 200 && r.corps.includes('Ce week-end') && r.corps.includes('Le Lavandou'), 'Var, agenda : trajets depuis Le Lavandou');
ok(!/auxaguets\.org\/connexion|Mes sujets/.test(r.corps), 'Var, agenda : rien des chercheurs');
r = await get(VAR, '/bienvenue');
ok(r.code === 200 && r.corps.includes("D'où partez-vous"), 'Var, /bienvenue : première question');
r = await get(VAR, '/reglages', PROFIL);
ok(r.code === 200 && r.corps.includes('Le Lavandou'), 'Var, /reglages : commune du profil');
r = await get(VAR, '/var/mail', PROFIL);
ok(r.code === 200 && r.corps.includes('<table') && r.corps.includes('Lavandou'), 'Var, /var/mail : rendu HTML (aucun envoi)');

r = await get(VAR, '/var/interets?q=jazz');
ok(r.code === 200 && JSON.parse(r.corps).propositions.some(p => p.code === 'musique.jazz'), 'Var, /var/interets : autocomplétion des centres d\'intérêt');
r = await get(VAR, '/var/lieux?q=collob');
ok(r.code === 200 && JSON.parse(r.corps).lieux.some(l => l.nom === 'Collobrières'), 'Var, /var/lieux : suggestions de lieux');
for (const chemin of ['/var', '/var/bienvenue', '/var/reglages', '/var/mail', '/var/interets?q=jazz', '/var/lieux?q=hy']) {
  r = await get(CH, chemin, PROFIL);
  ok(r.code === 404, `chercheurs, ${chemin} : 404 (${r.code})`);
}
for (const chemin of ['/bienvenue', '/reglages', '/']) {
  r = await get(CH, chemin, PROFIL);
  ok(!r.corps.includes("D'où partez-vous") && !r.corps.includes('Ce week-end') && !r.corps.includes('Aux aguets Var'), `chercheurs, ${chemin} : aucune page du Var (${r.code})`);
}

console.log(echecs ? `\n${echecs} ÉCHEC(S)` : '\nTout est bon.');
process.exit(echecs ? 1 : 0);
