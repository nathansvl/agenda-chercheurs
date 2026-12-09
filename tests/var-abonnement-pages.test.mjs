// Pages du mail du jeudi du Var (09/12/2026) sur un serveur de dev branché sur une base JETABLE (migration 052 appliquée)
// avec MAIL_MODE=fichier : inscription depuis l'agenda, mail de confirmation écrit en fichier, page de confirmation (GET sans
// effet, POST qui confirme), gestion, désinscription en un clic (RFC 8058), effacement ; pages introuvables chez les
// chercheurs. Usage : node tests/var-abonnement-pages.test.mjs [port] (serveur lancé avant ; code 1 au moindre écart).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const PORT = Number(process.argv[2] || 4797);
const VAR = 'var.localhost', CH = 'localhost';
let echecs = 0;
const ok = (c, m) => { console.log((c ? 'ok    ' : 'ÉCHEC ') + m); if (!c) echecs++; };
const req = (hote, chemin, { methode = 'GET', corps = null, cookie = '', origine = true } = {}) => new Promise((res, rej) => {
  const h = { Host: `${hote}:${PORT}`, ...(cookie ? { Cookie: cookie } : {}) };
  if (corps !== null) { h['Content-Type'] = 'application/x-www-form-urlencoded'; h['Content-Length'] = Buffer.byteLength(corps); if (origine) h.Origin = `http://${hote}:${PORT}`; }
  const r = http.request({ host: '127.0.0.1', port: PORT, path: chemin, method: methode, headers: h }, (rep) => {
    let d = ''; rep.setEncoding('utf8'); rep.on('data', x => d += x);
    rep.on('end', () => res({ code: rep.statusCode, lieu: rep.headers.location || '', corps: d, cookies: [].concat(rep.headers['set-cookie'] || []) }));
  });
  r.on('error', rej); if (corps !== null) r.write(corps); r.end();
});
const DOSSIER = path.resolve('.mails');
const mails = () => fs.existsSync(DOSSIER) ? fs.readdirSync(DOSSIER).filter(f => f.endsWith('.txt')).sort() : [];
const t = Date.now();
const adr = `essai-page-${t}@exemple.org`;
// Profil du navigateur (cookie aa_var) : on passe par les réglages comme une vraie personne.
const profil = 'aa_var=' + encodeURIComponent(JSON.stringify({ v: 1, depart: { nom: 'Hyères', lat: 43.12, lon: 6.13 }, interets: ['mer', 'musique'], fait: true }));

// Cloisonnement : rien chez les chercheurs
for (const c of ['/abonnement', '/abonnement/confirmer?a=x&j=y', '/abonnement/gerer?a=x&j=y'])
  ok((await req(CH, c)).code === 404, `chercheurs : ${c} introuvable`);

// Agenda : la ligne d'inscription est là ; après le premier passage, elle est en tête
let r = await req(VAR, '/', { cookie: profil });
ok(r.code === 200 && r.corps.includes('action="/abonnement"') && r.corps.includes('Recevoir le jeudi'), 'agenda : une ligne, un champ, un bouton');
r = await req(VAR, '/?bienvenue=1', { cookie: profil });
ok(r.corps.includes("Recevoir ce programme chaque jeudi") && r.corps.indexOf("ij-accueil") < r.corps.indexOf("<section class=\"ag-semaine"), 'fin du premier passage : inscription proposée en tête');
r = await req(VAR, '/reglages', { cookie: profil });
ok(r.code === 200 && r.corps.includes('action="/abonnement"'), 'réglages : inscription dans la section du mail');

// Inscription : adresse fausse, puis vraie
r = await req(VAR, '/abonnement', { methode: 'POST', corps: 'email=pas-une-adresse', cookie: profil });
ok(r.code === 200 && r.corps.includes('ne semble pas complète'), 'adresse incomplète : message clair');
const avant = mails().length;
r = await req(VAR, '/abonnement', { methode: 'POST', corps: 'email=' + encodeURIComponent(adr), cookie: profil });
ok(r.code === 303 && r.lieu.includes('/abonnement?envoye=1'), 'inscription : renvoi vers « regardez votre boîte »');
const nouveaux = mails().slice(avant);
const txt = nouveaux.map(f => fs.readFileSync(path.join(DOSSIER, f), 'utf8')).find(x => x.includes(adr)) || '';
ok(txt.includes('De : Aux aguets Var') && txt.includes('Confirmez votre inscription'), 'mail de confirmation écrit (expéditeur Aux aguets Var)');
const lienC = (txt.match(/https?:\/\/[^\s]+\/abonnement\/confirmer\?a=[^\s]+/) || [''])[0];
ok(lienC, 'mail : lien de confirmation signé');
const cheminC = lienC.replace(/^https?:\/\/[^/]+/, '');

// Confirmation : le GET (antivirus) ne confirme pas ; le POST confirme et pose le cookie
r = await req(VAR, cheminC);
ok(r.code === 200 && r.corps.includes('Je confirme'), 'lien ouvert : page avec un bouton, rien de confirmé');
const faux = cheminC.replace(/j=[^&]+/, 'j=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
ok((await req(VAR, faux, { methode: 'POST', corps: '' })).corps.includes("n'est pas valable"), 'signature fausse : refusée');
r = await req(VAR, cheminC, { methode: 'POST', corps: '' });
ok(r.code === 200 && r.corps.includes("C'est confirmé"), 'confirmation par le bouton');
const abo = r.cookies.find(c => c.startsWith('aa_var_abo='))?.split(';')[0] || '';
ok(abo && r.cookies.find(c => c.startsWith('aa_var_abo=')).includes('HttpOnly'), 'cookie aa_var_abo signé et HttpOnly');
const gerer = (r.corps.match(/href="(\/abonnement\/gerer\?a=[^"]+)"/) || [])[1]?.replace(/&amp;/g, '&') || '';
ok(gerer, 'lien de gestion proposé');

// Une seconde demande pour la même adresse : même réponse, mail « vous recevez déjà »
const av2 = mails().length;
r = await req(VAR, '/abonnement', { methode: 'POST', corps: 'email=' + encodeURIComponent(adr.toUpperCase()), cookie: profil });
const txt2 = mails().slice(av2).map(f => fs.readFileSync(path.join(DOSSIER, f), 'utf8')).join('');
ok(r.lieu.includes('envoye=1') && txt2.includes('recevez déjà'), 'adresse déjà inscrite : même réponse à l’écran, rappel par mail');

// L'agenda d'un abonné montre « Gérer mon abonnement » au lieu du formulaire
r = await req(VAR, '/', { cookie: profil + '; ' + abo });
ok(r.corps.includes('Gérer mon abonnement') && !r.corps.includes('Recevoir le jeudi'), 'navigateur abonné : lien de gestion à la place du formulaire');

// Gestion
r = await req(VAR, gerer, { cookie: profil });
ok(r.code === 200 && r.corps.includes(adr) && r.corps.includes('Ne plus recevoir le mail'), 'gestion : adresse et bouton d’arrêt');
// Désinscription en un clic (POST sans Origin, comme Gmail)
r = await req(VAR, gerer, { methode: 'POST', corps: 'List-Unsubscribe=One-Click', origine: false });
ok(r.code === 200 && r.corps.includes('Désinscription faite'), 'désinscription en un clic (RFC 8058)');
r = await req(VAR, gerer);
ok(r.corps.includes('Vous ne recevez plus') && r.corps.includes('Recevoir de nouveau'), 'après désinscription : état et réabonnement proposé');
// Effacement
r = await req(VAR, gerer, { methode: 'POST', corps: 'action=effacer' });
ok(r.corps.includes('effacées de notre liste') || r.corps.includes('sont effacés'), 'effacement immédiat');
ok((await req(VAR, gerer)).corps.includes("n'existe plus"), 'après effacement : abonnement introuvable');

console.log(echecs ? `${echecs} écart(s)` : 'tout est bon');
process.exit(echecs ? 1 : 0);
