import { defineMiddleware } from 'astro:middleware';
import { auth } from './lib/auth';
import { etatInstance } from './lib/chaud';
import { nouveauChrono, sousChrono, poser, horsChrono } from './lib/chrono';
import { demarrer } from './lib/demarrage';

// 21/12/2026 : l'agenda préparé au build est relu dès la naissance de l'instance (src/lib/demarrage.ts).
demarrer();
import { prechargerEtat } from './lib/etat-prepare';
import { langueDepuis, traduire, type Langue } from './i18n';
import { estPassagere, pool } from './lib/db';
import { pageIndisponible } from './lib/indisponible';
import { noter, paramsSurs } from './lib/usage';
import { waitUntil } from '@vercel/functions';
import { dansEspace, espaceDeHote, espaceCourant } from './lib/espace';
import { entetesDe } from './lib/entetes';
import { pageChercheursSeulement } from './lib/routes-espaces';

// En-têtes de sécurité (S7) posés sur chaque réponse : src/lib/entetes.ts (SEC06, 14/12/2026 : les mêmes valeurs sont
// posées par vercel.json sur les fichiers statiques et la coque prérendue, que le middleware ne voit pas).

// Coque de l'agenda (07/12/2026, pages/coque-agenda) : le document statique de la langue, coupé au repère #fin-coque, gardé
// en mémoire par instance (servi par le CDN, environ 10 Ko). Un échec n'est pas gardé : le prochain appel réessaie.
const coques = new Map<string, Promise<string | null>>();
function coqueAgenda(origine: string, l: Langue) {
  let p = coques.get(l);
  if (!p) {
    p = fetch(`${origine}/coque-agenda/${l}/`, { signal: AbortSignal.timeout(2000) })
      .then(async r => { if (!r.ok) throw new Error('coque ' + r.status); const h = await r.text(); const i = h.indexOf('<template id="fin-coque"'); if (i < 0) throw new Error('coque sans repère'); return h.slice(0, i); })
      .catch(e => { console.error('coque :', (e as Error).message); coques.delete(l); return null; });
    coques.set(l, p);
  }
  return p;
}
const attendre = (ms: number) => new Promise<null>(r => setTimeout(() => r(null), ms));
const COQUE_MS = Number(process.env.COQUE_MS ?? 300);

// 049 (espaces, 08/12/2026) : l'espace se lit dans le nom d'hôte (var.auxaguets.org : « var », tout le reste :
// « chercheurs ») et toute la requête tourne dedans (src/lib/espace.ts) ; commeUtilisateur le pose dans la base.
export const onRequest = defineMiddleware((ctx, next) => {
  const espace = espaceDeHote(ctx.url.hostname, import.meta.env.DEV);
  ctx.locals.espace = espace;
  return dansEspace(espace, () => traiter(ctx, next));
});

const traiter: Parameters<typeof defineMiddleware>[0] = async (ctx, next) => {
  // 21/12/2026 : instance neuve ou non à l'arrivée de la requête, et âge du processus (repères de /agenda, chrono.ts).
  const tArrivee = performance.now(), neuve = !etatInstance.agendaPret;
  // 21/12/2026 : instance neuve, la coque de l'agenda est demandée dès l'arrivée (avant la session), pour qu'elle soit là
  // quand la page la réclame (0,3 s d'attente mesurées en production quand elle n'était demandée qu'après).
  if (neuve && ctx.url.pathname === '/agenda' && ctx.request.method === 'GET' && /session_token/.test(ctx.request.headers.get('cookie') ?? '')
    && ctx.request.headers.get('sec-fetch-dest') === 'document') void coqueAgenda(ctx.url.origin, langueDepuis(ctx.request, ctx.cookies.get('langue')?.value));
  // 14/12/2026 (relecture de l'état d'une instance neuve) : l'agenda préparé au build est lu et décompressé en tâche de fond
  // dès maintenant, pendant la session et la lecture du profil ; le tri n'aura plus qu'à le désérialiser.
  if (!etatInstance.agendaPret && ctx.locals.espace === 'chercheurs'
    && (ctx.url.pathname === '/agenda' || ctx.url.pathname === '/api/reveil' || ctx.url.pathname.startsWith('/api/cron/'))) void prechargerEtat();
  // Déclencheur Vercel Cron (01/12/2026) et réveil de l'instance (07/12/2026) : ni session ni langue, aucune lecture de la base.
  if (ctx.url.pathname.startsWith('/api/cron/') || ctx.url.pathname === '/api/reveil') {
    ctx.locals.user = null; ctx.locals.session = null;
    const r = await next();
    for (const [k, v] of Object.entries(entetesDe(ctx.locals.espace))) r.headers.set(k, v);
    return r;
  }
  // Coque de l'agenda (07/12/2026) : page statique construite au build, sans session ni en-têtes de requête.
  if (ctx.url.pathname.startsWith('/coque-agenda/')) {
    ctx.locals.user = null; ctx.locals.session = null;
    const r = await next();
    for (const [k, v] of Object.entries(entetesDe(ctx.locals.espace))) r.headers.set(k, v);
    return r;
  }
  // 28/12/2026 (N22, étanchéité stricte) : sur un autre espace que les chercheurs, une page des chercheurs sans version
  // propre (comment ça marche, qui est derrière, soutenir…) renvoie vers /bienvenue, jamais vers leur contenu.
  if (ctx.locals.espace !== 'chercheurs' && pageChercheursSeulement(ctx.url.pathname)) {
    const r = ctx.redirect('/bienvenue', 302);
    for (const [k, v] of Object.entries(entetesDe(ctx.locals.espace))) r.headers.set(k, v);
    return r;
  }
  const cookieLangue = ctx.cookies.get('langue')?.value;
  const l: Langue = langueDepuis(ctx.request, cookieLangue);
  const api = ctx.url.pathname.startsWith('/api/');
  const calme = () => { const r = pageIndisponible(l, api); for (const [k, v] of Object.entries(entetesDe(ctx.locals.espace))) r.headers.set(k, v); return r; };

  // Passe 3 (P3-04, 01/12/2026) : une session illisible (base lente ou coupée) n'est pas une déconnexion. Avant, l'erreur
  // donnait « pas de session » : renvoi à l'accueil comme déconnecté (P9). Un second essai, puis, si la personne a une
  // session (cookie présent), la page calme « Un instant » au lieu de la traiter en inconnue.
  // Essai en local seulement (travail/test_panne_p3.py) : l'en-tête x-simuler-panne imite une panne de Neon.
  const simulee = import.meta.env.DEV ? ctx.request.headers.get('x-simuler-panne') : null;
  const panne = () => Promise.reject(Object.assign(new Error('Query read timeout'), {}));
  const lire = () => simulee === 'session' ? panne() as never : auth.api.getSession({ headers: ctx.request.headers });
  let session: Awaited<ReturnType<typeof lire>> = null;
  const tSession = performance.now();
  try { session = await lire(); }
  catch (e) {
    try { await new Promise(r => setTimeout(r, 400)); session = await lire(); }
    catch (e2) {
      console.error('session illisible :', (e2 as Error).message);
      if (/session_token/.test(ctx.request.headers.get('cookie') ?? '')) return calme();
    }
  }
  // Better Auth peut aussi rendre « pas de session » sur une panne qu'il a rattrapée : avec un cookie de session, on vérifie
  // que la base répond (une requête minuscule, seulement dans ce cas rare) avant de traiter la personne en inconnue.
  if (!session && /session_token/.test(ctx.request.headers.get('cookie') ?? '')) {
    const ok = await pool('role_auth').query('select 1').then(() => true, () => false);
    if (!ok) return calme();
  }
  ctx.locals.user = session?.user ?? null;
  ctx.locals.session = session?.session ?? null;

  ctx.locals.langue = l;
  ctx.locals.t = traduire(l);
  const param = new URL(ctx.request.url).searchParams.get('lang');
  if (param === l && cookieLangue !== l) ctx.cookies.set('langue', l, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' });

  // P3-04 : une panne passagère de la base pendant le calcul d'une page donne la page calme (jamais la pile du code ni
  // l'anglais du serveur) ; les autres erreurs suivent leur cours (page 500 du site).
  // Suivi (07/12/2026, 043) : temps serveur par route, erreurs serveur et pannes de la base. Seulement pour un compte
  // connecté (la base est déjà réveillée), un lien venu du mail, une erreur ou une réponse lente : un robot sans session
  // ne réveille jamais Neon pour être compté. Écrit après la réponse (waitUntil), jamais pour /api/usage lui-même.
  const t0 = performance.now();
  (ctx.locals as any).t0 = t0;   // 07/12/2026 : repères de durée de /agenda (suiviInfo.l), mesure du démarrage à froid
  const chemin = ctx.url.pathname;
  // 08/12/2026 : travaux qu'une page remet à après son envoi complet (apresEnvoi, plus bas).
  // 11/12/2026 : aussi le détail d'une fiche (index de la recherche préparé après l'envoi, voir api/fiche/[id].astro).
  if (chemin === '/agenda' || chemin.startsWith('/api/fiche/')) ctx.locals.apresEnvoi = [];
  // LOG07 (revue du 14/12/2026) : la suite de la page légère (en-tête X-Suite-Agenda, public/suite-agenda.js) redemande
  // /agenda en arrière-plan ; elle n'est pas un second chargement de page (les erreurs restent notées).
  const suiteAgenda = ctx.request.headers.get('x-suite-agenda') === '1';
  // 28/12/2026 : une réécriture (Astro.rewrite : / vers /var, /bienvenue vers /var/bienvenue sur un autre espace) repasse
  // par ce middleware ; la page était notée deux fois (« / » et « /var » au même instant). Seul le passage d'origine compte.
  // originPathname porte une barre finale selon la configuration (« /agenda/ » pour /agenda) : comparée sans elle.
  const sansBarre = (p: string) => p.replace(/\/+$/, '') || '/';
  const reecrite = !!ctx.originPathname && sansBarre(ctx.originPathname) !== sansBarre(chemin);
  const suivre = chemin !== '/api/usage' && !chemin.startsWith('/api/o/') && !reecrite;
  const route = (ctx as any).routePattern ?? chemin;
  const noterErreur = (e: unknown) => {
    if (suivre) noter(ctx.locals.user?.id ?? null, { type: estPassagere(e) ? 'base_indisponible' : 'erreur_serveur', cible: route, page: chemin,
      valeur: { m: ctx.request.method, message: String((e as Error)?.message ?? e).slice(0, 180) }, duree_ms: performance.now() - t0 });
  };
  const noterReponse = (r: Response, coque = false) => {
    if (!suivre || (suiteAgenda && r.status < 500)) return;
    const ms = performance.now() - t0;
    const doc = !api && (r.headers.get('content-type') ?? '').includes('text/html');
    const depuisMail = ctx.url.searchParams.get('src') === 'mail';
    if (ctx.locals.user || depuisMail || r.status >= 500 || ms > 2000) {
      const info = (ctx.locals as any).suiviInfo;
      noter(ctx.locals.user?.id ?? null, {
        type: r.status >= 500 ? 'erreur_serveur' : depuisMail ? 'clic_mail' : doc ? 'page' : 'requete',
        cible: route, page: chemin, duree_ms: ms,
        valeur: { m: ctx.request.method, s: r.status, p: paramsSurs(ctx.url), ...(info ? { i: info } : {}), ...(coque ? { coque: 1 } : {}) },
      });
    }
  };
  // Lenteur de /agenda (07/12/2026, 13 s chez une utilisatrice sur une instance neuve) : pour une arrivée directe (lien du
  // mail, adresse tapée, rechargement : ni le cookie aa_nav posé par chargement.js, ni une requête de script), si la page
  // n'est pas prête en 300 ms, la coque statique part tout de suite et la page suit dans le même flux (coque-agenda).
  // Une page prête à temps part telle quelle : jamais de squelette pour une page rapide. COQUE_MS=off la coupe.
  const avecCoque = chemin === '/agenda' && ctx.request.method === 'GET' && !!ctx.locals.user && process.env.COQUE_MS !== 'off'
    && ctx.request.headers.get('sec-fetch-dest') === 'document' && !ctx.cookies.has('aa_nav') && !ctx.url.searchParams.has('bienvenue');
  // Effacé seulement par l'agenda lui-même : un formulaire (code de connexion, accueil) pose aa_nav, son POST renvoie vers
  // /agenda, et ce GET doit encore le voir, sinon la coque partirait devant un simple renvoi.
  if (chemin === '/agenda' && ctx.request.method === 'GET' && ctx.cookies.has('aa_nav')) ctx.cookies.delete('aa_nav', { path: '/' });
  // Instance neuve (mesuré le 07/12/2026 en production : 5,2 s de calcul) : le calcul du tri est synchrone et bloque tout,
  // le minuteur des 300 ms ne sonnerait qu'après lui. La coque part donc d'emblée, et l'agenda attend, juste avant son
  // calcul (locals.avantCalcul), qu'elle soit écrite.
  const froid = avecCoque && !etatInstance.agendaPret;
  let coquePartie: () => void = () => {};
  if (froid) {
    const partie = new Promise<void>(r => { coquePartie = r; });
    ctx.locals.avantCalcul = () => Promise.race([partie, attendre(2500).then(() => {})]);
  }
  // 21/12/2026 (lenteur, repères fins) : la page de l'agenda tourne dans un chronomètre (src/lib/chrono.ts) que le tri et la
  // base remplissent ; ses repères deviennent valeur.i.l du journal. ses : lecture de la session (avant t0) ; avant : arrivée
  // jusqu'à t0 ; up : âge du processus en s ; neuve : agenda pas encore chargé sur cette instance à l'arrivée.
  const chrono = chemin === '/agenda' ? nouveauChrono(t0) : null;
  // bt : âge de l'instance (ms) quand la préparation de naissance a fini, -1 si elle tournait encore à l'arrivée, absent sinon.
  const dem = etatInstance.demarrage;
  if (chrono) poser(chrono, { ses: Math.round(t0 - tSession), avant: Math.round(t0 - tArrivee), up: Math.round(process.uptime()), neuve: neuve ? 1 : 0, ...(dem ? { bt: dem.fini ?? -1, bl: dem.lance } : {}) });
  (ctx.locals as any).chrono = chrono;
  const pPage: Promise<Response> = simulee === 'page' ? panne() as never : chrono ? sousChrono(chrono, () => next()) : next();
  if (froid) {
    const coque = await Promise.race([coqueAgenda(ctx.url.origin, l), attendre(1500)]);
    if (coque) return apresEnvoi(enCoque(coque, pPage, noterReponse, noterErreur, calme, coquePartie), ctx.locals.apresEnvoi);
    coquePartie();
  } else if (avecCoque) {
    const pCoque = coqueAgenda(ctx.url.origin, l);
    const pret = await Promise.race([pPage.then(() => true, () => true), attendre(COQUE_MS)]);
    const coque = pret ? null : await Promise.race([pCoque, attendre(150)]);
    if (coque) return apresEnvoi(enCoque(coque, pPage, noterReponse, noterErreur, calme), ctx.locals.apresEnvoi);
  }
  let reponse: Response;
  try { reponse = await pPage; }
  catch (e) {
    noterErreur(e);
    if (!estPassagere(e)) throw e;
    console.error('base indisponible :', ctx.url.pathname, (e as Error).message);
    return calme();
  }
  noterReponse(reponse);
  for (const [k, v] of Object.entries(entetesDe(ctx.locals.espace))) reponse.headers.set(k, v);
  return apresEnvoi(reponse, ctx.locals.apresEnvoi);
};

// Travaux remis à après l'envoi (08/12/2026, lenteur de /agenda à froid, ETAT-DE-L-ART.md « Premier /agenda à froid ») :
// l'index de la recherche se construisait par un minuteur de 50 ms, donc PENDANT les requêtes qui suivent dans la même page,
// et bloquait le processus 2,9 s (mesuré en production entre les repères « recherche » et « calendrier »). La page en garde
// la liste dans locals.apresEnvoi ; ils partent quand son dernier octet est écrit, ou quand le visiteur ferme la connexion
// (au plus tard 30 s après, filet), et la fonction reste en vie le temps qu'ils finissent (waitUntil).
function apresEnvoi(r: Response, taches: (() => unknown)[] | undefined): Response {
  if (!taches) return r;
  let fini: () => void = () => {};
  const tout = new Promise<void>(ok => { fini = ok; });
  try { waitUntil(tout); } catch { /* hors Vercel */ }
  let lance = false;
  const lancer = () => {
    if (lance) return; lance = true;
    setTimeout(() => {
      Promise.allSettled(taches.splice(0).map(t => { try { return horsChrono(t); } catch (e) { return Promise.reject(e); } }))
        .then(rs => { for (const x of rs) if (x.status === 'rejected') console.error('après envoi :', (x.reason as Error)?.message ?? x.reason); })
        .finally(fini);
    }, 0);
  };
  const filet = setTimeout(lancer, 30_000);
  const finir = () => { clearTimeout(filet); lancer(); };
  if (!r.body) { finir(); return r; }
  const lu = r.body.getReader();
  const flux = new ReadableStream<Uint8Array>({
    async pull(ctrl) {
      try {
        const { done, value } = await lu.read();
        if (done) { ctrl.close(); finir(); } else ctrl.enqueue(value);
      } catch (e) { finir(); ctrl.error(e); }
    },
    cancel(raison) { finir(); return lu.cancel(raison); },
  });
  return new Response(flux, { status: r.status, statusText: r.statusText, headers: r.headers });
}

// Flux « coque puis page » (07/12/2026) : la coque jusqu'à son repère, puis le document de la page tel qu'Astro le produit.
// Le navigateur fond les balises <html>, <head> et <body> de la page dans celles de la coque ; un renvoi (accueil inachevé)
// devient un location.replace, une panne de la base la page calme, une autre erreur un rechargement. Les cookies posés
// par la page elle-même (filtres, ordre) ne partent pas dans ce cas : ils ne servent qu'après une navigation interne.
function enCoque(coque: string, pPage: Promise<Response>, noterReponse: (r: Response, coque?: boolean) => void,
  noterErreur: (e: unknown) => void, calme: () => Response, partie: () => void = () => {}): Response {
  const enc = new TextEncoder();
  const script = (js: string) => enc.encode(`<script>${js.replace(/</g, '\\u003c')}</script>`);
  const flux = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      // Le visiteur peut partir avant la fin (lien suivi, onglet fermé) : le flux est alors fermé, plus rien n'y entre.
      let ferme = false;
      const c = { enqueue(x: Uint8Array) { if (!ferme) try { ctrl.enqueue(x); } catch { ferme = true; } }, close() { if (!ferme) try { ctrl.close(); } catch {} } };
      c.enqueue(enc.encode(coque));
      // Laisse l'écriture partir sur le réseau avant que le calcul de l'agenda n'occupe le processus.
      setTimeout(partie, 30);
      try {
        const r = await pPage;
        noterReponse(r, true);
        const loc = r.headers.get('location');
        if (r.status >= 300 && r.status < 400 && loc) c.enqueue(script(`location.replace(${JSON.stringify(loc)})`));
        else if (r.body) { const lu = r.body.getReader(); for (;;) { const { done, value } = await lu.read(); if (done) break; c.enqueue(value); } }
      } catch (e) {
        noterErreur(e);
        console.error('agenda après la coque :', (e as Error)?.message ?? e);
        if (estPassagere(e)) c.enqueue(enc.encode(await calme().text()));
        // Rechargement sans coque (cookie aa_nav) : la page d'erreur normale s'affiche, jamais de boucle.
        else c.enqueue(script("document.cookie='aa_nav=1; path=/; max-age=15; samesite=lax';setTimeout(function(){location.reload()},1500)"));
      }
      c.close();
    },
  });
  const h = new Headers({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store' });
  for (const [k, v] of Object.entries(entetesDe(espaceCourant()))) h.set(k, v);
  return new Response(flux, { status: 200, headers: h });
}
