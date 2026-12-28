// Suivi d'usage de première main (07/12/2026, migration 043, ETAT-DE-L-ART.md « Suivi d'usage »). Aucun cookie, aucun
// stockage sur l'appareil, aucun tiers : les événements partent par lots vers /api/usage (sendBeacon), le serveur les
// rattache au compte connecté (sauf opposition dans les réglages, data-suivi-off) ou à personne.
// Ce qui est noté : pages vues, temps actif (onglet visible), clics et choix (nom tiré de data-suivi, sinon du bouton
// lui-même), recherche, ouverture d'une fiche et son temps de chargement, temps de chargement de la page (Navigation
// Timing, LCP), erreurs JavaScript (une fois chacune par page). Jamais le texte tapé dans un champ, sauf la recherche.
// K16 C (28/12/2026) : rang, rubrique et ordre de la fiche touchée ; fiche la plus basse affichée de la liste.
(function () {
  var d = document, h = d.documentElement;
  if (h.hasAttribute('data-suivi-off') || !('sendBeacon' in navigator) || window.__auxSuivi) return;
  window.__auxSuivi = true;
  var page = location.pathname, file = [], vus = {};
  var now = function () { return Date.now(); };
  function pousser(t, c, v, dur) {
    if (file.length >= 300) return;
    file.push({ t: t, c: String(c || '').slice(0, 160), p: page, v: v == null ? undefined : v, d: dur == null ? undefined : Math.round(dur), a0: now() });
    if (file.length >= 40) envoyer();
  }
  function envoyer() {
    while (file.length) {
      var t = now(), lot = file.splice(0, 50).map(function (x) { return { t: x.t, c: x.c, p: x.p, v: x.v, d: x.d, a: t - x.a0 }; });
      var corps = JSON.stringify({ e: lot }), ok = false;
      if (corps.length > 8000) { lot.forEach(function (x) { x.v = undefined; }); corps = JSON.stringify({ e: lot }); }
      try { ok = navigator.sendBeacon('/api/usage', new Blob([corps], { type: 'text/plain' })); } catch (e) {}
      if (!ok) try { fetch('/api/usage', { method: 'POST', body: corps, keepalive: true, credentials: 'same-origin' }); } catch (e) {}
    }
  }
  var compter = function () {}, tmE = null;
  function plusTard() { clearTimeout(tmE); tmE = setTimeout(envoyer, 2000); }
  window.AuxSuivi = { noter: pousser, envoyer: envoyer };

  // Nom stable d'un élément : data-suivi, sinon nom=valeur (boutons et cases), identifiant sans chiffres, attribut data-*,
  // classe, adresse du lien (segments variables remplacés par *). Exposé pour l'inventaire des boutons (travail/suivi).
  var IGNORER = /^data-(astro|suivi|n|nb|maj|bulle|t-|ico|libelle|titre|textes|referentiel|non|oui|ok|echec|copie|confirmer|focus|cle|type-cle|texte|valeur|vu|ephemere|annuler)/;
  var PARAMS = ['vue', 'ordre', 'loin', 'carte', 'ecartes', 'enregistres', 'format', 'gratuit', 'tout', 'completer'];
  function chemin(u) { return u.pathname.split('/').map(function (s) { return /\d/.test(s) || s.length > 24 ? '*' : s; }).join('/'); }
  function nom(el) {
    var s = el.getAttribute('data-suivi'); if (s) return s;
    var n = el.getAttribute('name');
    // Valeur gardée seulement si c'est un code (« interesse », « 4 ») : jamais un nom de personne ni un texte libre.
    if (n && n !== 'q') { var val = String(el.value || ''); return n + ((el.type === 'radio' || el.type === 'checkbox' || el.tagName === 'BUTTON') && (/^[a-z_][a-z0-9_-]{0,29}$/.test(val) || (el.type === 'radio' && /^\d{1,3}$/.test(val))) ? '=' + val : ''); }
    if (el.id && !/\d/.test(el.id)) return '#' + el.id;
    for (var i = 0; i < el.attributes.length; i++) {
      var a = el.attributes[i].name;
      if (a.indexOf('data-') === 0 && !IGNORER.test(a)) { var v = el.attributes[i].value; return a.slice(5) + (v && v.length <= 24 && /^[a-z_-]+$/.test(v) ? '=' + v : ''); }
    }
    var cl = (el.getAttribute('class') || '').split(/\s+/).filter(function (x) { return x && !/^(bouton|discret|actif|ouvert|sans-resultat)$|^astro-/.test(x); })[0];
    if (el.tagName === 'A' && el.href) {
      try {
        var u = new URL(el.href, location.href);
        // Lien sortant : le nom du bouton s'il en a un (« bouton-page » d'une fiche), sinon le site visé (Google Agenda…).
        if (u.origin !== location.origin) return cl ? 'sortie:' + cl : 'sortie:' + u.hostname.replace(/^www\./, '');
        // Seuls les paramètres que le lien CHANGE comptent (l'état déjà en cours, gardé par les liens, n'en fait pas partie).
        var ici = new URLSearchParams(location.search), change = function (k) { return u.searchParams.get(k) !== ici.get(k); };
        var q = PARAMS.filter(function (k) { return change(k) && u.searchParams.has(k); }).map(function (k) { return k + '=' + (u.searchParams.get(k) || '').slice(0, 20); });
        // 28/12/2026 : plus de marque « -carte » pour un état que le lien quitte : c'était l'état de la page au moment du clic,
        // pas un autre bouton (un même lien du pied comptait cinq fois dans l'inventaire ; src/lib/rapport-usage.ts, canonique).
        ['sujet', 'type', 'pays', 'e', 'q'].forEach(function (k) { if (change(k)) q.push(u.searchParams.has(k) ? k : '-' + k); });
        return (cl ? cl + ':' : 'lien:') + chemin(u) + (q.length ? '?' + q.join('&') : '') + (u.hash && u.pathname === location.pathname && !/\d/.test(u.hash) ? u.hash : '');
      } catch (e) {}
    }
    if (cl) return cl;
    // Texte visible coupé avant le premier chiffre (« Où ont lieu tes événements Lyon 2 » garde sa partie fixe).
    var t = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').split(/\d/)[0].trim();
    return (el.tagName.toLowerCase() + ':' + t.slice(0, 40));
  }
  window.AuxSuivi.nom = nom;
  var CLIQUABLE = 'a[href],button,summary,[role=button],[role=tab],[role=menuitem],input[type=submit]';
  // K16 C (28/12/2026, cadrage/k16-classement) : rang de la fiche au moment du geste, sa rubrique et l'ordre de la liste.
  // Le rang est la place de la fiche parmi celles que la liste montre à cet instant (filtres et replis compris), comptée de
  // haut en bas à partir de 1. Rien de plus personnel que le geste lui-même : un nombre, un nom de rubrique, « interet » ou
  // « date ».
  function fichesVisibles() {
    var z = d.getElementById('resultats'); if (!z) return [];
    var l = z.querySelectorAll('li.evt[id^="e-"]'), r = [];
    for (var i = 0; i < l.length; i++) if (l[i].getClientRects().length && l[i].closest('[data-rub]')) r.push(l[i]);
    return r;
  }
  function ordreListe() { var x = d.querySelector('[data-ordre-liste]'); return x ? x.getAttribute('data-ordre-liste') : undefined; }
  function rubriqueDe(li) {
    var x = li.closest('[data-rub]'); if (!x) return undefined;
    var ol = li.closest('ol[id^="liste-voisins-"]');
    return x.getAttribute('data-rub') + (ol ? ':' + ol.id.slice(14) : '');
  }
  function rangDe(li, v) {
    if (!li.closest('#resultats [data-rub]')) return;
    var i = fichesVisibles().indexOf(li); if (i < 0) return;
    v.rg = i + 1; v.rb = rubriqueDe(li); var o = ordreListe(); if (o) v.o = o;
  }
  function contexte(el) {
    var v = {};
    var art = el.closest('[id^="e-"]'); if (art) { v.ev = art.id.slice(2, 80); rangDe(art, v); }
    var z = el.closest('[data-suivi-zone],aside,nav,header,footer,form[data-profil]');
    if (z) v.z = z.getAttribute('data-suivi-zone') || z.getAttribute('data-profil') || z.id || z.tagName.toLowerCase();
    if (el.tagName === 'A' && el.target === '_blank') v.ext = 1;
    var p = el.getAttribute('aria-pressed') || el.getAttribute('aria-expanded'); if (p) v.etat = p;
    return v;
  }

  // K16 C : fiche la plus basse affichée pendant la visite (profondeur parcourue). Relevée au défilement (au plus toutes les
  // 0,4 s, sans rien envoyer), notée une fois par tranche de 20 s si elle a changé, et au départ de la page.
  var bas = 0, nBas = 0, basNote = 0, cleBas = '', tmB = null, pv = Math.random().toString(36).slice(2, 10);
  function noterBas() {
    if (bas > basNote) { basNote = bas; pousser('profondeur', '/agenda', { rg: bas, n: nBas, o: ordreListe(), pv: pv }); }
  }
  function releverBas() {
    tmB = null;
    if (location.pathname !== '/agenda') return;
    var cle = location.search.replace(/[?&](e|src|lot|r)=[^&]*/g, '');
    if (cle !== cleBas) { noterBas(); bas = 0; nBas = 0; basNote = 0; cleBas = cle; pv = Math.random().toString(36).slice(2, 10); }
    var l = fichesVisibles(); if (!l.length) return;
    var h = innerHeight - 40, lo = 0, hi = l.length - 1, k = -1;
    while (lo <= hi) { var m = (lo + hi) >> 1; if (l[m].getBoundingClientRect().top < h) { k = m; lo = m + 1; } else hi = m - 1; }
    if (k + 1 > bas) bas = k + 1;
    nBas = l.length;
  }
  function plusBas() { if (!tmB) tmB = setTimeout(releverBas, 400); }

  function demarrer() {
    addEventListener('scroll', plusBas, { passive: true });
    setTimeout(releverBas, 1500);
    // Page vue : largeur (par paliers), thème, langue, page d'où l'on vient (même site seulement).
    var ref = ''; try { var r = new URL(d.referrer); if (r.origin === location.origin) ref = r.pathname; else if (d.referrer) ref = 'ext:' + r.hostname; } catch (e) {}
    var w = innerWidth < 640 ? 'tel' : innerWidth < 1100 ? 'tab' : 'ord';
    var src = new URLSearchParams(location.search).get('src');
    pousser('vue', page, { w: w, ref: ref || undefined, src: src || undefined, sombre: matchMedia('(prefers-color-scheme: dark)').matches || h.dataset.theme === 'dark' ? 1 : undefined, l: h.lang });

    d.addEventListener('click', function (e) {
      var el = e.target && e.target.closest ? e.target.closest(CLIQUABLE) : null;
      // K16 C : la fiche entière se déplie au clic (interactions.js) sans passer par un bouton ; ce clic-là est noté
      // « deplier:fiche », avec le rang de la fiche (seulement à l'ouverture ; texte sélectionné et clics dans le volet exclus).
      if (!el && e.button === 0 && e.target && e.target.closest) {
        var li = e.target.closest('#resultats li.evt[id^="e-"]');
        var dp = li && li.querySelector('[data-deplier]');
        if (li && !li.classList.contains('replie') && !(dp && dp.getAttribute('aria-expanded') === 'true') && !e.target.closest('.volet, .outils-evt') && !String(getSelection()).trim()) { pousser('clic', 'deplier:fiche', contexte(li)); plusTard(); }
        return;
      }
      if (!el || el.closest('[data-suivi-non]')) return;
      pousser('clic', nom(el), contexte(el));
      // Un lien ou un envoi qui quitte la page : le lot part tout de suite, pendant que la page vit encore (l'envoi de
      // sortie de page n'arrive pas toujours, mesuré le 07/12 sur l'agenda). Sinon, 2 s après le dernier geste.
      var quitte = (el.tagName === 'A' && el.href && el.target !== '_blank' && !/^#/.test(el.getAttribute('href') || '')) || el.type === 'submit';
      if (quitte) { compter(); envoyer(); } else plusTard();
    }, { capture: true, passive: true });
    d.addEventListener('change', function (e) {
      var el = e.target; if (!el || !el.tagName) return;
      if (el.type === 'checkbox' || el.type === 'radio') pousser('choix', nom(el), Object.assign(contexte(el), { coche: el.checked ? 1 : 0 }));
      else if (el.tagName === 'SELECT') pousser('choix', nom(el), Object.assign(contexte(el), { valeur: String(el.value).slice(0, 30) }));
      plusTard();
    }, { capture: true, passive: true });
    // Recherche : le terme cherché (pour repérer les recherches sans résultat), 1,5 s après la dernière frappe.
    var tmR = null;
    d.addEventListener('input', function (e) {
      var el = e.target; if (!el || el.type !== 'search') return;
      clearTimeout(tmR); tmR = setTimeout(function () { var q = el.value.trim(); if (q.length >= 2) { pousser('recherche', el.name || 'q', { q: q.slice(0, 80) }); plusTard(); } }, 1500);
    }, { capture: true, passive: true });

    // Temps actif : seulement onglet visible ; noté par tranches à chaque envoi (20 s au plus), au passage en arrière-plan
    // et à la sortie : une sortie de page perdue ne coûte que la dernière tranche.
    var debut = d.visibilityState === 'visible' ? performance.now() : null;
    function arreter() { if (debut != null) { var ms = performance.now() - debut; debut = null; if (ms > 500) pousser('duree', page, null, ms); } }
    compter = function () { if (debut != null) { arreter(); debut = performance.now(); } };
    d.addEventListener('visibilitychange', function () { if (d.visibilityState === 'hidden') { arreter(); noterBas(); envoyer(); } else debut = performance.now(); });
    addEventListener('pagehide', function () { arreter(); noterBas(); envoyer(); });
    setInterval(function () { compter(); noterBas(); envoyer(); }, 20000);

    // Ouverture du détail d'une fiche (/api/fiche/…) : durée réseau vue par le navigateur.
    if ('PerformanceObserver' in window) {
      try {
        new PerformanceObserver(function (l) {
          l.getEntries().forEach(function (x) { if (/\/api\/fiche\//.test(x.name)) { pousser('fiche', 'detail', { ev: decodeURIComponent((x.name.split('/api/fiche/')[1] || '').split('?')[0]).slice(0, 80) }, x.duration); plusTard(); } });
        }).observe({ type: 'resource', buffered: true });
      } catch (e) {}
    }
  }

  // Temps de chargement vu par la personne : réponse du serveur, page prête, plus grand affichage (LCP).
  var lcp = 0;
  try { new PerformanceObserver(function (l) { var x = l.getEntries(); if (x.length) lcp = x[x.length - 1].startTime; }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch (e) {}
  function mesurer() {
    var n = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
    if (!n) return;
    pousser('perf', page, { ttfb: Math.round(n.responseStart), dom: Math.round(n.domContentLoadedEventEnd), charge: Math.round(n.loadEventEnd || performance.now()), lcp: Math.round(lcp) || undefined, ko: Math.round((n.transferSize || 0) / 1024) || undefined, type: n.type,
      // 14/12/2026 : servie par le service worker (sw.js, préchargement de navigation), la page arrive décodée et transferSize
      // compte le HTML entier, pas les octets compressés du réseau (mesuré : 1 029 Ko contre 64 Ko). sw=1 le signale.
      sw: n.workerStart > 0 ? 1 : undefined });
  }
  addEventListener('load', function () { setTimeout(function () { mesurer(); plusTard(); }, 3000); });

  // Erreurs JavaScript : une fois chacune par page (même message et même ligne).
  function erreur(msg, src, ligne) {
    var k = msg + '|' + ligne; if (vus[k]) return; vus[k] = 1;
    var f = ''; try { f = src ? chemin(new URL(src, location.href)) : ''; } catch (e) {}
    pousser('erreur_js', String(msg).slice(0, 150), { f: f, l: ligne || undefined });
    envoyer();
  }
  addEventListener('error', function (e) { if (e && e.message) erreur(e.message, e.filename, e.lineno); });
  addEventListener('unhandledrejection', function (e) { var r = e && e.reason; erreur('rejet : ' + (r && r.message ? r.message : String(r)).slice(0, 140), '', 0); });

  if ('requestIdleCallback' in window) requestIdleCallback(demarrer, { timeout: 2000 }); else setTimeout(demarrer, 0);
})();
