// 02/12/2026 (demande de Nathan) : colonne des sujets de l'agenda.
// - Croix de chaque ligne : confirmation dans une fenêtre du site (dialog, jamais confirm() du navigateur), focus sur
//   « Annuler », Échap ferme, le focus revient à la croix ; « Retirer » enregistre (réponse du serveur attendue), puis la
//   page se recharge sur l'agenda avec le message « … retiré » (compteurs à jour).
// - « + Ajouter » : ouvre sur place le champ d'ajout (mêmes propositions que l'accueil : sujets du lexique et personnes).
(function () {
  if (window.__aaColonneSujets) return;
  window.__aaColonneSujets = true;
  var formEnCours = null, declencheur = null;
  var dlg = function () { return document.getElementById('dlg-retirer'); };
  document.addEventListener('submit', function (ev) {
    var f = ev.target;
    if (!f.matches || !f.matches('[data-retirer]')) return;
    var d = dlg();
    if (!d || typeof d.showModal !== 'function') return;   // sans dialog : le formulaire part tel quel
    ev.preventDefault();
    formEnCours = f; declencheur = f.querySelector('button');
    d.querySelector('#dlg-retirer-q').textContent = f.dataset.question || '';
    d.querySelector('.dlg-erreur').hidden = true;
    var ok = d.querySelector('[data-confirmer]'); ok.disabled = false;
    d.showModal();
    d.querySelector('[data-annuler]').focus();
  }, true);
  document.addEventListener('click', function (ev) {
    var d = dlg(); if (!d) return;
    if (ev.target.closest('[data-annuler]') && d.contains(ev.target)) { d.close(); return; }
    // Clic sur le fond (hors de la boîte) : comme Annuler.
    if (ev.target === d) { var r = d.getBoundingClientRect(); if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) d.close(); return; }
    var b = ev.target.closest('[data-confirmer]');
    if (!b || !d.contains(b) || !formEnCours) return;
    b.disabled = true;
    var f = formEnCours;
    fetch(f.action, { method: 'POST', body: new FormData(f), headers: { accept: 'application/json' }, credentials: 'same-origin' })
      .then(function (r) { return r.json().catch(function () { return { ok: false }; }).then(function (j) { return r.ok && j.ok; }); })
      .then(function (ok) {
        if (!ok) { d.querySelector('.dlg-erreur').hidden = false; b.disabled = false; return; }
        var u = new URL(location.href);
        ['sujet', 'q', 'ajuste', 'nom', 'bienvenue', 'passe', 'ecarte'].forEach(function (k) { u.searchParams.delete(k); });
        u.searchParams.set('ajuste', 'retire'); u.searchParams.set('nom', f.querySelector('[name=libelle]').value);
        location.assign(u.pathname + u.search);
      })
      .catch(function () { d.querySelector('.dlg-erreur').hidden = false; b.disabled = false; });
  });
  document.addEventListener('close', function (ev) {
    if (ev.target !== dlg()) return;
    if (declencheur && document.contains(declencheur)) declencheur.focus();
    formEnCours = null;
  }, true);
  // « + Ajouter » : ouvre (ou referme) le champ sous la liste.
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-ouvrir-ajout]');
    if (!b) return;
    var f = document.getElementById(b.getAttribute('aria-controls'));
    if (!f) return;
    var ouvrir = f.hasAttribute('data-replie');
    if (ouvrir) f.removeAttribute('data-replie'); else f.setAttribute('data-replie', '');
    b.setAttribute('aria-expanded', String(ouvrir));
    if (ouvrir) { var i = f.querySelector('input[name=sujet]'); if (i) i.focus(); }
  });
  // Échap dans le champ vide le referme et rend le focus au bouton.
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape' || !ev.target.closest || !ev.target.closest('#form-ajout-sujet')) return;
    var f = document.getElementById('form-ajout-sujet'), i = f.querySelector('input[name=sujet]');
    var liste = document.querySelector('[data-ajout-propositions]');
    if (i.value.trim() || (liste && !liste.hidden)) return;
    f.setAttribute('data-replie', '');
    var b = document.querySelector('[data-ouvrir-ajout]'); if (b) { b.setAttribute('aria-expanded', 'false'); b.focus(); }
  });
})();
