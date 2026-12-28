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
      dit.textContent = 'Compris : moins ' + (c.dataset.themeNom || 'de ce genre de sortie') + ' à l\'avenir.';
    } else if (choix === 'loin') {
      var tr = Number(c.dataset.trajet);
      var avant = o.loin || null;
      if (tr) o.loin = Math.max(15, Math.min(o.loin || 60, tr - 5));
      o.x = [id].concat(o.x || []).slice(0, 60);
      c.dataset.annule = JSON.stringify({ loin: avant, x: id });
      dit.textContent = 'Compris : plus près' + (o.loin ? ', moins de ' + o.loin + ' min de route' : '') + '. Vous partez d\'ailleurs ? Changez de départ en haut de la page.';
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
  // Rangées repliées (N16) : refait à l'ouverture du pli, quand elles ont une largeur.
  function caler() {
    document.querySelectorAll('.r2-reglages .r2-filtres').forEach(function (r) {
      if (r.scrollWidth <= r.clientWidth) return;
      var on = r.querySelector('[aria-current="true"], [aria-pressed="true"]');
      if (on) r.scrollLeft = Math.max(0, on.closest('li').offsetLeft - r.offsetLeft - 16);
    });
  }
  caler();
  // N16 : « Voir les sorties » referme le pli des réglages et descend aux sorties.
  var pli = document.querySelector('[data-pli]');
  if (pli) {
    pli.addEventListener('toggle', function () { if (pli.open) caler(); });
    var fermer = pli.querySelector('[data-pli-fermer]');
    if (fermer) fermer.addEventListener('click', function (ev) {
      if (matchMedia('(min-width: 1000px)').matches) return;
      ev.preventDefault(); pli.open = false;
      if (location.hash === '#reglages') history.replaceState(null, '', location.pathname + location.search);
      var s = document.getElementById('r2-sorties'); if (s) s.scrollIntoView({ block: 'start' });
    });
  }

  // N18 : « Me localiser ». Le navigateur demande l'accord, puis la commune la plus proche est cherchée ICI, dans la liste
  // ./communes.json (la même pour tous, la requête ne porte aucune position). Seul le nom de la commune part, comme si on
  // l'avait tapé. La position n'est ni gardée (variables locales oubliées), ni écrite dans un cookie, ni notée.
  function km(a, b, c, d) {
    var r = Math.PI / 180, x = (d - b) * r * Math.cos((a + c) / 2 * r), y = (c - a) * r;
    return 6371 * Math.sqrt(x * x + y * y);
  }
  var communes = null;
  function listeCommunes() {
    if (!communes) communes = fetch('/essai/r2/communes.json', { credentials: 'omit' }).then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .catch(function (e) { communes = null; throw e; });
    return communes;
  }
  document.querySelectorAll('[data-localiser]').forEach(function (z) {
    if (!('geolocation' in navigator)) return;
    var b = z.querySelector('[data-localiser-b]'), dit = z.querySelector('[data-localiser-dit]');
    var f = z.closest('form'), champ = f && f.querySelector('input[name="depart_texte"]');
    if (!champ) return;
    z.hidden = false;
    function fin(t) { b.disabled = false; b.textContent = 'Me localiser'; dit.textContent = t; champ.focus(); champ.select(); }
    b.addEventListener('click', function () {
      b.disabled = true; b.textContent = 'Localisation…'; dit.textContent = '';
      var liste = listeCommunes();
      liste.catch(function () {});
      navigator.geolocation.getCurrentPosition(function (p) {
        var lat = p.coords.latitude, lon = p.coords.longitude;
        liste.then(function (o) {
          var mieux = null, dmin = Infinity;
          o.communes.forEach(function (x) { var d = km(lat, lon, x[2], x[3]); if (d < dmin) { dmin = d; mieux = x; } });
          lat = lon = p = null;
          if (!mieux || dmin > 25) return fin('Vous semblez être loin du Var. Tapez la commune d\'où vous partez.');
          if (!mieux[4]) return fin('Vous semblez être hors du Var, près de ' + mieux[0] + '. Tapez la commune du Var d\'où vous partez.');
          champ.value = mieux[0] + ' (' + mieux[1] + ')';
          dit.textContent = 'Vous êtes près de ' + mieux[0] + '.';
          if (f.requestSubmit) f.requestSubmit(); else f.submit();
        }, function () { fin('La localisation n\'a pas abouti. Tapez votre commune.'); });
      }, function (e) {
        fin(e && e.code === 1 ? 'Localisation refusée. Tapez votre commune.' : 'Position introuvable. Tapez votre commune.');
      }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 });
    });
  });
  compteur();
})();
