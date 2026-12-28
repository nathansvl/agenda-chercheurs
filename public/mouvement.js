// Mouvement d'Aux aguets (MO1 à MO14, corrections du test à l'aveugle) et yeux du logo, validés par Nathan le 27/11/2026.
// Le noyau (anim, entrée de page) est posé en ligne dans Page.astro ; ce fichier ajoute :
// les yeux en pixel art image par image (S1 « le sourcil curieux », clignement, balayage pendant une vraie attente),
// l'attente d'une navigation, les ancres en défilement doux, le jour choisi du calendrier et « Haut de page ».
(() => {
  const M = window.AuxMouvement;
  if (!M) return;
  const racine = document.documentElement;

  /* ---------- Les yeux : chaque image est redessinée sur la grille du logo, jamais transformée ---------- */
  // Grille du logo (16 x 16, vue de y = 3 à y = 13). Œil gauche en x = 0, œil droit en x = 9, haut des yeux en y = 5.
  const OEIL = {
    ouvert: ['..###..', '.#####.', '#ww####', '#ww####', '#######', '####w##', '.#####.', '..###..'],
    droite: ['..###..', '.#####.', '###ww##', '###ww##', '#######', '#w#####', '.#####.', '..###..'],
    mi: ['.......', '.......', '.......', '#######', '#ww####', '####w##', '.#####.', '..###..'],
    ferme: ['.......', '.......', '.......', '.......', '#.....#', '.#####.', '.......', '.......'],
  };
  // Sourcils : motif et hauteur par rapport au haut de l'œil.
  const SOURCIL = {
    droit: { m: ['.#####.'], dy: -2 }, droitBas: { m: ['.#####.'], dy: -1 },
    arc: { m: ['.#####.', '#.....#'], dy: -4 }, arcHaut: { m: ['.#####.', '#.....#'], dy: -5 }, arcBas: { m: ['.#####.', '#.....#'], dy: -3 },
  };
  const I = (g, d, sg, sd, t, x) => ({ g, d, sg, sd, t, x: x || 0 });
  const CALME = I('ouvert', 'ouvert', 'droit', 'droit', 0);
  // S1, le sourcil curieux (seule expression retenue) : un sourcil monte en arc en deux images, le regard part à droite, tient, puis tout revient au calme.
  const S1 = [I('ouvert', 'ouvert', 'droit', 'arcBas', 110), I('ouvert', 'ouvert', 'droit', 'arc', 110), I('droite', 'droite', 'droit', 'arcHaut', 800, 1),
    I('ouvert', 'ouvert', 'droit', 'arc', 110), I('ouvert', 'ouvert', 'droit', 'arcBas', 110), CALME];
  // Clignement : mi-clos, fermé, mi-clos, les sourcils descendent d'une case (180 ms en tout).
  const CLIGNE = [I('mi', 'mi', 'droitBas', 'droitBas', 50), I('ferme', 'ferme', 'droitBas', 'droitBas', 80), I('mi', 'mi', 'droitBas', 'droitBas', 50), CALME];
  // Balayage d'une vraie attente : le regard va à gauche puis à droite, yeux et sourcils ensemble, de deux cases.
  const BALAYAGE = [I('ouvert', 'ouvert', 'droit', 'droit', 620, -2), I('ouvert', 'ouvert', 'droit', 'droit', 110), I('droite', 'droite', 'droit', 'droit', 620, 2), I('ouvert', 'ouvert', 'droit', 'droit', 110)];

  function pixels(img) {
    const p = new Map();
    const poser = (motif, x0, y0) => motif.forEach((l, y) => [...l].forEach((ch, x) => { if (ch !== '.') p.set((x0 + x) + ',' + (y0 + y), ch); }));
    poser(OEIL[img.g], 0 + img.x, 5); poser(OEIL[img.d], 9 + img.x, 5);
    poser(SOURCIL[img.sg].m, 0 + img.x, 5 + SOURCIL[img.sg].dy); poser(SOURCIL[img.sd].m, 9 + img.x, 5 + SOURCIL[img.sd].dy);
    return p;
  }
  // Une image en rectangles d'un pixel de haut, une rangée à la fois (même écriture que Logo.astro).
  // 30/11/2026 : les reflets retombent sur la couleur du papier, jamais sur un blanc fixe (pupilles invisibles en mode sombre).
  function svgDe(img) {
    const p = pixels(img), rangs = new Map();
    for (const [k, c] of p) { const [x, y] = k.split(',').map(Number); if (!rangs.has(y)) rangs.set(y, []); rangs.get(y).push([x, c]); }
    let s = '';
    for (const y of [...rangs.keys()].sort((a, b) => a - b)) {
      const l = rangs.get(y).sort((a, b) => a[0] - b[0]);
      for (let i = 0; i < l.length;) {
        let j = i; while (j + 1 < l.length && l[j + 1][0] === l[j][0] + 1 && l[j + 1][1] === l[i][1]) j++;
        const fill = l[i][1] === 'w' ? 'var(--logo-reflet,var(--papier,#fff))' : 'currentColor';
        s += '<rect x="' + l[i][0] + '" y="' + y + '" width="' + (j - i + 1) + '" height="1" fill="' + fill + '"/>';
        i = j + 1;
      }
    }
    return s;
  }
  const CACHE = new Map();
  // 30/11/2026 (mise en page d'application) : la marque est à la fois dans l'en-tête du téléphone et dans la colonne de
  // l'ordinateur ; seul le logo qui se voit s'anime.
  const logos = [...document.querySelectorAll('.marque-site svg.logo')];
  const logo = logos.find(x => x.getClientRects().length) || logos[0];
  function poser(img) { if (!logo) return; const k = JSON.stringify(img); if (!CACHE.has(k)) CACHE.set(k, svgDe(img)); logo.innerHTML = CACHE.get(k); }

  let minuteur = null, enCours = null, derniereFrappe = 0, dernierS1 = 0;
  function arreter() { clearTimeout(minuteur); minuteur = null; if (enCours) { enCours = null; poser(CALME); } }
  function jouer(nom, seq, boucle) {
    if (!logo || M.reduit()) return false;
    arreter(); enCours = nom;
    let k = 0;
    const pas = () => {
      const img = seq[k]; poser(img); k++;
      if (k < seq.length) minuteur = setTimeout(pas, img.t);
      else if (boucle) { k = 0; minuteur = setTimeout(pas, img.t); }
      else { minuteur = null; enCours = null; }
    };
    pas();
    return true;
  }
  const cligner = () => { if (!enCours) jouer('cligne', CLIGNE); };
  const curieux = () => { if (!enCours && Date.now() - dernierS1 > 2500 && Date.now() - derniereFrappe > 1500) { dernierS1 = Date.now(); jouer('s1', S1); } };

  // Jamais pendant une saisie.
  document.addEventListener('keydown', () => { derniereFrappe = Date.now(); if (enCours === 's1') arreter(); }, true);
  // S1 au survol du logo.
  if (logo) logo.closest('.marque-site').addEventListener('mouseenter', curieux);
  // S1 à l'arrivée sur l'accueil, une fois par session, quand le titre est composé.
  try {
    if (racine.dataset.page === '/' && !racine.dataset.connecte && !sessionStorage.getItem('aa-s1')) {
      sessionStorage.setItem('aa-s1', '1');
      setTimeout(curieux, 1300);
    }
  } catch (e) {}
  // Boucle (demande de Nathan du 28/11/2026) : S1 tout seul, un départ toutes les 3 à 4 s (téléphone compris), le premier
  // peu après l'arrivée. Jamais onglet caché, pendant une saisie ou une attente (balayage), ni en mouvement réduit (jouer() refuse).
  (function boucle(delai) {
    setTimeout(() => { if (!document.hidden && !enCours && Date.now() - derniereFrappe > 1500) { dernierS1 = Date.now(); jouer('s1', S1); } boucle(3000 + Math.random() * 1000); }, delai);
  })(1300);
  // Changement de thème : un clignement, le temps que les yeux s'habituent (MO11).
  document.addEventListener('theme', () => setTimeout(cligner, 120));

  // Vraie attente : rien avant 400 ms ; au-delà, le regard balaie. À la fin, un clignement (MO4).
  function attendre() {
    let fini = false, balaie = false;
    const t = setTimeout(() => { if (!fini) balaie = jouer('balayage', BALAYAGE, true); }, 400);
    return () => { if (fini) return; fini = true; clearTimeout(t); if (balaie && enCours === 'balayage') { arreter(); setTimeout(cligner, 60); } };
  }
  // Sourcil curieux à la demande (fin de l'écran d'analyse, 30/11/2026) : part même juste après un balayage.
  const s1 = () => { dernierS1 = Date.now(); return jouer('s1', S1); };
  window.AuxYeux = { attendre, cligner, curieux: s1 };

  /* ---------- Attente d'une navigation (lien ou formulaire qui charge une autre page) ---------- */
  const main = document.getElementById('contenu');
  let finAttente = null, voile = null;
  let garde = null;
  // Passe 3 à l'aveugle (P3-20, 01/12/2026) : « écran entièrement blanc plusieurs secondes » après « Voir mon agenda »,
  // « Enregistrer » et les lointains. La page en cours reste affichée et une fine barre, en haut, dit que la suite arrive :
  // elle avance par transform seul, lentement et sans jamais finir d'elle-même ; immobile (pleine largeur) en mouvement réduit.
  const barre = document.createElement('div');
  barre.className = 'barre-chargement'; barre.hidden = true; barre.setAttribute('aria-hidden', 'true');
  document.body.append(barre);
  let barreMin = null, barreN = 0;
  function barreDebut() {
    barreN++;
    if (barreN > 1) return;
    clearTimeout(barreMin);
    barreMin = setTimeout(() => {
      if (!barreN) return;
      barre.hidden = false;
      barre.getAnimations().forEach(a => a.cancel());
      if (M.reduit()) { barre.style.transform = 'none'; return; }
      barre.style.transform = '';
      barre.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(.3)', offset: .1 }, { transform: 'scaleX(.9)' }], { duration: 8000, easing: 'cubic-bezier(.2,.6,.3,1)', fill: 'forwards' });
    }, 120);
  }
  function barreFin() {
    if (!barreN) return;
    barreN = Math.max(0, barreN - 1);
    if (barreN) return;
    clearTimeout(barreMin);
    if (barre.hidden) return;
    // 03/12/2026 : le fondu part de l'opacité réelle. La règle de la barre P8-08 (da6.css) laisse celle-ci à 0 ; un fondu
    // qui partait de 1 la faisait surgir 200 ms à la fin de chaque chargement de l'agenda.
    const a = M.reduit() ? null : barre.animate([{ opacity: getComputedStyle(barre).opacity }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
    const fin = () => { if (!barreN) { barre.hidden = true; barre.getAnimations().forEach(x => x.cancel()); } };
    if (a) a.onfinish = fin; else fin();
  }
  window.AuxBarre = { debut: barreDebut, fin: barreFin };
  function partir(bouton) {
    if (finAttente) return;
    finAttente = attendre();
    barreDebut();
    // Un bouton sans libellé d'attente prévu dit « Chargement… » (seulement un bouton de texte seul, jamais une icône).
    if (bouton && !bouton.dataset.attente && bouton.tagName === 'BUTTON' && !bouton.children.length && racine.dataset.chargement && bouton.textContent.trim()) bouton.dataset.attente = racine.dataset.chargement;
    // Une réponse qui ne change pas de page (téléchargement, 204) ne doit pas laisser l'attente tourner.
    garde = setTimeout(revenir, 10000);
    // Au-delà de 400 ms, le contenu s'estompe : on voit que la suite arrive, sans page blanche.
    voile = setTimeout(() => { if (!main) return; M.anim(main, [{ opacity: 1 }, { opacity: .55 }], { d: 240 }); main.style.opacity = '.55'; }, 400);
    if (bouton && bouton.dataset.attente && bouton.textContent !== bouton.dataset.attente) {
      // MO2 : le libellé s'efface puis « Envoi… » apparaît, sans que le bouton change de largeur sous le doigt.
      bouton.style.minInlineSize = bouton.offsetWidth + 'px';
      bouton.setAttribute('aria-busy', 'true');
      const a = M.anim(bouton, [{ opacity: 1 }, { opacity: 0 }], { d: 140 });
      const suite = () => { bouton.textContent = bouton.dataset.attente; M.anim(bouton, [{ opacity: 0 }, { opacity: 1 }], { d: 220 }); };
      if (a) a.onfinish = suite; else suite();
    }
  }
  function revenir() {
    clearTimeout(garde);
    if (finAttente) barreFin();
    if (finAttente) { finAttente(); finAttente = null; }
    clearTimeout(voile);
    if (main) { main.style.removeProperty('opacity'); main.getAnimations().forEach(a => a.cancel()); }
  }
  addEventListener('pageshow', e => { if (e.persisted) revenir(); });
  document.addEventListener('click', ev => {
    const a = ev.target.closest && ev.target.closest('a[href]');
    if (!a || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    if ((a.target && a.target !== '_self') || a.hasAttribute('download')) return;
    const u = new URL(a.href, location.href);
    if (u.origin !== location.origin || /\.(ics|pdf|csv|zip)$/i.test(u.pathname) || u.pathname.startsWith('/abonnement') || u.pathname.startsWith('/api/')) return;
    // Même page avec une ancre : défilement doux et focus sur la cible (MO12, MO13), jamais de saut.
    if (u.pathname === location.pathname && u.search === location.search && u.hash) {
      if (ev.defaultPrevented) return;
      const cible = document.getElementById(decodeURIComponent(u.hash.slice(1)));
      if (!cible) return;
      ev.preventDefault();
      allerA(cible, a);
      return;
    }
    setTimeout(() => { if (!ev.defaultPrevented) partir(null); }, 0);
  });
  document.addEventListener('submit', ev => {
    const f = ev.target;
    if (!f || (f.method || '').toLowerCase() === 'dialog') return;
    setTimeout(() => { if (!ev.defaultPrevented) partir(ev.submitter || f.querySelector('[type=submit]')); }, 0);
  });

  /* ---------- Ancres : défilement doux, focus sur la cible, jour choisi marqué dans le calendrier ---------- */
  function allerA(cible, depuis) {
    if (!cible.hasAttribute('tabindex') && !/^(A|BUTTON|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(cible.tagName)) cible.setAttribute('tabindex', '-1');
    const td = depuis && depuis.closest('table.cal td');
    if (td) {
      document.querySelectorAll('table.cal td.choisi').forEach(x => { x.classList.remove('choisi'); const n = x.querySelector('a.num'); if (n) n.removeAttribute('aria-current'); });
      td.classList.add('choisi'); const num = td.querySelector('a.num'); if (num) num.setAttribute('aria-current', 'date');
    }
    cible.scrollIntoView({ block: 'start', behavior: M.reduit() ? 'auto' : 'smooth' });
    try { cible.focus({ preventScroll: true, focusVisible: true }); } catch (e) { cible.focus({ preventScroll: true }); }
  }

  /* ---------- Haut de page (MO12) : après un écran de défilement ; sur un écran étroit, seulement quand on remonte ---------- */
  const haut = document.createElement('button');
  haut.type = 'button'; haut.className = 'haut-de-page'; haut.hidden = true;
  haut.setAttribute('aria-label', racine.dataset.haut || ''); haut.title = racine.dataset.haut || '';
  haut.innerHTML = racine.dataset.icoHaut || '';  // picto « haut » de src/lib/pictos.ts, posé par layouts/Page.astro
  document.body.append(haut);
  let visible = false, dernierY = scrollY;
  const large = () => (innerWidth - 880) / 2 >= 72;
  function majHaut() {
    const y = scrollY, monte = y < dernierY - 4, descend = y > dernierY + 4;
    if (Math.abs(y - dernierY) > 4) dernierY = y;
    const loin = y > innerHeight && document.body.scrollHeight > innerHeight * 2.2;
    const doit = loin && (large() || (visible ? !descend : monte));
    if (doit === visible) return;
    visible = doit;
    if (doit) { haut.hidden = false; M.anim(haut, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { d: 300 }); }
    else if (haut.contains(document.activeElement)) { visible = true; }
    else { const a = M.anim(haut, [{ opacity: 1 }, { opacity: 0 }], { d: 200 }); const f = () => { if (!visible) haut.hidden = true; }; if (a) a.onfinish = f; else f(); }
  }
  addEventListener('scroll', majHaut, { passive: true });
  addEventListener('resize', majHaut);
  haut.addEventListener('click', () => {
    scrollTo({ top: 0, behavior: M.reduit() ? 'auto' : 'smooth' });
    const h1 = main && main.querySelector('h1');
    if (h1) { if (!h1.hasAttribute('tabindex')) h1.setAttribute('tabindex', '-1'); try { h1.focus({ preventScroll: true, focusVisible: true }); } catch (e) { h1.focus({ preventScroll: true }); } }
    visible = false; haut.hidden = true;
  });
})();
