// La colonne de gauche, côté agenda (01/12/2026, retour de Nathan : « 2 sidebar c'est assez oppressant, ce serait chouette
// d'en avoir qu'une seule », « quand on over avec la souris un événement… que ça vienne mettre en surbrillance dans la
// side-barre la date, la catégorie, le type d'événement, en live, de manière hyper fluide et rapide »).
// 1. Le mois en petit (ancienne colonne de droite) : un point sous chaque jour qui a un événement visible, un clic mène au
//    premier de ce jour. Tout est relu dans la liste affichée : les filtres instantanés s'y reflètent aussitôt.
// 2. Les rubriques repliables (types, format, options) : l'état choisi est retenu dans ce navigateur, et une rubrique
//    repliée affiche son choix en cours à côté de son titre.
// 3. Le survol d'une fiche (souris) ou son focus (clavier) allume dans la colonne ses sujets et personnes, son type, son
//    jour, son format, « lointain » et « Enregistrés ». Délégation sur la liste, une classe « lie » posée ou retirée par
//    élément, aucune lecture de mise en page ; les éléments sont retrouvés par des tables refaites seulement quand la
//    colonne change (synchro avec le serveur).
(() => {
  const col = document.querySelector('[data-colonne]');
  const zone = document.getElementById('resultats');
  const panneau = document.getElementById('panneau');
  if (!zone || !panneau) return;
  const reduit = matchMedia('(prefers-reduced-motion: reduce)');
  const pad = (n) => String(n).padStart(2, '0');
  const ajd = (() => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; })();
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------- 1. Le mois ----------
  let mois = null;   // « AAAA-MM » affiché
  let dernier_html = '';
  const cal = col && col.querySelector('[data-mini-mois]');
  const langue = (col && col.dataset.langue) || document.documentElement.lang || 'fr';
  const fmtMois = new Intl.DateTimeFormat(langue, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const fmtJour = new Intl.DateTimeFormat(langue, { day: 'numeric', month: 'long', timeZone: 'UTC' });
  const fmtSem = new Intl.DateTimeFormat(langue, { weekday: 'narrow', timeZone: 'UTC' });
  const SEM = [...Array(7)].map((_, i) => fmtSem.format(new Date(Date.UTC(2024, 0, 1 + i))));   // le 1er janvier 2024 est un lundi
  const visibles = () => [...zone.querySelectorAll('.evt[data-jour]')].filter((e) => !e.hidden && !e.closest('[hidden]'));
  // Le mois n'a de sens que sur la liste (le calendrier et la carte montrent déjà le mois et les lieux).
  const surLaListe = () => !!zone.querySelector('.evt[data-jour]') && !zone.querySelector('.vue-cal, .vue-carte, .resultats-recherche');

  function dessiner() {
    if (!col || !cal) return;
    const montrer = surLaListe();
    if (col.hidden === montrer) col.hidden = !montrer;
    if (!montrer) return;
    const jours = new Map();
    for (const e of visibles()) if (!e.dataset.appel && !jours.has(e.dataset.jour)) jours.set(e.dataset.jour, e);
    const cles = [...jours.keys()].sort();
    const premier = (cles[0] || ajd).slice(0, 7), dernier = (cles[cles.length - 1] || ajd).slice(0, 7);
    const debut = ajd.slice(0, 7) < premier ? ajd.slice(0, 7) : premier;
    if (!mois || mois < debut) mois = debut;
    if (mois > dernier && mois > debut) mois = dernier < debut ? debut : dernier;
    const [a, m] = mois.split('-').map(Number);
    const d1 = new Date(Date.UTC(a, m - 1, 1)), dec = (d1.getUTCDay() + 6) % 7, nbj = new Date(Date.UTC(a, m, 0)).getUTCDate();
    let h = `<div class="mini-mois-tete"><span>${esc(fmtMois.format(d1))}</span><span><button type="button" data-pas="-1" aria-label="${esc(col.dataset.prec)}"${mois <= debut ? ' disabled' : ''}>‹</button>`
      + `<button type="button" data-pas="1" aria-label="${esc(col.dataset.suiv)}"${mois >= dernier ? ' disabled' : ''}>›</button></span></div>`;
    h += '<table><thead><tr>' + SEM.map((x) => `<th scope="col" aria-hidden="true">${esc(x)}</th>`).join('') + '</tr></thead><tbody><tr>';
    for (let i = 0; i < dec; i++) h += '<td></td>';
    for (let j = 1; j <= nbj; j++) {
      const k = `${mois}-${pad(j)}`, e = jours.get(k), auj = k === ajd ? ' class="auj"' : '';
      h += e ? `<td><button type="button"${auj} data-aller="${esc(e.id)}" data-jour="${k}" aria-label="${esc((col.dataset.aller || '').split('{jour}').join(fmtJour.format(new Date(Date.UTC(a, m - 1, j)))))}">${j}</button></td>`
        : `<td><span${auj} aria-hidden="true">${j}</span></td>`;
      if ((dec + j) % 7 === 0 && j < nbj) h += '</tr><tr>';
    }
    h += '</tr></tbody></table>';
    if (h === dernier_html) return;   // rien n'a changé : on ne touche pas au DOM (sinon l'observateur de la colonne bouclerait)
    dernier_html = h;
    cal.innerHTML = h;
    joursCal = null;
    if (courante) allumer(courante, true);
  }

  function aller(id) {
    const e = document.getElementById(id); if (!e) return;
    const go = () => {
      e.scrollIntoView({ behavior: reduit.matches ? 'auto' : 'smooth', block: 'start' });
      e.classList.remove('repere'); void e.offsetWidth; e.classList.add('repere');
      const b = e.querySelector('[data-deplier]'); if (b) { b.focus({ preventScroll: true }); return; }
      // 21/12/2026 : une fiche encore « en attente » (page légère, public/suite-agenda.js) n'a pas de bouton ; elle est
      // remplacée par sa fiche complète quand elle approche de l'écran. Le focus et le repère passent à la fiche complète.
      if (e.hasAttribute('data-attente')) document.addEventListener('agenda:fiches-completes', () => {
        const f = document.getElementById(id); const b2 = f && f.querySelector('[data-deplier]');
        if (f) f.classList.add('repere');
        if (b2) b2.focus({ preventScroll: true });
      }, { once: true });
    };
    // Dans le tiroir (téléphone, tablette) : on le ferme d'abord, puis on mène à la fiche.
    if (window.AuxMenu && window.AuxMenu.ouvert()) { window.AuxMenu.fermer(); setTimeout(go, reduit.matches ? 0 : 280); } else go();
  }
  if (col) col.addEventListener('click', (ev) => {
    const p = ev.target.closest('[data-pas]');
    if (p && !p.disabled) {
      const [a, m] = mois.split('-').map(Number), d = new Date(Date.UTC(a, m - 1 + Number(p.dataset.pas), 1));
      mois = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
      dessiner();
      const meme = col.querySelector(`[data-pas="${p.dataset.pas}"]`); if (meme && !meme.disabled) meme.focus();
      return;
    }
    const g = ev.target.closest('[data-aller]');
    if (g) aller(g.dataset.aller);
  });

  // ---------- 2. Rubriques repliables ----------
  const CLE = 'aa-plis';
  let plis = {};
  try { plis = JSON.parse(localStorage.getItem(CLE) || '{}') || {}; } catch (e) { plis = {}; }
  // Le choix retenu l'emporte ; sans choix, l'état posé par le serveur (types ouverts, format et options ouverts seulement
  // s'ils portent un choix hors défaut). Repliée, une rubrique montre de toute façon son choix en cours.
  for (const d of panneau.querySelectorAll('details.pli[id]')) if (typeof plis[d.id] === 'boolean') d.open = plis[d.id];
  panneau.addEventListener('toggle', (ev) => {
    const d = ev.target;
    if (!d.matches || !d.matches('details.pli[id]')) return;
    plis[d.id] = d.open;
    try { localStorage.setItem(CLE, JSON.stringify(plis)); } catch (e) { /* stockage indisponible : sans effet */ }
  }, true);
  // Repliée, la rubrique dit son choix en cours (format autre que les deux, sans les payants, lointains).
  function resumes() {
    const f = panneau.querySelector('#pli-format');
    if (f) {
      const r = f.querySelector('input[name=format]:checked'), v = f.querySelector('[data-pli-valeur]');
      const txt = r && r.value !== 'les_deux' ? (r.closest('label').textContent || '').trim() : '';
      if (v && v.textContent !== txt) v.textContent = txt;
    }
    const o = panneau.querySelector('#pli-options');
    if (o) {
      const v = o.querySelector('[data-pli-valeur]');
      const n = (o.querySelector('input[name=gratuit]:checked') ? 1 : 0) + (o.querySelector('.bascule-loin:not([hidden]) input:checked') ? 1 : 0);
      const txt = n ? String(n) : '';
      if (v && v.textContent !== txt) v.textContent = txt;
    }
    const t = panneau.querySelector('#pli-types');
    if (t) {
      const a = t.querySelector('.types-agenda a[aria-current="true"]:not([data-type-cle=""]) .lib');
      const v = t.querySelector('[data-pli-valeur]'), txt = a ? a.textContent.trim() : '';
      if (v && v.textContent !== txt) v.textContent = txt;
    }
    // France ou étranger (14/12/2026) : repliée, la rubrique dit le côté choisi, comme les types.
    const py = panneau.querySelector('#pli-pays');
    if (py) {
      const a = py.querySelector('.pays-agenda a[aria-current="true"]:not([data-pays-cle=""]) .lib');
      const v = py.querySelector('[data-pli-valeur]'), txt = a ? a.textContent.trim() : '';
      if (v && v.textContent !== txt) v.textContent = txt;
    }
    // Lieux (11/12/2026) : repliée, la rubrique dit la ville choisie, comme les types.
    const l = panneau.querySelector('#pli-lieux');
    if (l) {
      const a = l.querySelector('.lieux-agenda a[aria-current="true"]:not([data-filtre-ville=""]) .lib');
      const v = l.querySelector('[data-pli-valeur]'), txt = a ? a.textContent.trim() : '';
      if (v && v.textContent !== txt) v.textContent = txt;
    }
  }
  document.addEventListener('change', resumes);

  // ---------- 3. Survol et focus d'une fiche ----------
  // Tables refaites à la demande : sujets par clé, types par clé, jours du mois, choix de format.
  let tables = null, joursCal = null;
  function lire() {
    tables = { sujets: new Map(), types: new Map(), pays: new Map(), villes: new Map(), formats: new Map() };
    for (const a of panneau.querySelectorAll('.pays-agenda a[data-pays-cle]')) if (a.getAttribute('data-pays-cle')) tables.pays.set(a.getAttribute('data-pays-cle'), a);
    for (const a of panneau.querySelectorAll('.lieux-agenda a[data-filtre-ville]')) if (a.dataset.filtreVille) tables.villes.set(a.dataset.filtreVille, a);
    for (const a of panneau.querySelectorAll('.sujets-agenda a[data-cle]')) if (a.dataset.cle) tables.sujets.set(a.dataset.cle, a);
    for (const a of panneau.querySelectorAll('.types-agenda a[data-type-cle]')) if (a.getAttribute('data-type-cle')) tables.types.set(a.getAttribute('data-type-cle'), a);
    for (const l of panneau.querySelectorAll('[data-format-choix]')) tables.formats.set(l.dataset.formatChoix, l);
    tables.loin = panneau.querySelector('label.bascule-loin:not([hidden])');
    tables.enregistres = panneau.querySelector('.lien-enregistres');
  }
  function lireJours() {
    joursCal = new Map();
    if (cal) for (const b of cal.querySelectorAll('button[data-jour]')) joursCal.set(b.dataset.jour, b);
  }
  // Un élément d'une rubrique repliée : c'est le titre de la rubrique qui s'allume.
  const visible = (x) => { const d = x.closest('details.pli:not([open])'); return d ? d.querySelector('summary') : x; };

  // Le fond de la fiche : un seul élément, posé sous la fiche par transform (hauteur de 100 px mise à l'échelle), dans
  // <main> et non dans la liste, que la synchro remplace. Sa place suit la fiche si elle se déplie (ResizeObserver).
  const main = zone.closest('main') || zone.parentNode;
  const fond = document.createElement('div');
  fond.className = 'survol-fond'; fond.setAttribute('aria-hidden', 'true');
  main.prepend(fond);
  function placer() {
    if (!courante || !courante.isConnected) { fond.classList.remove('allume'); return; }
    const r = courante.getBoundingClientRect(), m = main.getBoundingClientRect();
    if (!r.height) { fond.classList.remove('allume'); return; }
    fond.style.transform = `translateY(${r.top - m.top}px) scaleY(${r.height / 100})`;
    fond.classList.add('allume');
  }
  const taille = typeof ResizeObserver === 'function' ? new ResizeObserver(() => placer()) : null;

  let courante = null, allumes = [];
  function eteindre() { for (const x of allumes) x.classList.remove('lie'); allumes = []; }
  function allumer(evt, force) {
    if (evt === courante && !force) return;
    eteindre();
    if (courante && courante !== evt) { courante.classList.remove('survolee'); if (taille) taille.unobserve(courante); }
    courante = evt;
    if (!evt) { fond.classList.remove('allume'); return; }
    placer();
    if (taille) taille.observe(evt);
    if (!tables) lire();
    if (!joursCal) lireJours();
    const lies = new Set();
    for (const c of (evt.dataset.interets || '').split('|')) { const a = c && tables.sujets.get(c); if (a) lies.add(a); }
    const ty = evt.dataset.type && tables.types.get(evt.dataset.type); if (ty) lies.add(visible(ty));
    const pa = evt.dataset.pays && tables.pays.get(evt.dataset.pays); if (pa) lies.add(visible(pa));
    // La ville de la fiche (groupe Lieux) ; rangée derrière « + N autres », c'est ce bouton qui s'allume.
    // Seulement pour une fiche de la liste principale, la seule que le filtre par ville garde.
    const vi = evt.dataset.ville && !evt.closest('.section-voisins, .section-coeur, .section-loin, [data-section-echeances]') && tables.villes.get(evt.dataset.ville);
    if (vi) { const cachee = vi.closest('li[hidden]'); const plusB = cachee && panneau.querySelector('[data-lieux-plus]'); const x = cachee ? plusB : vi; if (x) lies.add(visible(x)); }
    const j = evt.dataset.jour && joursCal.get(evt.dataset.jour); if (j && !col.hidden) lies.add(j);
    const fm = evt.dataset.format;
    if (fm === 'visio' || fm === 'les_deux') { const l = tables.formats.get('visio'); if (l) lies.add(visible(l)); }
    if (fm === 'sur_place' || fm === 'les_deux') { const l = tables.formats.get('sur_place'); if (l) lies.add(visible(l)); }
    if (evt.dataset.loin && tables.loin) lies.add(visible(tables.loin));
    if (tables.enregistres && evt.querySelector('.avis .interesse[aria-pressed="true"]')) lies.add(tables.enregistres);
    for (const x of lies) { x.classList.add('lie'); allumes.push(x); }
  }
  function quitter(evt) { if (courante === evt) { evt.classList.remove('survolee'); if (taille) taille.unobserve(evt); allumer(null, true); } }

  const souris = matchMedia('(hover: hover) and (pointer: fine)');
  zone.addEventListener('pointerover', (ev) => {
    if (ev.pointerType !== 'mouse' || !souris.matches) return;
    const evt = ev.target.closest && ev.target.closest('.evt');
    if (evt && evt !== courante && zone.contains(evt)) { allumer(evt); if (window.__survolMesure) window.__survolMesure(); }   // __survolMesure : relevé des tests
  });
  zone.addEventListener('pointerout', (ev) => {
    if (ev.pointerType !== 'mouse' || !courante) return;
    const vers = ev.relatedTarget;
    if (!vers || !courante.contains(vers)) {
      const autre = vers && vers.closest && vers.closest('.evt');
      if (autre && zone.contains(autre)) { allumer(autre); if (window.__survolMesure) window.__survolMesure(); }
      // Le focus clavier dans la fiche garde la surbrillance ; un clic de souris (focus non visible) ne la retient pas.
      else if (!(courante.contains(document.activeElement) && document.activeElement.matches(':focus-visible'))) quitter(courante);
    }
  });
  // Clavier : le focus dans une fiche donne la même surbrillance, et la teinte de la fiche.
  zone.addEventListener('focusin', (ev) => {
    const evt = ev.target.closest && ev.target.closest('.evt');
    if (!evt) return;
    if (ev.target.matches(':focus-visible')) evt.classList.add('survolee');
    allumer(evt);
  });
  zone.addEventListener('focusout', (ev) => {
    const evt = ev.target.closest && ev.target.closest('.evt');
    if (evt && !(ev.relatedTarget && evt.contains(ev.relatedTarget))) quitter(evt);
  });

  // La liste ou la colonne change (filtre instantané, synchro, autre vue) : on redessine à l'image suivante.
  let prevu = 0;
  const plus = () => { if (!prevu) prevu = requestAnimationFrame(() => {
    prevu = 0; dessiner(); resumes();
    if (courante && !zone.contains(courante)) allumer(null, true); else if (courante) placer();
  }); };
  new MutationObserver(plus).observe(zone, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });
  new MutationObserver(() => { tables = null; if (courante) { const c = courante; allumer(c, true); } plus(); })
    .observe(panneau, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-current', 'aria-checked', 'hidden'] });
  dessiner(); resumes();
})();

// 02/12/2026 : colonne sans barre de défilement. Plus haute que l'écran, elle colle par le bas : décalage = écran - colonne.
(() => {
  const p = document.querySelector('.appli > .panneau'); if (!p || !window.ResizeObserver) return;
  const caler = () => { const d = Math.min(0, window.innerHeight - p.offsetHeight); p.style.setProperty('--panneau-haut', d + 'px'); };
  new ResizeObserver(caler).observe(p); addEventListener('resize', caler, { passive: true }); caler();
})();
