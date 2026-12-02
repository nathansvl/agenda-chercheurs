// P7-01 (passe 7, 02/12/2026) : pendant qu'un classement par profil se prépare, la liste ne change pas sous les yeux.
// Toutes les 4 s (3 min au plus), on demande où il en est ; quand il est prêt, la mention devient « Ta sélection est à
// jour. Afficher » : c'est la personne qui choisit le moment où la liste change.
(function () {
  if (window.__aaClassement) return;
  window.__aaClassement = true;
  var debut = Date.now();
  var mention = function () { return document.querySelector('[data-classement]'); };
  function fin(m, texte, bouton) {
    var s = m.querySelector('.maj-texte');
    if (s) s.textContent = texte;
    if (bouton && !m.querySelector('button')) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'bouton discret'; b.textContent = bouton;
      b.addEventListener('click', function () { location.reload(); });
      m.appendChild(document.createTextNode(' ')); m.appendChild(b);
    }
    m.removeAttribute('data-classement');
  }
  function tour() {
    var m = mention();
    if (!m) return;
    if (Date.now() - debut > 180000) { fin(m, m.dataset.tAttente || ''); return; }
    fetch('/api/classement', { headers: { accept: 'application/json' }, cache: 'no-store', credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        var m2 = mention();
        if (!m2) return;
        if (j && j.etat === 'a_jour') { fin(m2, m2.dataset.tPret || '', m2.dataset.tAfficher || ''); return; }
        if (j && j.etat !== 'en_cours' && Date.now() - debut > 20000) { fin(m2, m2.dataset.tAttente || ''); return; }
        setTimeout(tour, 4000);
      })
      .catch(function () { setTimeout(tour, 8000); });
  }
  setTimeout(tour, 3000);
})();
