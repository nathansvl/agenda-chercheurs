// P8-08 (passe 8, 02/12/2026) : les liens du menu (Masqués, Enregistrés, Réglages) mettaient plusieurs secondes à changer de
// page sans aucun signe (« j'ai cru que Masqués ne marchait pas »), la recherche et les lointains aussi. Une fine barre en
// haut de l'écran dit qu'une page ou une liste se charge : après 150 ms (rien pour une réponse rapide), pour toute
// navigation (lien, formulaire) et tant qu'une zone de la page porte aria-busy (agenda rechargé sur place, recherche).
// Mouvement réduit : la barre est fixe. Rien ne bouge sous le curseur.
(function () {
  var barre = document.createElement('div');
  barre.className = 'barre-chargement';
  barre.setAttribute('aria-hidden', 'true');
  barre.appendChild(document.createElement('span'));
  var tm = null, parNavigation = false;
  function montrer(nav, tout) {
    if (nav) parNavigation = true;
    if (barre.classList.contains('active')) return;
    var poser = function () { tm = null; if (!barre.isConnected) document.body.appendChild(barre); barre.classList.add('active'); };
    // 03/12/2026 : un onglet de vue (Liste, Calendrier) montre la barre dès le clic (avis.js), sans le délai de 150 ms.
    if (tout) { clearTimeout(tm); poser(); return; }
    if (!tm) tm = setTimeout(poser, 150);
  }
  function cacher(nav) {
    if (nav) parNavigation = false;
    if (parNavigation) return;
    clearTimeout(tm); tm = null; barre.classList.remove('active');
  }
  var memeDoc = function (u) { return u.origin === location.origin; };
  // 07/12/2026 : une navigation interne le dit au serveur (cookie de 15 s) ; seule une arrivée directe (mail, adresse tapée,
  // rechargement) reçoit la coque de l'agenda quand la page tarde (middleware). Ici, l'écran d'avant reste jusqu'à la page.
  var interne = function () { try { document.cookie = 'aa_nav=1; path=/; max-age=15; samesite=lax'; } catch (e) {} };
  document.addEventListener('click', function (ev) {
    var a = ev.target.closest && ev.target.closest('a[href]');
    if (!a || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || a.target || a.hasAttribute('download')) return;
    var u; try { u = new URL(a.getAttribute('href'), location.href); } catch (e) { return; }
    if (!memeDoc(u) || (u.pathname === location.pathname && u.search === location.search) || /^(mailto|tel|javascript):/i.test(a.getAttribute('href') || '')) return;
    // Les liens repris par l'agenda (chargement sur place) sont suivis par aria-busy ; les autres changent de page.
    // Le cookie est posé tout de suite : la requête de la page part avant le setTimeout.
    interne();
    setTimeout(function () { if (!ev.defaultPrevented) montrer(true); }, 0);
  });
  document.addEventListener('submit', function (ev) {
    interne();
    setTimeout(function () { if (!ev.defaultPrevented) montrer(true); }, 0);
  });
  addEventListener('pageshow', function () { cacher(true); });
  // Zones chargées sur place : la barre suit aria-busy.
  var occupe = function () { return !!document.querySelector('main [aria-busy="true"], main[aria-busy="true"]'); };
  window.AuxChargement = { montrer: function () { montrer(false, true); } };
  new MutationObserver(function () { if (occupe()) montrer(false); else cacher(false); })
    .observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['aria-busy'] });
})();
