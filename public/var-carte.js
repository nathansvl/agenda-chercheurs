// Carte du départ de l'accueil du Var (15/12/2026, choix dans ETAT-DE-L-ART.md, « Carte des temps de trajet de l'accueil
// du Var »). Sous le champ « D'où partez-vous ? » : la carte se centre sur le lieu choisi, puis dessine la zone qu'on
// atteint dans le temps coché, en voiture et en train. Les temps viennent d'une image par commune
// (public/var-carte/<code>.png, rouge = minutes en voiture, vert = minutes avec le train), calculée par
// collecte/var-carte/calculer.py, le même calcul que les temps qui rangent les sorties : rien n'est appelé au moment du
// geste. MapLibre et le fond OpenFreeMap (déjà servis au site des chercheurs) ne se chargent qu'au premier contact avec
// le champ du départ.
// Tracé (24/12/2026) : l'image des minutes est posée telle quelle sur la carte comme texture WebGL, et c'est la carte
// graphique qui découpe la zone au seuil choisi, pixel par pixel (couche personnalisée MapLibre). L'interpolation entre
// centres de cellules donne le bord des carrés marchants d'avant, et changer de temps ne change qu'un nombre passé au
// dessin : plus aucun contour calculé par le processeur (mesures dans ETAT-DE-L-ART.md, 24/12/2026).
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

  let grille = null, carte = null, couche = null, pret = null, depart = null, temps = null, codeCharge = '';
  const minutes = () => Number(form.querySelector('input[name=trajetMax]:checked')?.value) || 60;

  const charger = (src, type) => new Promise((ok, ko) => {
    const n = document.createElement(type === 'css' ? 'link' : 'script');
    if (type === 'css') { n.rel = 'stylesheet'; n.href = src; } else { n.src = src; }
    n.onload = ok; n.onerror = ko; document.head.append(n);
  });
  const webgl = () => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch (e) { return false; } };
  const rvb = (h) => { const m = h.replace('#', ''); return [0, 2, 4].map((k) => parseInt(m.slice(k, k + 2), 16) / 255); };

  // Couche personnalisée : un quadrilatère aux coins de la grille, texturé par l'image des minutes de la commune.
  // Le fragment lit les minutes interpolées et colore : surligneur dedans (v1, v2), hachures d'encre là où le train
  // arrive (v2), voile de papier dehors (v3), trait d'encre sur le bord. Largeurs en pixels d'écran grâce à fwidth.
  function creerCouche() {
    const X = (x) => (x + Math.PI * 6378137) / (2 * Math.PI * 6378137), Y = (y) => (Math.PI * 6378137 - y) / (2 * Math.PI * 6378137);
    const gx0 = X(grille.x0), gx1 = X(grille.x0 + grille.largeur * grille.pas), gy0 = Y(grille.y1), gy1 = Y(grille.y1 - grille.hauteur * grille.pas);
    const mode = variante === 'v3' ? 3 : variante === 'v2' ? 2 : 1;
    let prog, vao, tampon, tex, loc = {}, gl2 = false, aImage = false;
    const etat = { T: 60, dessine: null };
    return {
      id: 'zone', type: 'custom', renderingMode: '2d', etat,
      onAdd(map, gl) {
        // WebGL 2 seulement (indices de tableaux variables dans le shader) ; sans lui, la carte reste cachée.
        gl2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
        if (!gl2) { boite.hidden = true; return; }
        const vs = `#version 300 es
          in vec2 a_pos; out vec2 v_uv; uniform mat4 u_mat; uniform vec4 u_bord;
          void main() { v_uv = a_pos; gl_Position = u_mat * vec4(mix(u_bord.x, u_bord.z, a_pos.x), mix(u_bord.y, u_bord.w, a_pos.y), 0.0, 1.0); }`;
        // Carrés marchants dans le shader, la même règle que le tracé d'avant sur canvas : un carré relie quatre centres de
        // cellules ; sur chaque côté dont un bout est atteint et l'autre non, le bord passe là où l'interpolation linéaire
        // vaut le seuil, et ces points se relient en segments droits. Chaque pixel cherche son carré, teste s'il est du bon
        // côté des segments (dedans) et mesure sa distance au segment le plus proche (le trait, de largeur constante à
        // l'écran). Remplissage lissé sur quatre points par pixel.
        const fs = `#version 300 es
          precision highp float; in vec2 v_uv; out vec4 sortie; uniform sampler2D u_tex;
          uniform float u_T; uniform float u_mode; uniform float u_px; uniform vec2 u_taille; uniform vec3 u_jaune; uniform vec3 u_encre; uniform vec3 u_papier;
          const vec2 C[4] = vec2[4](vec2(0.0, 0.0), vec2(1.0, 0.0), vec2(1.0, 1.0), vec2(0.0, 1.0));
          float cote(vec2 a, vec2 b, vec2 q) { vec2 d = b - a, e = q - a; return d.x * e.y - d.y * e.x; }
          float distSeg(vec2 a, vec2 b, vec2 q) { vec2 d = b - a; float t = clamp(dot(q - a, d) / max(dot(d, d), 1e-8), 0.0, 1.0); return length(q - a - d * t); }
          // x : dedans (0 ou 1), y : distance au bord en cellules (grande s'il n'y en a pas dans ce carré).
          vec2 zone(vec2 p, bool trainSeul) {
            vec2 i = floor(p), f = p - i;
            vec4 t0 = texture(u_tex, (i + C[0] + 0.5) / u_taille), t1 = texture(u_tex, (i + C[1] + 0.5) / u_taille);
            vec4 t2 = texture(u_tex, (i + C[2] + 0.5) / u_taille), t3 = texture(u_tex, (i + C[3] + 0.5) / u_taille);
            vec4 tr = floor(vec4(t0.g, t1.g, t2.g, t3.g) * 255.0 + 0.5);
            vec4 vv = trainSeul ? tr : min(floor(vec4(t0.r, t1.r, t2.r, t3.r) * 255.0 + 0.5), tr);
            float V[4] = float[4](vv.x, vv.y, vv.z, vv.w);
            int n = 0, debut = -1;
            for (int k = 0; k < 4; k++) { if (V[k] <= u_T) { n++; if (debut < 0) debut = k; } }
            if (n == 0) return vec2(0.0, 99.0);
            if (n == 4) return vec2(1.0, 99.0);
            // Tour du carré depuis un coin atteint : les points de passage vont par paires, chacune encadre des coins non atteints.
            vec2 M[4]; vec2 O[2]; int m = 0;
            for (int j = 0; j < 4; j++) {
              int k = (debut + j) % 4, l = (k + 1) % 4;
              bool ik = V[k] <= u_T, il = V[l] <= u_T;
              if (ik != il) { M[m] = mix(C[k], C[l], (u_T - V[k]) / (V[l] - V[k])); if (ik) O[m / 2] = C[l]; m++; }
            }
            float dedans = 1.0, d = 99.0;
            for (int s = 0; s < 2; s++) {
              if (2 * s + 1 >= m) break;
              vec2 a = M[2 * s], b = M[2 * s + 1];
              if (cote(a, b, f) * cote(a, b, O[s]) > 0.0) dedans = 0.0;
              d = min(d, distSeg(a, b, f));
            }
            return vec2(dedans, d);
          }
          void main() {
            vec2 p = v_uv * u_taille - 0.5, jx = dFdx(p), jy = dFdy(p);
            float cellPx = max(length(jx), 1e-6);
            vec2 m = zone(p, false);
            vec2 o1 = 0.25 * (jx + jy), o2 = 0.25 * (jx - jy);
            float dedans = 0.25 * (zone(p + o1, false).x + zone(p - o1, false).x + zone(p + o2, false).x + zone(p - o2, false).x);
            float dansTrain = 0.0;
            if (u_mode > 1.5 && u_mode < 2.5) dansTrain = 0.25 * (zone(p + o1, true).x + zone(p - o1, true).x + zone(p + o2, true).x + zone(p - o2, true).x);
            float trait = clamp(0.5 + 0.25 * u_px + 0.5 - m.y / cellPx, 0.0, 1.0);
            vec4 c = vec4(0.0);
            if (u_mode > 2.5) { c = vec4(u_papier, 1.0) * 0.72 * (1.0 - dedans); }
            else {
              c = vec4(u_jaune, 1.0) * 0.6 * dedans;
              if (u_mode > 1.5) {
                float pas = 7.0 * u_px, h = mod(gl_FragCoord.x + gl_FragCoord.y, pas);
                float raie = clamp(1.6 * u_px + 0.5 - abs(h - pas * 0.5), 0.0, 1.0) * dansTrain * 0.85;
                c = vec4(u_encre, 1.0) * raie + c * (1.0 - raie);
              }
            }
            c = vec4(u_encre, 1.0) * trait + c * (1.0 - trait);
            sortie = c;
          }`;
        const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
        try {
          const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
          if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
          prog = p;
        } catch (e) { console.error('carte du départ :', e.message); boite.hidden = true; return; }
        for (const n of ['u_mat', 'u_bord', 'u_taille', 'u_tex', 'u_T', 'u_mode', 'u_px', 'u_jaune', 'u_encre', 'u_papier']) loc[n] = gl.getUniformLocation(prog, n);
        loc.a_pos = gl.getAttribLocation(prog, 'a_pos');
        tampon = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, tampon);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
        { vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.enableVertexAttribArray(loc.a_pos); gl.vertexAttribPointer(loc.a_pos, 2, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null); }
        tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
        for (const [k, val] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, val);
        this.gl = gl; this.map = map;
      },
      // L'image est envoyée une fois par commune, sans prémultiplication ni conversion de couleur : les octets restent des minutes.
      poserImage(bmp) {
        const gl = this.gl;
        if (!tex) return;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
        gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
        aImage = true; this.map.triggerRepaint();
      },
      render(gl, args) {
        if (!aImage || !prog) return;
        gl.useProgram(prog);
        gl.uniformMatrix4fv(loc.u_mat, false, args.defaultProjectionData ? args.defaultProjectionData.mainMatrix : args);
        gl.uniform4f(loc.u_bord, gx0, gy0, gx1, gy1); gl.uniform2f(loc.u_taille, grille.largeur, grille.hauteur);
        gl.uniform1f(loc.u_T, etat.T); gl.uniform1f(loc.u_mode, mode); gl.uniform1f(loc.u_px, window.devicePixelRatio || 1);
        gl.uniform3fv(loc.u_jaune, rvb(couleur('--surligneur', '#f3e7a4'))); gl.uniform3fv(loc.u_encre, rvb(couleur('--encre', '#151515'))); gl.uniform3fv(loc.u_papier, rvb(couleur('--papier', '#ffffff')));
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(loc.u_tex, 0);
        gl.bindVertexArray(vao);
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.bindVertexArray(null);
        if (etat.attendu != null && etat.attendu === etat.T) { etat.dessine = performance.now(); etat.attendu = null; if (etat.quandDessine) etat.quandDessine(); }
      },
    };
  }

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
      // Le style suffit : la zone se pose sans attendre que toutes les tuiles du fond soient arrivées.
      if (!carte.isStyleLoaded()) await new Promise((ok) => carte.once('style.load', ok));
      mesure.carte = carte;
      // Attribution repliée en « i » : MapLibre la déplie au premier chargement complet, on la replie après.
      const replier = () => { const a = elCarte.querySelector('.maplibregl-ctrl-attrib'); if (a) a.classList.remove('maplibregl-compact-show'); };
      replier(); carte.once('load', replier); carte.once('idle', replier);
      couche = creerCouche();
      // Sous les noms de lieux : la zone ne cache jamais une ville.
      const premierTexte = carte.getStyle().layers.find((l) => l.type === 'symbol')?.id;
      carte.addLayer(couche, premierTexte);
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
    // Les minutes restent lisibles en JavaScript pour l'emprise de la zone et la phrase du résumé.
    const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    const n = c.width * c.height, voiture = new Uint8Array(n), train = new Uint8Array(n), union = new Uint8Array(n);
    for (let i = 0; i < n; i++) { const v = d[4 * i], t = d[4 * i + 1]; voiture[i] = v; train[i] = t; union[i] = v < t ? v : t; }
    couche.poserImage(bmp);
    codeCharge = code; temps = { voiture, train, union };
    return temps;
  }

  // Emprise des cellules atteintes au seuil T, pour cadrer la carte sur la zone.
  function emprise(T) {
    const W = grille.largeur, H = grille.hauteur, u = temps.union;
    let c0 = W, c1 = -1, r0 = H, r1 = -1;
    for (let r = 0, i = 0; r < H; r++) for (let c = 0; c < W; c++, i++) if (u[i] <= T) { if (c < c0) c0 = c; if (c > c1) c1 = c; if (r < r0) r0 = r; if (r > r1) r1 = r; }
    if (c1 < 0) return null;
    const ll = (x, y) => [x / 6378137 * 180 / Math.PI, (2 * Math.atan(Math.exp(y / 6378137)) - Math.PI / 2) * 180 / Math.PI];
    const gx = (c) => grille.x0 + c * grille.pas, gy = (r) => grille.y1 - r * grille.pas;
    return [ll(gx(c0), gy(r1 + 1)), ll(gx(c1 + 1), gy(r0))];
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
    const tA = performance.now();
    const e = emprise(T);
    couche.etat.T = T; couche.etat.attendu = T;
    couche.etat.quandDessine = () => mesure.rendus.push({ T, code: depart.commune, traceMs: Math.round(couche.etat.dessine - tA), totalMs: Math.round(couche.etat.dessine - t0) });
    carte.__pin.setLngLat([depart.lon, depart.lat]).addTo(carte);
    if (e) carte.fitBounds(e, { padding: 16, duration: reduit() ? 0 : 450, maxZoom: 11.5 });
    carte.triggerRepaint();
    resume.textContent = phrase(T);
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
  // Dès qu'on touche le champ, la carte se prépare (bibliothèque, style du fond, grille) pendant qu'on tape : au lieu
  // choisi, il ne reste que l'image de la commune à lire.
  champ?.addEventListener('focus', () => { preparer().catch(() => {}); }, { once: true });
  // Lieu déjà connu au chargement (texte remis par le serveur ou par la sauvegarde de l'accueil) : on le retrouve.
  const initial = JSON.parse(boite.dataset.depart || 'null');
  if (initial) preparer().then(() => poser(initial)).catch(() => {});
  else if (champ && champ.value) fetch('/var/lieux?q=' + encodeURIComponent(champ.value)).then((r) => r.json()).then((r) => {
    const x = (r.lieux || []).find((l) => l.libelle === champ.value) || (r.lieux || [])[0];
    if (x) preparer().then(() => poser(x)).catch(() => {});
  }).catch(() => {});
  if (legende) legende.hidden = false;
})();
