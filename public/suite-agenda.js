// Page légère de l'agenda (14/12/2026). À l'arrivée, seules les premières fiches sont complètes ; les autres sont « en
// attente » (li.evt[data-attente] : mêmes attributs, date et titre, à leur place). Dès qu'une fiche en attente approche de
// l'écran (une hauteur et demie d'avance), qu'un filtre est touché ou qu'on suit un lien vers un bas de page, la page est
// redemandée en arrière-plan (fetch : le serveur la rend complète, comme pour les navigations internes de avis.js), et
// chaque fiche en attente est remplacée par sa fiche complète, sans rien déplacer : son état (masquée par un filtre,
// repliée) est gardé. Une seule requête par page ; en cas d'échec, un nouvel essai, puis au prochain geste.
(function () {
  'use strict';
  var S = document.currentScript;
  var SEL = '#resultats li.evt[data-attente]';
  var enCours = null, essais = 0;
  var annonce = null;
  function enAttente() { return document.querySelectorAll(SEL); }
  function dire(texte) {
    if (!annonce) { annonce = document.createElement('p'); annonce.className = 'sr'; annonce.setAttribute('role', 'status'); document.body.appendChild(annonce); }
    annonce.textContent = texte || '';
  }
  function remplacer(doc) {
    var zone = document.getElementById('resultats'), neuve = doc.getElementById('resultats');
    if (!zone || !neuve) return 0;
    var actuels = zone.querySelectorAll('li.evt'), neufs = neuve.querySelectorAll('li.evt');
    // Même rendu (cas ordinaire) : les fiches se répondent une à une, dans l'ordre. Sinon (agenda changé entre-temps),
    // chaque fiche en attente prend la première fiche complète de même identifiant.
    var alignes = actuels.length === neufs.length;
    for (var i = 0; alignes && i < actuels.length; i++) if (actuels[i].id !== neufs[i].id) alignes = false;
    var parId = null, n = 0;
    if (!alignes) { parId = {}; for (var j = 0; j < neufs.length; j++) if (!parId[neufs[j].id]) parId[neufs[j].id] = neufs[j]; }
    for (var k = 0; k < actuels.length; k++) {
      var a = actuels[k];
      if (!a.hasAttribute('data-attente')) continue;
      var f = alignes ? neufs[k] : parId[a.id];
      if (!f || f.hasAttribute('data-attente')) continue;
      f = document.importNode(f, true);
      f.hidden = a.hidden;
      f.toggleAttribute('data-suite', a.hasAttribute('data-suite'));
      for (var c = 0; c < a.classList.length; c++) if (a.classList[c] !== 'evt-attente') f.classList.add(a.classList[c]);
      a.replaceWith(f); n++;
    }
    return n;
  }
  function completer() {
    if (enCours || !enAttente().length) return enCours;
    var u = new URL(location.href); u.hash = '';
    dire(S && S.dataset.chargement);
    // LOG07 (revue du 14/12/2026) : marquée, cette requête n'est comptée ni comme une page ni comme un encart vu.
    enCours = fetch(u.toString(), { credentials: 'same-origin', headers: { Accept: 'text/html', 'X-Suite-Agenda': '1' } })
      .then(function (r) { if (!r.ok || r.redirected) throw new Error('page ' + r.status); return r.text(); })
      .then(function (html) {
        var n = remplacer(new DOMParser().parseFromString(html, 'text/html'));
        dire('');
        document.dispatchEvent(new CustomEvent('agenda:fiches-completes', { detail: { n: n } }));
        enCours = null;
      })
      .catch(function () {
        dire(''); enCours = null;
        if (++essais < 2) setTimeout(completer, 3000);
      });
    return enCours;
  }
  // Approche de l'écran : une hauteur et demie d'avance vers le bas (et une demie vers le haut, pour un retour en arrière).
  var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (entrees) {
    for (var i = 0; i < entrees.length; i++) if (entrees[i].isIntersecting) { completer(); break; }
  }, { rootMargin: '50% 0px 150% 0px' }) : null;
  function observer(racine) {
    if (!io) return;
    var l = (racine || document).querySelectorAll ? (racine || document).querySelectorAll(SEL) : [];
    for (var i = 0; i < l.length; i++) io.observe(l[i]);
  }
  observer();
  if (!io) { completer(); return; }
  // Une zone remplacée par avis.js (navigation interne) arrive complète ; une zone restaurée de l'historique peut contenir
  // des fiches en attente : on les observe aussi.
  var zone = document.getElementById('resultats');
  if (zone && 'MutationObserver' in window) new MutationObserver(function (m) {
    for (var i = 0; i < m.length; i++) for (var j = 0; j < m[i].addedNodes.length; j++) {
      var x = m[i].addedNodes[j];
      if (x.nodeType !== 1) continue;
      if (x.matches && x.matches('li.evt[data-attente]')) io.observe(x); else observer(x);
    }
  }).observe(zone, { childList: true, subtree: true });
  // Filtres, liens vers le bas de la page, clic sur une fiche en attente : tout se complète sans attendre le défilement.
  document.addEventListener('click', function (ev) {
    var t = ev.target;
    if (t && t.closest && t.closest('[data-cle], [data-type-cle], [data-pays-cle], [data-filtre-ville], [data-aller-loin], [data-aller], a[href^="#"], li.evt[data-attente]')) completer();
  }, true);
  window.addEventListener('hashchange', completer);
  document.addEventListener('keydown', function (ev) {
    // Ctrl+F ou Cmd+F : la recherche du navigateur doit trouver toutes les fiches complètes.
    if ((ev.ctrlKey || ev.metaKey) && (ev.key === 'f' || ev.key === 'F')) completer();
  });
})();
