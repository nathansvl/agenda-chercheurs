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
        ['sujet', 'q', 'ajuste', 'nom', 'genre', 'bienvenue', 'passe', 'ecarte'].forEach(function (k) { u.searchParams.delete(k); });
        u.searchParams.set('ajuste', 'retire'); u.searchParams.set('nom', f.querySelector('[name=libelle]').value); u.searchParams.set('genre', f.querySelector('[name=genre]').value);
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
    // Lot des micro-interactions : un « + » par groupe (sujets, personnes) ; le champ s'ouvre sous le « + » touché.
    var li = b.closest('li'), autre = f.dataset.depuis && f.dataset.depuis !== (b.dataset.genreAjout || '');
    if (autre) { f.setAttribute('data-ferme', ''); document.querySelectorAll('[data-ouvrir-ajout]').forEach(function (x) { x.setAttribute('aria-expanded', 'false'); }); }
    var ul = li && li.parentElement;
    if (ul && ul.nextElementSibling !== f) { var liste = document.querySelector('[data-ajout-propositions]'); ul.after(f); if (liste) f.after(liste); }
    f.dataset.depuis = b.dataset.genreAjout || '';
    // P9-09 (passe 9, 03/12/2026) : « Follow someone » ouvrait le champ « Add a topic or a person », et « Lorraine Daston »
    // puis Entrée l'ajoutait comme SUJET. Le champ dit maintenant ce qu'il fait ; ouvert depuis les personnes, il suit le nom
    // tapé (avis.js), ouvert depuis les sujets, il l'ajoute aux sujets.
    var champ = f.querySelector('input[name=sujet]'), lib = f.dataset.depuis === 'personne' ? f.dataset.tPersonne : f.dataset.tSujet;
    if (champ && lib) {
      champ.placeholder = lib; champ.setAttribute('aria-label', lib);
      var sr = f.querySelector('label .sr'); if (sr) sr.textContent = lib;
      var ok = f.querySelector('button[type=submit]'); if (ok) ok.setAttribute('aria-label', lib);
      if (champ.value) { champ.value = ''; champ.dispatchEvent(new Event('input', { bubbles: true })); }
    }
    var ouvrir = f.hasAttribute('data-ferme');
    if (ouvrir) f.removeAttribute('data-ferme'); else f.setAttribute('data-ferme', '');
    b.setAttribute('aria-expanded', String(ouvrir));
    if (ouvrir) { var i = f.querySelector('input[name=sujet]'); if (i) i.focus(); }
  });
  // Échap dans le champ vide le referme et rend le focus au bouton.
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape' || !ev.target.closest || !ev.target.closest('#form-ajout-sujet')) return;
    var f = document.getElementById('form-ajout-sujet'), i = f.querySelector('input[name=sujet]');
    var liste = document.querySelector('[data-ajout-propositions]');
    if (i.value.trim() || (liste && !liste.hidden)) return;
    f.setAttribute('data-ferme', '');
    var b = document.querySelector('[data-ouvrir-ajout][aria-expanded="true"]') || document.querySelector('[data-ouvrir-ajout]');
    document.querySelectorAll('[data-ouvrir-ajout]').forEach(function (x) { x.setAttribute('aria-expanded', 'false'); }); if (b) b.focus();
  });
})();
