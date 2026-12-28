// Gestes de la version d'essai R2 du Var (28/12/2026, /essai/r2) : « Ça me tente » garde la sortie dans Mes sorties et
// apprend son thème (+1), « Moins de ça » demande en trois choix ce qui ne va pas (moins de ce thème : -2 ; trop loin :
// temps de route appris ; pas pour moi cette fois : sortie écartée). Tout va dans le cookie aa_var_essai (chemin
// /essai/r2), lu par le serveur au rendu suivant : rien n'est envoyé, rien n'est écrit en base. Même format que
// nettoyerEtat (src/lib/var-essai-r2.ts), qui relit et borne tout.
(function () {
  var NOM = 'aa_var_essai', CHEMIN = '/essai/r2';
  function lire() {
    var m = document.cookie.match(/(?:^|;\s*)aa_var_essai=([^;]*)/);
    try { var o = m ? JSON.parse(decodeURIComponent(m[1])) : {}; return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; }
  }
  function ecrire(o) {
    var v = encodeURIComponent(JSON.stringify(o));
    if (v.length > 3800) { o.x = (o.x || []).slice(0, 30); v = encodeURIComponent(JSON.stringify(o)); }
    document.cookie = NOM + '=' + v + '; path=' + CHEMIN + '; max-age=' + (60 * 60 * 24 * 400) + '; samesite=lax' + (location.protocol === 'https:' ? '; secure' : '');
  }
  function poids(o, codes, d) {
    o.w = o.w || {};
    codes.forEach(function (c) { if (!c) return; var v = (o.w[c] || 0) + d; o.w[c] = Math.max(-6, Math.min(6, v)); if (!o.w[c]) delete o.w[c]; });
    var cles = Object.keys(o.w);
    if (cles.length > 40) cles.sort(function (a, b) { return Math.abs(o.w[a]) - Math.abs(o.w[b]); }).slice(0, cles.length - 40).forEach(function (k) { delete o.w[k]; });
  }
  function compteur() {
    var n = (lire().g || []).length;
    document.querySelectorAll('[data-mes-sorties]').forEach(function (a) { a.textContent = 'Mes sorties' + (n ? ' (' + n + ')' : ''); });
  }
  // Codes du thème le plus précis et de ses ancêtres (les codes « type:… » ne s'apprennent pas).
  function codesDe(c) { return (c.dataset.codes || '').split(' ').filter(Boolean); }
  function theme(c) { var t = c.dataset.theme || ''; return t.indexOf('type:') === 0 ? '' : t; }

  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-geste], [data-moins]');
    if (!b) return;
    var c = b.closest('article.r2-s');
    if (!c) return;
    var id = c.dataset.id, o = lire();
    var g = b.dataset.geste, choix = b.dataset.moins;
    if (g === 'details') {
      var p = c.querySelector('.r2-plus'), ouvert = p.classList.toggle('ouvert');
      b.setAttribute('aria-expanded', ouvert ? 'true' : 'false'); b.textContent = ouvert ? 'Replier' : 'Détails';
      return;
    }
    if (g === 'garde') {
      o.g = o.g || [];
      var i = o.g.indexOf(id), garde = i < 0;
      if (garde) { o.g.unshift(id); o.g = o.g.slice(0, 30); poids(o, codesDe(c), 1); }
      else { o.g.splice(i, 1); poids(o, codesDe(c), -1); }
      ecrire(o);
      // Toutes les copies de la sortie sur la page (cinq idées et liste complète) suivent le même état.
      document.querySelectorAll('article.r2-s[data-id="' + CSS.escape(id) + '"]').forEach(function (a) {
        var x = a.querySelector('[data-geste="garde"]');
        x.setAttribute('aria-pressed', garde ? 'true' : 'false'); x.textContent = garde ? 'Gardée' : 'Ça me tente';
        var d = a.querySelector('.r2-garde-dit'); if (d) d.textContent = garde ? 'Dans Mes sorties' : '';
      });
      if (c.dataset.retirer && !garde) c.closest('li').remove();
      compteur();
      return;
    }
    if (g === 'moins') {
      var panneau = c.querySelector('.r2-moins'), ouvre = panneau.hidden;
      panneau.hidden = !ouvre; b.setAttribute('aria-expanded', ouvre ? 'true' : 'false');
      if (ouvre) { var premier = panneau.querySelector('button'); if (premier) premier.focus(); }
      return;
    }
    var dit = c.querySelector('.r2-compris span');
    if (choix === 'theme') {
      var t = theme(c);
      if (t) poids(o, [t], -2);
      o.x = [id].concat(o.x || []).slice(0, 60);
      c.dataset.annule = JSON.stringify({ t: t, x: id });
      dit.textContent = 'Compris : moins ' + (c.dataset.themeNom || 'de ce genre de sortie') + ' à l\u2019avenir.';
    } else if (choix === 'loin') {
      var tr = Number(c.dataset.trajet);
      var avant = o.loin || null;
      if (tr) o.loin = Math.max(15, Math.min(o.loin || 60, tr - 5));
      o.x = [id].concat(o.x || []).slice(0, 60);
      c.dataset.annule = JSON.stringify({ loin: avant, x: id });
      dit.textContent = 'Compris : plus près' + (o.loin ? ', moins de ' + o.loin + ' min de route' : '') + '. Vous partez d\u2019ailleurs ? Changez de départ en haut de la page.';
    } else if (choix === 'pas') {
      o.x = [id].concat(o.x || []).slice(0, 60);
      c.dataset.annule = JSON.stringify({ x: id });
      dit.textContent = 'Compris : cette sortie ne reviendra pas.';
    } else if (g === 'annuler') {
      var a = {}; try { a = JSON.parse(c.dataset.annule || '{}'); } catch (e) {}
      if (a.t) poids(o, [a.t], 2);
      if ('loin' in a) o.loin = a.loin;
      o.x = (o.x || []).filter(function (v) { return v !== a.x; });
      ecrire(o);
      c.classList.remove('ecartee'); c.querySelector('.r2-compris').hidden = true;
      var pm = c.querySelector('.r2-moins'); pm.hidden = true; c.querySelector('[data-geste="moins"]').setAttribute('aria-expanded', 'false');
      var bm = c.querySelector('[data-geste="moins"]'); if (bm) bm.focus();
      return;
    } else return;
    ecrire(o);
    c.classList.add('ecartee');
    c.querySelector('.r2-compris').hidden = false;
    var an = c.querySelector('[data-geste="annuler"]'); if (an) an.focus();
  });
  // Départ (tour 2, N1) : une commune choisie dans les suggestions (public/var-choix.js) part tout de suite, sans
  // chercher le bouton Valider.
  document.addEventListener('lieu-choisi', function (ev) {
    var f = ev.target.closest && ev.target.closest('form[data-depart-auto]');
    if (f) { if (f.requestSubmit) f.requestSubmit(); else f.submit(); }
  });
  // Au téléphone, chaque rangée de réglages qui défile s'ouvre sur ce qui est choisi (l'envie en cours, une précision).
  document.querySelectorAll('.r2-reglages .r2-filtres').forEach(function (r) {
    if (r.scrollWidth <= r.clientWidth) return;
    var on = r.querySelector('[aria-current="true"], [aria-pressed="true"]');
    if (on) r.scrollLeft = Math.max(0, on.closest('li').offsetLeft - r.offsetLeft - 16);
  });
  compteur();
})();
