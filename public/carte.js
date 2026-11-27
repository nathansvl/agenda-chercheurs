// Carte libre (MapLibre, fond OpenFreeMap), sans pistage.
(function () {
  const el = document.getElementById('carte');
  if (!el || !window.maplibregl) return;
  const evts = JSON.parse(el.dataset.evenements || '[]');
  const depart = JSON.parse(el.dataset.depart || 'null');
  const rayon = Number(el.dataset.rayon || 0);
  const echapper = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const carte = new maplibregl.Map({
    container: el, style: 'https://tiles.openfreemap.org/styles/positron',
    center: depart || [2.5, 46.5], zoom: depart ? 7 : 4.5, attributionControl: { compact: true },
    locale: { 'NavigationControl.ZoomIn': '+', 'NavigationControl.ZoomOut': '−' },
  });
  carte.addControl(new maplibregl.NavigationControl({ showCompass: false }));
  carte.on('load', () => {
    const bornes = new maplibregl.LngLatBounds();
    if (depart && rayon) {
      const pts = [];
      for (let i = 0; i <= 64; i++) {
        const a = (i / 64) * 2 * Math.PI;
        const p = [depart[0] + (rayon / (111 * Math.cos(depart[1] * Math.PI / 180))) * Math.cos(a), depart[1] + (rayon / 111) * Math.sin(a)];
        pts.push(p); bornes.extend(p);
      }
      carte.addSource('rayon', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'Polygon', coordinates: [pts] } } });
      carte.addLayer({ id: 'rayon', type: 'line', source: 'rayon', paint: { 'line-color': '#17201c', 'line-width': 1.5, 'line-dasharray': [2, 2] } });
      const toi = document.createElement('div');
      toi.setAttribute('role', 'img'); toi.setAttribute('aria-label', el.dataset.toi || '');
      toi.style.cssText = 'width:16px;height:16px;background:#17201c;border:3px solid #f1df3f;transform:rotate(45deg)';
      new maplibregl.Marker({ element: toi }).setLngLat(depart).setPopup(new maplibregl.Popup({ offset: 10 }).setText(el.dataset.toi || '')).addTo(carte);
    }
    const groupes = new Map();
    for (const e of evts) { const k = e.lat + ',' + e.lon; groupes.set(k, [...(groupes.get(k) || []), e]); }
    for (const [, liste] of groupes) {
      const point = document.createElement('button');
      point.type = 'button';
      point.setAttribute('aria-label', liste.map(e => `${e.titre}, ${e.date}`).join(' ; '));
      point.style.cssText = `width:16px;height:16px;border-radius:50%;border:2px solid #fff;padding:0;cursor:pointer;background:${liste.every(e => e.loin) ? '#8b938e' : '#2a4c9b'}`;
      const html = liste.map(e => `<p style="margin:0 0 6px"><a href="/agenda?vue=liste#e-${encodeURIComponent(e.id)}">${echapper(e.titre)}</a><br><small>${echapper(e.date)}${e.ville ? ', ' + echapper(e.ville) : ''}</small></p>`).join('');
      new maplibregl.Marker({ element: point }).setLngLat([liste[0].lon, liste[0].lat]).setPopup(new maplibregl.Popup({ offset: 10, maxWidth: '280px' }).setHTML(html)).addTo(carte);
      if (!liste.every(e => e.loin)) bornes.extend([liste[0].lon, liste[0].lat]);
    }
    if (!bornes.isEmpty()) carte.fitBounds(bornes, { padding: 40, maxZoom: 10, duration: 0 });
  });
})();
