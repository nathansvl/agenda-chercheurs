// Après une navigation vers une ancre (mois, jour), le focus va au titre visé.
if (location.hash) { const c = document.getElementById(location.hash.slice(1)); if (c) { c.setAttribute('tabindex', '-1'); c.focus(); } }
// P9-19 (passe 9, 03/12/2026) : un lien du mail (?e=<id>#e-<id>) ouvrait l'agenda sans déplier ni signaler l'événement (P4,
// P5). La fiche visée est dépliée, marquée d'un trait et amenée au centre de l'écran, une fois les scripts de la page prêts.
(function () {
  var id = new URLSearchParams(location.search).get('e');
  if (!id) return;
  function viser() {
    var li = document.getElementById('e-' + id);
    if (!li || li.hidden) return;
    li.classList.add('cible-mail');
    var b = li.querySelector('[data-deplier]');
    if (b && b.getAttribute('aria-expanded') !== 'true') b.click();
    li.scrollIntoView({ block: 'center' });
    if (b) b.focus({ preventScroll: true });
  }
  if (document.readyState === 'complete') setTimeout(viser, 0); else addEventListener('load', function () { setTimeout(viser, 0); });
})();
