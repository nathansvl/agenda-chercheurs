// K5 : « Comment y aller » dans une fiche. La bibliothèque de carte n'est chargée qu'à la première ouverture, puis une petite
// carte fixe montre le lieu et le point de départ. Sans WebGL ou sans réseau, seuls les liens restent (ils suffisent).
(function () {
  'use strict';
  var charge = null;
  function chargerCarte() {
    if (window.maplibregl) return Promise.resolve();
    if (charge) return charge;
    charge = new Promise(function (ok, ko) {
      var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/vendor/maplibre-gl.css'; document.head.appendChild(l);
      var s = document.createElement('script'); s.src = '/vendor/maplibre-gl.js'; s.onload = ok; s.onerror = ko; document.head.appendChild(s);
    });
    return charge;
  }
  var webgl = function () { try { var c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; } };
  var racine = document.documentElement;
  var sombre = function () { return racine.dataset.theme ? racine.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };

  function dessiner(det) {
    if (det.dataset.fait || !webgl()) return;
    det.dataset.fait = '1';
    var boite = det.querySelector('.mini-carte');
    var lieu = [Number(det.dataset.lon), Number(det.dataset.lat)];
    var depart = null; try { depart = det.dataset.depart ? JSON.parse(det.dataset.depart) : null; } catch (e) {}
    chargerCarte().then(function () {
      boite.hidden = false;
      var carte = new maplibregl.Map({
        container: boite, style: 'https://tiles.openfreemap.org/styles/' + (sombre() ? 'dark' : 'positron'),
        center: lieu, zoom: 13, interactive: false, attributionControl: false, localIdeographFontFamily: 'sans-serif',
      });
      carte.addControl(new maplibregl.AttributionControl({ compact: true }));
      // Passe 3 à l'aveugle (P3-26) : « Comment y aller » suivi d'un cadre vide quand les tuiles ne venaient pas. Sans carte
      // dessinée au bout de 6 s (réseau, tuiles refusées), le cadre se retire et seuls les liens restent.
      var dessinee = false;
      var retirer = function () { if (!dessinee) { boite.hidden = true; try { carte.remove(); } catch (e) {} } };
      var minuteur = setTimeout(retirer, 6000);
      carte.on('load', function () { dessinee = true; clearTimeout(minuteur); var x = boite.querySelector('.maplibregl-ctrl-attrib'); if (x) x.classList.remove('maplibregl-compact-show'); });
      var m = document.createElement('span'); m.className = 'mini-lieu'; m.setAttribute('role', 'img'); m.setAttribute('aria-label', det.dataset.nomLieu || '');
      new maplibregl.Marker({ element: m }).setLngLat(lieu).addTo(carte);
      // Le départ n'entre dans le cadre que s'il est assez proche pour qu'on voie encore la rue du lieu (moins de 60 km).
      if (depart) {
        var km = Math.hypot((depart[0] - lieu[0]) * 111 * Math.cos(lieu[1] * Math.PI / 180), (depart[1] - lieu[1]) * 111);
        if (km > 0.3 && km < 60) {
          var t = document.createElement('span'); t.className = 'mini-depart'; t.setAttribute('role', 'img'); t.setAttribute('aria-label', det.dataset.toi || '');
          new maplibregl.Marker({ element: t }).setLngLat(depart).addTo(carte);
          carte.fitBounds([lieu, depart], { padding: 36, maxZoom: 14, duration: 0 });
        }
      }
    }).catch(function () { boite.hidden = true; });
  }
  document.addEventListener('toggle', function (e) {
    var det = e.target;
    if (det && det.matches && det.matches('details[data-lieu-carte]') && det.open) dessiner(det);
  }, true);
  // P4-16 (passe 4, 02/12/2026) : « Comment y aller » est désormais un bloc ouvert (titre et liens visibles) ; seule la carte
  // reste à la demande, dans son propre dépli « Voir la carte » (details[data-lieu-carte]), pour ne charger la bibliothèque
  // qu'à la demande.
})();
