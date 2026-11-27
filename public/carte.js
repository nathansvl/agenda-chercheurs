// Carte libre (MapLibre, fond OpenFreeMap), sans pistage.
// Cadrée au chargement sur le point de départ et tous les points dessinés ; fond clair ou sombre selon le thème.
(function () {
  const el = document.getElementById('carte');
  if (!el) return;
  const racine = document.documentElement;
  const pli = document.querySelector('[data-carte-liste]');
  // A12 : sans MapLibre ou sans WebGL (Opera Mini, WebGL coupé), la carte reste cachée, la liste ouverte, et on le dit.
  const webgl = (() => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; } })();
  const impossible = () => { el.hidden = true; const m = document.querySelector('[data-carte-impossible]'); if (m) m.hidden = false; if (pli) pli.open = true; };
  if (!window.maplibregl || !webgl) return impossible();
  const d = el.dataset;
  const evts = JSON.parse(d.evenements || '[]');
  const depart = JSON.parse(d.depart || 'null');
  const rayon = Number(d.rayon || 0);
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

  // Cercle (voiture seulement) : redessiné après chaque changement de fond.
  const ajouterRayon = () => {
    if (!depart || !rayon || carte.getSource('rayon')) return;
    const pts = [];
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * 2 * Math.PI;
      pts.push([depart[0] + (rayon / (111 * Math.cos(depart[1] * Math.PI / 180))) * Math.cos(a), depart[1] + (rayon / 111) * Math.sin(a)]);
    }
    carte.addSource('rayon', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'Polygon', coordinates: [pts] } } });
    carte.addLayer({ id: 'rayon', type: 'line', source: 'rayon', paint: { 'line-color': encre(), 'line-width': 1.5, 'line-dasharray': [2, 2] } });
  };
  carte.on('style.load', () => { localiser(); ajouterRayon(); });

  // Un bouton par lieu ; ouvre sa bulle au clic, à Entrée ou à Espace.
  const bornes = new maplibregl.LngLatBounds();
  const groupes = new Map();
  const marques = [];
  for (const e of evts) { const k = e.lat + ',' + e.lon; groupes.set(k, [...(groupes.get(k) || []), e]); }
  for (const [, liste] of groupes) {
    const loin = liste.every(e => e.loin);
    const point = document.createElement('button');
    point.type = 'button';
    point.className = 'carte-point' + (loin ? ' loin' : '') + (liste.some(e => e.jyvais) ? ' jyvais' : '');
    point.setAttribute('aria-label', liste.map(e => `${e.titre}, ${e.date}${e.ville ? ', ' + e.ville : ''}`).join(' ; '));
    if (liste.length > 1) point.textContent = String(liste.length);
    const html = liste.map(e => `<p><a href="${echapper(e.href)}">${echapper(e.titre)}</a><br><small>${echapper(e.date)}${e.ville ? ', ' + echapper(e.ville) : ''}</small></p>`).join('');
    const bulle = new maplibregl.Popup({ offset: 12, maxWidth: '300px', className: 'bulle-carte' }).setHTML(html);
    const marque = new maplibregl.Marker({ element: point }).setLngLat([liste[0].lon, liste[0].lat]).setPopup(bulle).addTo(carte);
    marques.push(marque);
    // Souris : on ouvre ici. Clavier (Entrée, Espace) : MapLibre ouvre déjà la bulle ; le clic simulé (detail = 0) est ignoré.
    point.addEventListener('click', ev => { ev.stopPropagation(); if (ev.detail) marque.togglePopup(); });
    // A13 : un repère qui reçoit le focus est ramené dans la vue.
    point.addEventListener('focus', () => {
      if (!carte.getBounds().contains(marque.getLngLat())) carte.easeTo({ center: marque.getLngLat(), duration: reduit() ? 0 : 300 });
    });
    // A11 : tous les points dessinés entrent dans le cadre, proches comme plus loin.
    bornes.extend([liste[0].lon, liste[0].lat]);
  }
  // MO7 : les points apparaissent en courte cascade (fondu seul : MapLibre place chaque point par sa propre transformation).
  if (window.AuxMouvement) [...el.querySelectorAll('.carte-point')].forEach((p, i) => window.AuxMouvement.anim(p, [{ opacity: 0 }, { opacity: 1 }], { d: 300, delai: 150 + Math.min(i, 5) * 40 }));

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
  document.addEventListener('theme', ev => carte.setStyle(style(ev.detail === 'dark')));
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (!racine.dataset.theme) carte.setStyle(style()); });
})();
