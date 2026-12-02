// Carte libre (MapLibre, fond OpenFreeMap), sans pistage.
// Cadrée au chargement sur le point de départ et tous les points dessinés ; fond clair ou sombre selon le thème.
(function () {
  // B8 (30/11/2026) : ce script est rejoué à chaque changement de filtre (avis.js, relancerScripts). L'ancienne carte est
  // détruite d'abord (contexte WebGL, écouteurs du thème) : une seule instance à la fois.
  if (window.__auxCarte) { try { window.__auxCarte(); } catch (e) {} window.__auxCarte = null; }
  const el = document.getElementById('carte');
  if (!el) return;
  const racine = document.documentElement;
  const pli = document.querySelector('[data-carte-liste]');
  // A12 : sans MapLibre ou sans WebGL (Opera Mini, WebGL coupé), la carte reste cachée, la liste ouverte, et on le dit.
  const webgl = (() => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; } })();
  const impossible = () => { el.hidden = true; const m = document.querySelector('[data-carte-impossible]'); if (m) m.hidden = false; if (pli) pli.open = true; };
  if (!window.maplibregl || !webgl) return impossible();
  const d = el.dataset;
  const depart = JSON.parse(d.depart || 'null');
  const echapper = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const reduit = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sombre = () => racine.dataset.theme ? racine.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  const style = (s) => 'https://tiles.openfreemap.org/styles/' + ((s === undefined ? sombre() : s) ? 'dark' : 'positron');
  const encre = () => getComputedStyle(racine).getPropertyValue('--encre').trim() || '#151515';
  const langue = racine.lang || 'fr';

  el.hidden = false;
  if (pli) pli.open = false;
  let carte;
  try {
    carte = new maplibregl.Map({
      container: el, style: style(),
      center: depart || [2.5, 46.5], zoom: depart ? 7 : 4.5,
      // A11 : crédits repliés (un « i » dans le coin), posés par nous pour qu'ils ne s'ouvrent pas sur les points.
      attributionControl: false,
      // A48 : les écritures d'Asie sont dessinées avec une police de l'appareil, sans rien demander au serveur de glyphes.
      localIdeographFontFamily: 'sans-serif',
      locale: {
        'Map.Title': d.nom || 'Carte',
        'NavigationControl.ZoomIn': d.zoomPlus || '+', 'NavigationControl.ZoomOut': d.zoomMoins || '-',
        'Popup.Close': d.fermer || 'Fermer', 'Marker.Title': d.nom || 'Carte',
        'AttributionControl.ToggleAttribution': d.credits || 'Crédits', 'AttributionControl.MapFeedback': d.credits || 'Crédits',
      },
    });
    try { carte.getCanvas().setAttribute('aria-label', el.getAttribute('aria-label') || ''); carte.getContainer().removeAttribute('aria-roledescription'); } catch (e) {}
  } catch (e) { return impossible(); }
  carte.addControl(new maplibregl.NavigationControl({ showCompass: false }));
  carte.addControl(new maplibregl.AttributionControl({ compact: true }));
  const replierCredits = () => { const a = el.querySelector('.maplibregl-ctrl-attrib'); if (a) a.classList.remove('maplibregl-compact-show'); };
  carte.on('load', replierCredits);

  // A28 : une icône absente du style (circle-11) est remplacée par un pixel transparent, sans avertissement.
  carte.on('styleimagemissing', ev => { if (!carte.hasImage(ev.id)) carte.addImage(ev.id, { width: 1, height: 1, data: new Uint8Array(4) }); });

  // A29 : noms de lieux dans la langue du site quand la carte les connaît (Bruxelles, Genève, Bretagne).
  const localiser = () => {
    for (const couche of carte.getStyle().layers || []) {
      if (couche.type !== 'symbol' || !couche.layout || !couche.layout['text-field']) continue;
      try { carte.setLayoutProperty(couche.id, 'text-field', ['coalesce', ['get', 'name:' + langue], ['get', 'name:latin'], ['get', 'name']]); } catch (e) {}
    }
  };

  // K3 : gares réellement atteignables en train, teintées par leur temps de trajet (horaires SNCF). Elles dessinent les
  // vrais « anneaux » de temps, déformés par les lignes, là où un cercle mentirait.
  const gares = JSON.parse(d.gares || '[]');
  const tMax = Number(d.max || 120), tExc = Number(d.exception || 300);
  const couleurGare = () => getComputedStyle(racine).getPropertyValue('--t-colloque').trim() || '#2f5bd3';
  const ajouterGares = () => {
    if (!gares.length || carte.getSource('gares')) return;
    carte.addSource('gares', { type: 'geojson', data: { type: 'FeatureCollection', features: gares.map(g => ({ type: 'Feature', properties: { m: g[2] }, geometry: { type: 'Point', coordinates: [g[0], g[1]] } })) } });
    carte.addLayer({ id: 'gares', type: 'circle', source: 'gares', paint: {
      'circle-color': couleurGare(),
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 3, 9, 5.5],
      'circle-opacity': ['case', ['<=', ['get', 'm'], tMax], 0.75, 0.35],
    } });
  };
  carte.on('style.load', () => { localiser(); ajouterGares(); });

  // Une pastille par ville : nom, nombre d'événements et temps de trajet écrits sur la carte ; la bulle liste les événements.
  const bornes = new maplibregl.LngLatBounds();
  const marques = [];
  const villes = JSON.parse(d.villes || '[]');
  const nb = n => n === 1 ? (d.n1 || '1') : String(d.n || '{n}').replace('{n}', n);
  for (const v of villes) {
    const point = document.createElement('button');
    point.type = 'button';
    point.className = 'carte-ville ' + v.bande + (v.jyvais ? ' jyvais' : '');
    const n = document.createElement('span'); n.className = 'n'; n.textContent = v.n; point.appendChild(n);
    const nom = document.createElement('span'); nom.className = 'nom'; nom.textContent = v.nom; point.appendChild(nom);
    if (v.trajet) { const t = document.createElement('span'); t.className = 'duree'; t.textContent = v.trajet; point.appendChild(t); }
    point.setAttribute('aria-label', v.nom + ', ' + nb(v.n) + (v.trajet ? ', ' + v.trajet : ''));
    const html = '<p><b>' + echapper(v.nom) + '</b>' + (v.trajet ? ' <small>(' + echapper(v.trajet) + ')</small>' : '') + '</p>'
      + v.evts.map(e => '<p><a href="' + echapper(e.href) + '">' + echapper(e.titre) + '</a><br><small>' + echapper(e.date) + (e.visio ? ', ' + echapper(d.visio || '') : '') + (e.voisin && d.voisin ? ', ' + echapper(d.voisin) : '') + '</small></p>').join('')
      + (v.plus ? '<p><small>' + echapper(String(d.plus || '').replace('{n}', v.plus)) + '</small></p>' : '');
    const bulle = new maplibregl.Popup({ offset: 16, maxWidth: '320px', className: 'bulle-carte' }).setHTML(html);
    const marque = new maplibregl.Marker({ element: point, anchor: 'left', offset: [-14, 0] }).setLngLat([v.lon, v.lat]).setPopup(bulle).addTo(carte);
    marques.push(marque);
    point.addEventListener('click', ev => { ev.stopPropagation(); if (ev.detail) marque.togglePopup(); });
    bulle.on('open', () => {
      const b = bulle.getElement();
      if (b) b.addEventListener('keydown', ev => { if (ev.key === 'Escape') { ev.preventDefault(); bulle.remove(); point.focus(); } });
    });
    point.addEventListener('keydown', ev => { if (ev.key === 'Escape' && bulle.isOpen()) { ev.preventDefault(); bulle.remove(); } });
    point.addEventListener('focus', () => {
      if (!carte.getBounds().contains(marque.getLngLat())) carte.easeTo({ center: marque.getLngLat(), duration: reduit() ? 0 : 300 });
    });
    bornes.extend([v.lon, v.lat]);
  }
  // Étiquettes qui se recouvrent : la plus prioritaire (trajet habituel, puis le plus d'événements) garde son nom et son temps,
  // les autres ne gardent que leur nombre ; le nom reste dans l'étiquette lue et dans la bulle.
  const ordre = marques.map((m, i) => ({ m, v: villes[i] })).sort((a, b) => (a.v.bande === 'habituel' ? 0 : 1) - (b.v.bande === 'habituel' ? 0 : 1) || b.v.n - a.v.n);
  const eviter = () => {
    const pris = [];
    for (const { m } of ordre) {
      const e = m.getElement(); e.classList.remove('compact');
      const r = e.getBoundingClientRect();
      const touche = x => !(r.right + 4 < x.left || r.left - 4 > x.right || r.bottom + 2 < x.top || r.top - 2 > x.bottom);
      // Les noms passent au-dessus des pastilles réduites, jamais l'inverse.
      if (pris.some(touche)) { e.classList.add('compact'); e.style.zIndex = '1'; pris.push(e.getBoundingClientRect()); }
      else { e.style.zIndex = '3'; pris.push(r); }
    }
  };
  carte.on('moveend', eviter);
  carte.once('idle', eviter);
  if (window.AuxMouvement) [...el.querySelectorAll('.carte-ville')].forEach((p, i) => window.AuxMouvement.anim(p, [{ opacity: 0 }, { opacity: 1 }], { d: 300, delai: 150 + Math.min(i, 5) * 40 }));

  // Point de départ : toujours dessiné, au-dessus des points.
  if (depart) {
    const toi = document.createElement('button');
    toi.type = 'button'; toi.className = 'carte-depart';
    toi.appendChild(document.createElement('span'));   // le losange tourne à l'intérieur : MapLibre pose sa propre transformation sur le bouton
    toi.setAttribute('aria-label', d.toi || '');
    const marque = new maplibregl.Marker({ element: toi }).setLngLat(depart)
      .setPopup(new maplibregl.Popup({ offset: 14, className: 'bulle-carte' }).setText(d.toi || '')).addTo(carte);
    marque.getElement().style.zIndex = '3';
    toi.addEventListener('click', ev => { ev.stopPropagation(); if (ev.detail) marque.togglePopup(); });
    bornes.extend(depart);
  }

  // A13 : au clavier, seuls les repères visibles reçoivent le focus (les autres restent dans la liste sous la carte).
  const majTabulation = () => {
    const b = carte.getBounds();
    for (const m of marques) m.getElement().tabIndex = b.contains(m.getLngLat()) ? 0 : -1;
  };
  carte.on('moveend', majTabulation);

  // Marges : boutons de zoom en haut à droite, crédits repliés en bas à droite, pastilles de 22 px à garder entières.
  const sw = bornes.getSouthWest(), ne = bornes.getNorthEast();
  if (!bornes.isEmpty()) {
    if (sw.lng === ne.lng && sw.lat === ne.lat) carte.jumpTo({ center: sw, zoom: 9 });
    else {
      const petit = el.clientWidth < 420;
      carte.fitBounds(bornes, { padding: petit ? { top: 40, bottom: 48, left: 28, right: 64 } : { top: 60, bottom: 80, left: 40, right: 76 }, maxZoom: 9, duration: 0 });
    }
  }
  majTabulation();

  // Changement de thème : on change de fond sans recréer la carte (les points restent). L'évènement donne le thème visé :
  // la page, elle, ne change qu'à l'image suivante (fondu MO11).
  const surTheme = ev => carte.setStyle(style(ev.detail === 'dark'));
  const requeteSombre = matchMedia('(prefers-color-scheme: dark)');
  const surSysteme = () => { if (!racine.dataset.theme) carte.setStyle(style()); };
  document.addEventListener('theme', surTheme);
  requeteSombre.addEventListener('change', surSysteme);
  // B8 (30/11/2026) : de quoi tout défaire au prochain passage du script.
  window.__auxCarte = () => {
    document.removeEventListener('theme', surTheme);
    requeteSombre.removeEventListener('change', surSysteme);
    carte.remove();
  };
})();
