// Carte libre (MapLibre, fond OpenFreeMap), sans pistage.
// Cadrée au chargement sur le point de départ et les événements ; fond clair ou sombre selon le thème.
(function () {
  const el = document.getElementById('carte');
  if (!el || !window.maplibregl) return;
  const d = el.dataset;
  const evts = JSON.parse(d.evenements || '[]');
  const depart = JSON.parse(d.depart || 'null');
  const rayon = Number(d.rayon || 0);
  const echapper = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const racine = document.documentElement;
  const sombre = () => racine.dataset.theme ? racine.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  const style = () => 'https://tiles.openfreemap.org/styles/' + (sombre() ? 'dark' : 'positron');
  const encre = () => getComputedStyle(racine).getPropertyValue('--encre').trim() || '#151515';

  const carte = new maplibregl.Map({
    container: el, style: style(),
    center: depart || [2.5, 46.5], zoom: depart ? 7 : 4.5, attributionControl: { compact: true },
    locale: {
      'Map.Title': d.nom || 'Carte',
      'NavigationControl.ZoomIn': d.zoomPlus || '+', 'NavigationControl.ZoomOut': d.zoomMoins || '-',
      'Popup.Close': d.fermer || 'Fermer', 'Marker.Title': d.nom || 'Carte',
      'AttributionControl.ToggleAttribution': d.credits || 'Crédits', 'AttributionControl.MapFeedback': d.credits || 'Crédits',
    },
  });
  carte.addControl(new maplibregl.NavigationControl({ showCompass: false }));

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
  carte.on('style.load', ajouterRayon);

  // Un bouton par lieu ; ouvre sa bulle au clic, à Entrée ou à Espace.
  const bornes = new maplibregl.LngLatBounds();
  const groupes = new Map();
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
    // Souris : on ouvre ici. Clavier (Entrée, Espace) : MapLibre ouvre déjà la bulle ; le clic simulé (detail = 0) est ignoré.
    point.addEventListener('click', ev => { ev.stopPropagation(); if (ev.detail) marque.togglePopup(); });
    if (!loin) bornes.extend([liste[0].lon, liste[0].lat]);
  }
  // MO7 : les points apparaissent en courte cascade (fondu seul : MapLibre place chaque point par sa propre transformation).
  if (window.AuxMouvement) [...el.querySelectorAll('.carte-point')].forEach((p, i) => window.AuxMouvement.anim(p, [{ opacity: 0 }, { opacity: 1 }], { d: 300, delai: 150 + Math.min(i, 5) * 40 }));
  // Si tout est loin, on cadre quand même sur ces points plutôt que sur un fond vide.
  if (bornes.isEmpty()) for (const e of evts) bornes.extend([e.lon, e.lat]);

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

  // Marges : les boutons de zoom sont en haut à droite, les crédits en bas à droite.
  const sw = bornes.getSouthWest(), ne = bornes.getNorthEast();
  if (!bornes.isEmpty()) {
    if (sw.lng === ne.lng && sw.lat === ne.lat) carte.jumpTo({ center: sw, zoom: 9 });
    else carte.fitBounds(bornes, { padding: { top: 60, bottom: 48, left: 36, right: 76 }, maxZoom: 10, duration: 0 });
  }

  // Changement de thème : on change de fond sans recréer la carte (les points restent).
  document.addEventListener('theme', () => carte.setStyle(style()));
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (!racine.dataset.theme) carte.setStyle(style()); });
})();
