// Carte du départ de l'accueil du Var (15/12/2026, choix dans ETAT-DE-L-ART.md, « Carte des temps de trajet de l'accueil
// du Var »). Sous le champ « D'où partez-vous ? » : la carte se centre sur le lieu choisi, puis dessine la zone qu'on
// atteint dans le temps coché, en voiture et en train. Les temps viennent d'une image par commune
// (public/var-carte/<code>.png, rouge = minutes en voiture, vert = minutes avec le train), calculée par
// collecte/var-carte/calculer.py, le même calcul que les temps qui rangent les sorties : rien n'est appelé au moment du
// geste. MapLibre et le fond OpenFreeMap (déjà servis au site des chercheurs) ne se chargent qu'au premier lieu choisi.
// Variantes de présentation (page de choix cadrage/var-carte-depart) : v1 zone réunie, v2 voiture et train distingués,
// v3 tout est voilé sauf la zone.
(function () {
  const boite = document.querySelector('[data-carte-depart]');
  if (!boite) return;
  const variante = boite.dataset.variante || 'v1';
  const elCarte = boite.querySelector('[data-cd-carte]');
  const resume = boite.querySelector('[data-cd-resume]');
  const legende = boite.querySelector('[data-cd-legende]');
  const form = boite.closest('form') || document;
  const champ = form.querySelector('input[name=depart_texte]');
  const reduit = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sombre = () => { const r = document.documentElement; return r.dataset.theme ? r.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
  const couleur = (nom, repli) => getComputedStyle(document.documentElement).getPropertyValue(nom).trim() || repli;
  const mesure = (window.__carteDepart = { variante, rendus: [] });

  let grille = null, carte = null, toileZone = null, pret = null, depart = null, temps = null, codeCharge = '';
  const minutes = () => Number(form.querySelector('input[name=trajetMax]:checked')?.value) || 60;

  const charger = (src, type) => new Promise((ok, ko) => {
    const n = document.createElement(type === 'css' ? 'link' : 'script');
    if (type === 'css') { n.rel = 'stylesheet'; n.href = src; } else { n.src = src; }
    n.onload = ok; n.onerror = ko; document.head.append(n);
  });
  const webgl = () => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; } };

  function preparer() {
    if (pret) return pret;
    pret = (async () => {
      const [g] = await Promise.all([
        fetch('/var-carte/grille.json').then((r) => r.json()),
        window.maplibregl ? null : Promise.all([charger('/vendor/maplibre-gl.css', 'css'), charger('/vendor/maplibre-gl.js')]),
      ]);
      grille = g;
      if (!window.maplibregl || !webgl()) throw new Error('carte impossible');
      carte = new maplibregl.Map({
        container: elCarte, style: 'https://tiles.openfreemap.org/styles/' + (sombre() ? 'dark' : 'positron'),
        bounds: [grille.coins[3], grille.coins[1]], interactive: false, attributionControl: false,
        fadeDuration: 0, localIdeographFontFamily: 'sans-serif',
      });
      carte.addControl(new maplibregl.AttributionControl({ compact: true }));
      await new Promise((ok) => carte.on('load', ok));
      mesure.carte = carte;
      const a = elCarte.querySelector('.maplibregl-ctrl-attrib'); if (a) a.classList.remove('maplibregl-compact-show');
      toileZone = document.createElement('canvas'); toileZone.width = toileZone.height = 1;
      carte.addSource('zone', { type: 'canvas', canvas: toileZone, coordinates: grille.coins, animate: false });
      // Sous les noms de lieux : la zone ne cache jamais une ville.
      const premierTexte = carte.getStyle().layers.find((l) => l.type === 'symbol')?.id;
      carte.addLayer({ id: 'zone', type: 'raster', source: 'zone', paint: { 'raster-opacity': 1, 'raster-resampling': 'linear', 'raster-fade-duration': 0 } }, premierTexte);
      const pin = document.createElement('div'); pin.className = 'cd-pin';
      carte.__pin = new maplibregl.Marker({ element: pin, anchor: 'bottom' });
    })();
    pret.catch(() => { boite.hidden = true; });
    return pret;
  }

  async function lireTemps(code) {
    if (code === codeCharge) return temps;
    const r = await fetch('/var-carte/' + code + '.png');
    if (!r.ok) return null;
    const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    const n = c.width * c.height, voiture = new Uint8Array(n), train = new Uint8Array(n);
    for (let i = 0; i < n; i++) { voiture[i] = d[4 * i]; train[i] = d[4 * i + 1]; }
    codeCharge = code; temps = { voiture, train };
    return temps;
  }

  // Couleurs : la zone prend le surligneur du Var, son contour l'encre ; le train se distingue par des hachures d'encre.
  const rgba = (h, a) => { const m = h.replace('#', ''); return `rgba(${[0, 2, 4].map((k) => parseInt(m.slice(k, k + 2), 16)).join(',')},${a})`; };

  // Contour par carrés marchants (marching squares) : les minutes sont lues aux centres des cellules de 400 m (environ 290 m
  // au sol) et le bord passe là où l'interpolation linéaire vaut exactement T. Le bord suit donc la valeur, pas l'escalier
  // des cellules. L'intérieur plein se pose par rectangles, seuls les carrés traversés par le bord deviennent des polygones.
  function trace(val, W, c0, r0, w, h, T, S, chemin, trait) {
    const v = (c, r) => val[(r0 + r) * W + c0 + c];
    const X = (c) => (c + 0.5) * S, Y = (r) => (r + 0.5) * S;
    for (let r = 0; r < h - 1; r++) {
      let debut = -1;
      for (let c = 0; c < w - 1; c++) {
        const a = v(c, r), b = v(c + 1, r), d = v(c + 1, r + 1), e = v(c, r + 1);
        const ia = a <= T, ib = b <= T, id = d <= T, ie = e <= T;
        const plein = ia && ib && id && ie;
        if (plein) { if (debut < 0) debut = c; continue; }
        if (debut >= 0) { chemin.rect(X(debut), Y(r), (c - debut) * S, S); debut = -1; }
        if (!(ia || ib || id || ie)) continue;
        // Coins dans l'ordre haut-gauche, haut-droite, bas-droite, bas-gauche, avec les points de passage entre deux.
        const coins = [[X(c), Y(r), a, ia], [X(c + 1), Y(r), b, ib], [X(c + 1), Y(r + 1), d, id], [X(c), Y(r + 1), e, ie]];
        const pts = [], bords = [];
        for (let k = 0; k < 4; k++) {
          const p = coins[k], q = coins[(k + 1) % 4];
          if (p[3]) pts.push([p[0], p[1]]);
          if (p[3] !== q[3]) { const t = (T - p[2]) / (q[2] - p[2]); const m = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; pts.push(m); bords.push(m); }
        }
        chemin.moveTo(pts[0][0], pts[0][1]); for (let k = 1; k < pts.length; k++) chemin.lineTo(pts[k][0], pts[k][1]); chemin.closePath();
        if (trait) for (let k = 0; k + 1 < bords.length; k += 2) { trait.moveTo(bords[k][0], bords[k][1]); trait.lineTo(bords[k + 1][0], bords[k + 1][1]); }
      }
      if (debut >= 0) { chemin.rect(X(debut), Y(r), (w - 1 - debut) * S, S); }
    }
  }

  function dessiner(T) {
    const t0 = performance.now();
    const W = grille.largeur, H = grille.hauteur, { voiture, train } = temps;
    const n = W * H;
    const union = new Uint8Array(n);
    for (let i = 0; i < n; i++) union[i] = voiture[i] < train[i] ? voiture[i] : train[i];
    // Emprise des cellules atteintes, plus une marge : on ne dessine que là.
    let c0 = W, c1 = -1, r0 = H, r1 = -1;
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) if (union[r * W + c] <= T) { if (c < c0) c0 = c; if (c > c1) c1 = c; if (r < r0) r0 = r; if (r > r1) r1 = r; }
    if (c1 < 0) return null;
    const emprise = [c0, r0, c1, r1];
    const M = variante === 'v3' ? 400 : 2;   // v3 voile toute la carte autour de la zone
    c0 = Math.max(0, c0 - M); r0 = Math.max(0, r0 - M); c1 = Math.min(W - 1, c1 + M); r1 = Math.min(H - 1, r1 + M);
    const w = c1 - c0 + 1, h = r1 - r0 + 1;
    const S = Math.max(2, Math.min(8, Math.floor(1600 / Math.max(w, h))));
    const toile = toileZone; toile.width = w * S; toile.height = h * S;
    const ctx = toile.getContext('2d');
    ctx.clearRect(0, 0, toile.width, toile.height);
    const jaune = couleur('--surligneur', '#f3e7a4'), encre = couleur('--encre', '#151515'), papier = couleur('--papier', '#ffffff');
    const zone = new Path2D(), bord = new Path2D();
    const tA = performance.now(); trace(union, W, c0, r0, w, h, T, S, zone, bord); const tB = performance.now();
    if (variante === 'v3') {
      ctx.fillStyle = rgba(papier, 0.72); ctx.fillRect(0, 0, toile.width, toile.height);
      ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = '#000'; ctx.fill(zone); ctx.globalCompositeOperation = 'source-over';
    } else {
      ctx.fillStyle = rgba(jaune, 0.6); ctx.fill(zone);
      if (variante === 'v2') {
        // Le train en hachures d'encre par-dessus : îlots autour des gares atteintes.
        const zt = new Path2D(); trace(train, W, c0, r0, w, h, T, S, zt, null);
        const motif = document.createElement('canvas'); motif.width = motif.height = 3 * S;
        const m = motif.getContext('2d'); m.strokeStyle = rgba(encre, 0.85); m.lineWidth = Math.max(1, S * 0.45);
        m.beginPath(); m.moveTo(0, 3 * S); m.lineTo(3 * S, 0); m.moveTo(-S, S); m.lineTo(S, -S); m.moveTo(2 * S, 4 * S); m.lineTo(4 * S, 2 * S); m.stroke();
        ctx.fillStyle = ctx.createPattern(motif, 'repeat'); ctx.fill(zt);
      }
    }
    const tC = performance.now();
    ctx.strokeStyle = encre; ctx.lineWidth = Math.max(1.5, S * 0.55); ctx.lineCap = 'round'; ctx.stroke(bord);
    mesure.detail = { avant: tA - t0, trace: tB - tA, remplir: tC - tB, trait: performance.now() - tC, S, w, h };
    const ll = (x, y) => [x / 6378137 * 180 / Math.PI, (2 * Math.atan(Math.exp(y / 6378137)) - Math.PI / 2) * 180 / Math.PI];
    const gx = (c) => grille.x0 + c * grille.pas, gy = (r) => grille.y1 - r * grille.pas;
    const coins = [ll(gx(c0), gy(r0)), ll(gx(c1 + 1), gy(r0)), ll(gx(c1 + 1), gy(r1 + 1)), ll(gx(c0), gy(r1 + 1))];
    return { coins, ms: performance.now() - t0, emprise: [ll(gx(emprise[0]), gy(emprise[3] + 1)), ll(gx(emprise[2] + 1), gy(emprise[1]))] };
  }

  // « jusqu'à Toulon, Brignoles et Bandol » : dans chaque quart autour du départ, la ville la plus peuplée du
  // bord de la zone, puis les trois plus peuplées d'entre elles. En v2, les villes qu'on n'atteint qu'en train sont dites à part.
  function phrase(T) {
    const { voiture, train } = temps, W = grille.largeur;
    const ici = grille.communes.find((c) => c.code === depart.commune);
    const cx = depart.cell % W, cy = Math.floor(depart.cell / W);
    const quarts = [null, null, null, null], trains = [];
    for (const c of grille.communes) {
      if (c.cell < 0 || c.code === depart.commune) continue;
      const v = voiture[c.cell] <= T, t = train[c.cell] <= T;
      const dx = (c.cell % W) - cx, dy = Math.floor(c.cell / W) - cy, d = Math.hypot(dx, dy);
      if (v || (t && variante !== 'v2')) {
        if (c.pop < 2000) continue;
        const q = Math.floor(((Math.atan2(dy, dx) + Math.PI * 1.25) % (2 * Math.PI)) / (Math.PI / 2)) % 4;
        (quarts[q] = quarts[q] || []).push({ nom: c.nom, pop: c.pop, d });
      } else if (t && c.pop >= 8000) trains.push(c);
    }
    // Dans chaque quart, la ville la plus connue (la plus peuplée) du bord de la zone : au-delà de 55 % de la plus lointaine.
    const bords = quarts.filter(Boolean).map((l) => { const m = Math.max(...l.map((x) => x.d)); return l.filter((x) => x.d >= 0.55 * m).sort((a, b) => b.pop - a.pop)[0]; });
    const villes = bords.sort((a, b) => b.pop - a.pop).slice(0, 3).map((x) => x.nom);
    const liste = (l) => l.length > 1 ? l.slice(0, -1).join(', ') + ' et ' + l[l.length - 1] : l[0];
    const duree = T >= 60 ? '1 h' : T + ' min';
    let s = villes.length ? `En ${duree} : jusqu'à ${liste(villes)}.` : `En ${duree} : les environs ${ici ? de(ici.nom) : ''}.`;
    if (variante === 'v2' && trains.length) s += ` En train, aussi ${liste(trains.sort((a, b) => b.pop - a.pop).slice(0, 2).map((c) => c.nom))}.`;
    return s;
  }
  const de = (n) => /^Le /.test(n) ? 'du ' + n.slice(3) : /^Les /.test(n) ? 'des ' + n.slice(4) : /^[aeiouyhâéèêîôAEIOUYHÉÈ]/.test(n) ? "d'" + n : 'de ' + n;

  let tour = 0;
  async function mettreAJour() {
    if (!depart) return;
    const moi = ++tour, t0 = performance.now();
    boite.hidden = false;
    try { await preparer(); } catch (e) { return; }
    const tps = await lireTemps(depart.commune);
    if (moi !== tour) return;
    if (!tps) { boite.hidden = true; return; }
    const T = minutes();
    const r = dessiner(T);
    carte.__pin.setLngLat([depart.lon, depart.lat]).addTo(carte);
    if (r) {
      const src = carte.getSource('zone');
      src.setCoordinates(r.coins);
      src.play(); src.pause();
      carte.fitBounds(r.emprise, { padding: 16, duration: reduit() ? 0 : 450, maxZoom: 11.5 });
    }
    resume.textContent = phrase(T);
    mesure.rendus.push({ T, code: depart.commune, dessinMs: Math.round(r ? r.ms : 0), totalMs: Math.round(performance.now() - t0) });
  }

  // Le départ : le lieu touché dans les suggestions, ou celui que le serveur connaît déjà (profil, retour sur la page).
  const poser = (x) => {
    if (!x || x.lat == null) return;
    const cell = grilleCell(x.lon, x.lat);
    depart = { lat: x.lat, lon: x.lon, commune: x.code, nom: x.nom, cell };
    mettreAJour();
  };
  const grilleCell = (lon, lat) => {
    if (!grille) return -1;
    const X = lon * Math.PI / 180 * 6378137, Y = Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) * 6378137;
    const c = Math.floor((X - grille.x0) / grille.pas), r = Math.floor((grille.y1 - Y) / grille.pas);
    return c < 0 || r < 0 || c >= grille.largeur || r >= grille.hauteur ? -1 : r * grille.largeur + c;
  };
  form.addEventListener('lieu-choisi', (e) => { preparer().then(() => poser(e.detail)).catch(() => {}); });
  form.addEventListener('change', (e) => { if (e.target.name === 'trajetMax') mettreAJour(); });
  champ?.addEventListener('input', () => { if (!champ.value) { depart = null; boite.hidden = true; } });
  // Lieu déjà connu au chargement (texte remis par le serveur ou par la sauvegarde de l'accueil) : on le retrouve.
  const initial = JSON.parse(boite.dataset.depart || 'null');
  if (initial) preparer().then(() => poser(initial)).catch(() => {});
  else if (champ && champ.value) fetch('/var/lieux?q=' + encodeURIComponent(champ.value)).then((r) => r.json()).then((r) => {
    const x = (r.lieux || []).find((l) => l.libelle === champ.value) || (r.lieux || [])[0];
    if (x) preparer().then(() => poser(x)).catch(() => {});
  }).catch(() => {});
  if (legende) legende.hidden = false;
})();
