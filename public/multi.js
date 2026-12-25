// P8-03 (passe 8, 02/12/2026) : champs à plusieurs lignes du profil (laboratoire ou établissement, poste ; 3 au plus).
// Laboratoires : propositions de /api/structures (RNSR, établissements, organismes) ; postes : référentiel embarqué dans
// la page. Un texte sans proposition choisie est gardé tel quel. Chaque choix, retrait ou texte validé déclenche un
// « change » sur le formulaire : l'enregistrement automatique des réglages et de l'accueil (public/profil.js) le prend.
(function () {
  var norm = function (s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/['’]/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim(); };
  var fmt = function (s, o) { return String(s || '').replace(/\{(\w+)\}/g, function (m, k) { return o[k] != null ? o[k] : m; }); };
  document.querySelectorAll('fieldset[data-multi]').forEach(function (fs) {
    var genre = fs.getAttribute('data-multi');
    var max = Number(fs.getAttribute('data-max')) || 3;
    var T = {}; try { T = JSON.parse(fs.getAttribute('data-textes') || '{}'); } catch (e) {}
    var ref = null; try { ref = JSON.parse(fs.getAttribute('data-referentiel') || 'null'); } catch (e) {}
    if (ref) ref.forEach(function (x) { x.n = ' ' + norm(x.k + ' | ' + x.l) + ' '; });
    var ul = fs.querySelector('.multi-lignes'), plus = fs.querySelector('.multi-plus'), sug = fs.querySelector('.multi-suggestions');
    var modele = ul.querySelector('.multi-ligne').cloneNode(true);
    var actif = null, tm = null, ctrl = null, choix = [];
    // E8 (passe C2, 15/12/2026) : « Cannot read properties of null (reading 'value') », deux fois à l'écran des sujets pour
    // 6 testeurs sur 7. Les propositions s'affichent sous la ligne où l'on tape (li.after(sug)), donc DANS la liste : la
    // relecture à l'envoi (ul.children) prenait ce bloc pour une ligne et lisait un champ absent. Les lignes se comptent
    // désormais par leur classe, jamais par ul.children.
    function lignes() { return [].slice.call(ul.querySelectorAll(':scope > .multi-ligne')); }
    function signaler(li) { marquer(li); var h = li.querySelector('input[type=hidden]'); h.dispatchEvent(new Event('change', { bubbles: true })); }
    // D9 (tests C1, 14/12/2026) : « LPL, Laboratoire PaLaboratoire Parolerole et Langage », « Max WeberCentre Max Weber » :
    // le champ gardait la valeur enregistrée sans le montrer, et un clic ou une tabulation posait le curseur dedans ; la
    // frappe s'insérait au milieu, puis partait à l'enregistrement. Reproduit au clavier (travail/corr-d2/test-frappe2.py).
    // Une valeur retenue se voit (ligne « retenu ») et se sélectionne en entier quand on revient dans le champ : la frappe la
    // remplace. Les flèches ou un second clic permettent toujours de la corriger à un endroit précis.
    // G7 (passe C4, 25/12/2026, Z1, Z5, Z7) : une valeur retenue restait dans un champ de saisie d'une ligne, coupée au
    // téléphone (« CeRCriD, Centre de Rec », « Doctorante contractuell ») et sans signe qu'elle était prise en compte. Elle
    // s'affiche désormais en pastille, texte entier sur autant de lignes qu'il faut, comme les sujets ; un clic sur le texte
    // rouvre le champ pour la corriger (texte sélectionné : la frappe le remplace).
    function marquer(li) {
      var inp = li.querySelector('.multi-texte'), h = li.querySelector('input[type=hidden]'), t = inp.value.trim();
      var retenu = !!t && !!h.value && h.dataset.texte === t;
      li.classList.toggle('retenu', retenu);
      var lib = li.querySelector('.multi-libelle');
      if (!lib) {
        lib = document.createElement('button'); lib.type = 'button'; lib.className = 'multi-libelle';
        lib.addEventListener('click', function () { li.classList.add('edition'); inp.focus(); inp.select(); });
        inp.before(lib);
      }
      lib.textContent = retenu ? t : '';
      lib.setAttribute('aria-label', retenu ? t + ' (' + (T.modifier || '') + ')' : '');
      if (!retenu) li.classList.remove('edition');
    }
    // Donne la main à la ligne : à la pastille si la valeur est retenue (le champ est alors masqué), sinon au champ.
    function viser(li) { var lib = li.querySelector('.multi-libelle'); if (li.classList.contains('retenu') && !li.classList.contains('edition') && lib) lib.focus(); else li.querySelector('.multi-texte').focus(); }
    function li0(li) {
      li.classList.remove('edition');
      if (!sug.hidden && choix.length && li.nextElementSibling === sug) choisir(li, choix[0]);
      else { fermer(); if (libre(li)) signaler(li); else marquer(li); }
      viser(li);
    }
    function majPlus() { plus.hidden = lignes().length >= max; }
    function fermer() { sug.hidden = true; sug.textContent = ''; choix = []; }
    // La valeur cachée d'une ligne pour un texte tapé sans proposition choisie.
    function libre(li) {
      var t = li.querySelector('.multi-texte').value.trim(), h = li.querySelector('input[type=hidden]');
      var v = !t ? '' : genre === 'labos' ? JSON.stringify({ libelle: t }) : t;
      // Un choix déjà fait dont le texte n'a pas changé reste tel quel.
      if (h.value && h.dataset.texte === t) return false;
      if (h.value === v) return false;
      h.value = v; h.dataset.texte = t; return true;
    }
    function choisir(li, x) {
      var inp = li.querySelector('.multi-texte'), h = li.querySelector('input[type=hidden]');
      inp.value = x.libelle; h.value = x.valeur; h.dataset.texte = x.libelle;
      fermer(); signaler(li);
    }
    function rendre(li, liste, q) {
      sug.textContent = ''; choix = liste;
      liste.forEach(function (x) {
        var b = document.createElement('button'); b.type = 'button'; b.textContent = '+ ' + x.libelle;
        b.addEventListener('pointerdown', function (e) { e.preventDefault(); });
        b.addEventListener('click', function () { li.classList.remove('edition'); choisir(li, x); viser(li); });
        sug.appendChild(b);
      });
      if (q) {
        var b0 = document.createElement('button'); b0.type = 'button'; b0.className = 'etq-libre'; b0.textContent = '+ ' + fmt(T.libre, { x: q });
        b0.addEventListener('pointerdown', function (e) { e.preventDefault(); });
        b0.addEventListener('click', function () { fermer(); if (libre(li)) signaler(li); });
        sug.appendChild(b0);
      }
      if (!liste.length && T.aucun) { var p = document.createElement('span'); p.className = 'etq-libre-note'; p.textContent = T.aucun; sug.appendChild(p); }
      // Les propositions viennent sous la ligne où l'on tape.
      li.after(sug); sug.hidden = false;
    }
    function chercher(li) {
      var q = li.querySelector('.multi-texte').value.trim();
      clearTimeout(tm);
      if (q.length < 2) { fermer(); return; }
      if (ref) {
        var n = norm(q).split(' ');
        var l = ref.filter(function (x) { return n.every(function (m) { return x.n.indexOf(' ' + m) >= 0; }); }).slice(0, 8)
          .map(function (x) { return { libelle: x.l, valeur: x.c }; });
        rendre(li, l, q); return;
      }
      tm = setTimeout(function () {
        if (ctrl) ctrl.abort();
        ctrl = 'AbortController' in window ? new AbortController() : null;
        if (!sug.childElementCount) { sug.textContent = T.cherche || ''; li.after(sug); sug.hidden = false; }
        fetch('/api/structures?q=' + encodeURIComponent(q), { credentials: 'same-origin', signal: ctrl ? ctrl.signal : undefined })
          .then(function (r) { return r.ok ? r.json() : { structures: [] }; })
          .then(function (j) {
            if (li.querySelector('.multi-texte').value.trim() !== q) return;
            rendre(li, (j.structures || []).map(function (s) {
              return { libelle: s.libelle, valeur: JSON.stringify({ libelle: s.libelle, id: s.id, genre: s.genre, sigle: s.sigle, nom: s.nom, ville: s.ville, site: s.site, tutelles: s.tutelles }) };
            }), q);
          }).catch(function () {});
      }, 220);
    }
    function brancher(li) {
      var inp = li.querySelector('.multi-texte'), h = li.querySelector('input[type=hidden]'), x = li.querySelector('.multi-retirer');
      h.dataset.texte = inp.value.trim();
      marquer(li);
      var clicPose = false;
      inp.addEventListener('input', function () { actif = li; li.classList.remove('retenu'); chercher(li); });
      inp.addEventListener('focus', function () {
        actif = li;
        if (li.classList.contains('retenu')) { inp.select(); clicPose = true; setTimeout(function () { clicPose = false; }, 400); }
      });
      // Le relâchement du clic qui a donné le focus déplacerait le curseur et perdrait la sélection : il est ignoré une fois.
      inp.addEventListener('mouseup', function (e) { if (clicPose) { e.preventDefault(); clicPose = false; } });
      // Le texte validé (sortie du champ) met la valeur à jour AVANT que le formulaire ne voie le « change ».
      inp.addEventListener('change', function () { libre(li); marquer(li); });
      inp.addEventListener('blur', function () { setTimeout(function () { if (actif === li && document.activeElement !== inp) fermer(); if (document.activeElement !== inp) { li.classList.remove('edition'); marquer(li); } }, 150); });
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') { fermer(); if (li.classList.contains('edition')) { inp.value = h.dataset.texte || ''; li.classList.remove('edition'); marquer(li); viser(li); } return; }
        if (e.key === 'Enter') {
          e.preventDefault();
          li0(li);
        }
        if (e.key === 'ArrowDown' && !sug.hidden) { var b = sug.querySelector('button'); if (b) { e.preventDefault(); b.focus(); } }
      });
      x.addEventListener('click', function () {
        fermer();
        if (lignes().length > 1) { var suivant = li.nextElementSibling || li.previousElementSibling; li.remove(); var hh = ul.querySelector('input[type=hidden]'); if (hh) hh.dispatchEvent(new Event('change', { bubbles: true })); var cible = suivant && suivant.classList && suivant.classList.contains('multi-ligne') ? suivant : null; if (cible) viser(cible); else if (plus && !plus.hidden) plus.focus(); }
        else { inp.value = ''; h.value = ''; h.dataset.texte = ''; signaler(li); inp.focus(); }
        majPlus();
      });
    }
    lignes().forEach(brancher);
    // D9, cas Y3 (tests C1) : un texte tapé sans « + Ajouter » ni Entrée doit partir avec « Continuer ». La sortie du champ
    // (change) le fait d'ordinaire ; à l'envoi, chaque ligne est relue une dernière fois, au cas où l'événement n'est pas
    // venu (clavier de téléphone, saisie automatique). Écoute en capture : la valeur est posée avant tout autre envoi.
    var form = fs.closest('form');
    if (form) form.addEventListener('submit', function () { lignes().forEach(function (li) { libre(li); marquer(li); }); }, true);
    // G7 (passe C4, Z2) : « HisTeMé » choisi puis « + Ajouter », comme pour les sujets où ce bouton valide la saisie : une ligne
    // vide de plus apparaissait, réduite à sa croix. Ici aussi, le bouton valide d'abord ce qui est tapé (première proposition,
    // sinon le texte tel quel) et ramène à une ligne vide déjà là ; il n'ouvre une ligne neuve que si toutes sont remplies.
    // Sans quoi la sortie du champ, au premier contact du bouton, gardait le texte tapé tel quel avant que le clic ne choisisse.
    plus.addEventListener('pointerdown', function (e) { if (actif && actif.querySelector('.multi-texte') === document.activeElement) e.preventDefault(); });
    plus.addEventListener('click', function () {
      var tapee = lignes().filter(function (li) { return li.querySelector('.multi-texte').value.trim() && !li.classList.contains('retenu'); })[0];
      if (tapee) { li0(tapee); return; }
      var vide = lignes().filter(function (li) { return !li.querySelector('.multi-texte').value.trim(); })[0];
      if (vide) { vide.querySelector('.multi-texte').focus(); return; }
      if (lignes().length >= max) return;
      var li = modele.cloneNode(true);
      li.querySelector('.multi-texte').value = '';
      li.querySelector('input[type=hidden]').value = '';
      ul.appendChild(li); brancher(li); majPlus();
      li.querySelector('.multi-texte').focus();
    });
    majPlus();
  });
})();
