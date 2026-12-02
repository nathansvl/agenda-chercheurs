// Lot des micro-interactions de l'agenda (02/12/2026, choix de Nathan ; fiche du projet, entrées du 02/12 après-midi).
// Principe : discret au repos, net au survol et au focus, toujours présent au toucher. Mouvement M5 : transform, opacity et
// hauteur des volets seulement, courbe cubic-bezier(.3,0,.2,1), rien quand l'appareil demande moins de mouvement.
//  1. Fiche : « Détails » / « Replier » (D2), toute la fiche et son titre se touchent aussi (D4), dépliage animé en hauteur.
//  2. Copier le lien (« Copié » qui s'efface).
//  3. « Annuler » 6 s : bandeau commun (window.AuxAnnuler), et message du retrait d'un sujet.
//  4. Raccourci « / » pour la recherche, sauf quand on écrit déjà dans un champ.
//  5. Barre du haut collante, compacte une fois collée, cachée en descendant au téléphone, jamais collante sous 500 px.
//  6. Disposition de la liste (confortable, compacte, planning par jour, grille), retenue dans le compte.
//  7. Colonne : survol d'un sujet qui surligne ses fiches, nombres qui changent en douceur, sujets vides gardés ouverts.
//  8. Retour à la même place (défilement, fiches dépliées) en revenant d'une annonce.
(() => {
  if (window.__aaInteractions) return;
  window.__aaInteractions = true;
  const S = (document.currentScript || document.querySelector('script[src="/interactions.js"]') || {}).dataset || {};
  const COURBE = 'cubic-bezier(.3,0,.2,1)';
  const reduit = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const annonce = document.getElementById('annonce-avis');
  const dire = (texte) => { if (!annonce || !texte) return; annonce.textContent = ''; setTimeout(() => { annonce.textContent = texte; }, 60); };
  const remplir = (g, vars) => Object.entries(vars).reduce((s, [k, v]) => s.split('{' + k + '}').join(v), g || '');
  const zone = () => document.getElementById('resultats');

  // ---------- 1. Déplier une fiche ----------
  const volets = (li) => {
    const b = li.querySelector('[data-deplier]');
    return ((b && b.getAttribute('aria-controls')) || '').split(' ').map((id) => id && document.getElementById(id)).filter(Boolean);
  };
  function animerHauteur(v, ouvrir) {
    const cs = getComputedStyle(v);
    const plein = { height: v.offsetHeight + 'px', paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom, marginTop: cs.marginTop, marginBottom: cs.marginBottom, opacity: 1 };
    const vide = { height: '0px', paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', marginBottom: '0px', opacity: 0 };
    v.style.overflow = 'hidden';
    const a = v.animate(ouvrir ? [vide, plein] : [plein, vide], { duration: ouvrir ? 280 : 220, easing: COURBE });
    const fin = () => { v.style.overflow = ''; };
    return a.finished.then(fin, fin);
  }
  function basculer(li, ouvrir, sansAnim) {
    const b = li.querySelector('[data-deplier]');
    if (!b) return;
    if (ouvrir === undefined) ouvrir = b.getAttribute('aria-expanded') !== 'true';
    b.setAttribute('aria-expanded', String(ouvrir));
    li.querySelectorAll('button.puce').forEach((p) => p.setAttribute('aria-expanded', String(ouvrir)));
    li.classList.toggle('deplie', ouvrir);
    const anim = !sansAnim && !reduit();
    for (const v of volets(li)) {
      v.getAnimations().forEach((a) => a.cancel());
      const plein = v.textContent.trim() !== '';   // une rubrique vide ne s'ouvre pas (pas de bande grise vide)
      if (ouvrir) {
        if (!plein || v.classList.contains('ouvert')) continue;
        v.classList.add('ouvert');
        if (anim) animerHauteur(v, true);
      } else if (v.classList.contains('ouvert')) {
        if (anim) animerHauteur(v, false).then(() => { if (!li.classList.contains('deplie')) v.classList.remove('ouvert'); });
        else v.classList.remove('ouvert');
      }
    }
  }
  window.AuxDeplier = basculer;
  // Ce qui est déjà un geste à soi ne déplie pas la fiche : liens, boutons, champs, menus, et le contenu déplié lui-même.
  const interactif = (el, li) => {
    for (let n = el; n && n !== li; n = n.parentElement) {
      if (/^(A|BUTTON|SUMMARY|INPUT|SELECT|TEXTAREA|LABEL|DETAILS|FORM)$/.test(n.tagName) || n.classList.contains('volet') || n.classList.contains('outils-evt')) return true;
    }
    return false;
  };
  document.addEventListener('click', (ev) => {
    const t = ev.target;
    if (!t || !t.closest || ev.button !== 0) return;
    const li = t.closest('#resultats .evt');
    if (!li || li.classList.contains('replie') || li.closest('.squelettes')) return;
    if (t.closest('[data-deplier]')) { basculer(li); return; }
    if (t.closest('[data-deplier-titre]') && !String(getSelection()).trim()) { basculer(li); return; }
    if (interactif(t, li) || String(getSelection()).trim()) return;   // on sélectionnait du texte
    basculer(li);
  });

  // ---------- 2. Copier le lien ----------
  document.addEventListener('click', async (ev) => {
    const b = ev.target.closest && ev.target.closest('[data-copier-lien]');
    if (!b) return;
    try { await navigator.clipboard.writeText(b.dataset.copierLien); } catch (e) {
      // Sans presse-papiers (page non sécurisée) : sélection d'un champ temporaire.
      const i = document.createElement('textarea'); i.value = b.dataset.copierLien; i.setAttribute('readonly', ''); i.style.position = 'fixed'; i.style.opacity = '0';
      document.body.appendChild(i); i.select(); try { document.execCommand('copy'); } catch (e2) {} i.remove();
    }
    dire(b.dataset.copie);
    let m = b.querySelector('.outil-etat');
    if (!m) { m = document.createElement('span'); m.className = 'outil-etat'; m.setAttribute('aria-hidden', 'true'); b.appendChild(m); }
    m.textContent = b.dataset.copie || '';
    b.classList.add('copie');
    clearTimeout(b._copie);
    b._copie = setTimeout(() => b.classList.remove('copie'), 1600);
  });

  // ---------- 3. « Annuler » pendant 6 s ----------
  // Un seul bandeau à la fois, fixé en bas de l'écran (jamais sous la barre du haut), « Annuler » au clavier comme au doigt ;
  // la minuterie s'arrête tant que la souris, le doigt ou le focus est dessus (WCAG 2.2.1), puis laisse au moins 3 s.
  let bandeau = null;
  function fermerBandeau(b) {
    if (!b || !b.isConnected) return;
    const partir = () => b.remove();
    if (reduit()) partir(); else b.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(8px)' }], { duration: 180, easing: COURBE }).onfinish = partir;
    if (bandeau === b) bandeau = null;
  }
  function minuter(b, delai, finir) {
    let reste = delai, depuis = 0, m = null, fini = false;
    const lancer = () => { if (fini || m) return; depuis = Date.now(); m = setTimeout(() => { fini = true; finir(); }, reste); };
    const pause = () => { if (!m) return; clearTimeout(m); m = null; reste = Math.max(3000, reste - (Date.now() - depuis)); };
    b.addEventListener('mouseenter', pause); b.addEventListener('mouseleave', lancer);
    b.addEventListener('focusin', pause); b.addEventListener('focusout', (e) => { if (!b.contains(e.relatedTarget)) lancer(); });
    b.addEventListener('touchstart', pause, { passive: true });
    lancer();
    return { arreter: () => { fini = true; clearTimeout(m); } };
  }
  window.AuxAnnuler = (texte, defaire, retourFocus) => {
    if (bandeau) fermerBandeau(bandeau);
    const b = document.createElement('div');
    b.className = 'bandeau-annuler-flottant'; b.setAttribute('role', 'status');
    const p = document.createElement('span'); p.textContent = texte;
    const a = document.createElement('button'); a.type = 'button'; a.className = 'bouton discret'; a.textContent = S.annuler || 'Annuler';
    b.append(p, a); document.body.appendChild(b); bandeau = b;
    if (!reduit()) b.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: COURBE });
    const mn = minuter(b, 6000, () => fermerBandeau(b));
    a.addEventListener('click', async () => {
      mn.arreter(); a.disabled = true;
      try { await defaire(); } catch (e) { a.disabled = false; return; }
      fermerBandeau(b);
      if (retourFocus && retourFocus.isConnected) retourFocus.focus();
    });
  };
  // Message du retrait d'un sujet (posé par la page après la confirmation) : « Annuler » 6 s, puis il s'efface.
  function bandeauxServeur() {
    for (const m of document.querySelectorAll('[data-annuler-delai]:not([data-minute])')) {
      m.setAttribute('data-minute', '');
      minuter(m, Number(m.dataset.annulerDelai) || 6000, () => fermerBandeau(m));
      const f = m.querySelector('form[data-remettre]');
      if (f) f.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const bt = f.querySelector('button'); bt.disabled = true;
        try {
          const r = await fetch(f.action, { method: 'POST', body: new FormData(f), headers: { accept: 'application/json' }, credentials: 'same-origin' });
          if (!r.ok) throw new Error('http');
          const u = new URL(location.href);
          ['ajuste', 'nom', 'genre', 'sujet'].forEach((k) => u.searchParams.delete(k));
          u.searchParams.set('ajuste', 'remis'); u.searchParams.set('nom', f.querySelector('[name=libelle]').value);
          location.assign(u.pathname + u.search);
        } catch (e) { bt.disabled = false; HTMLFormElement.prototype.submit.call(f); }
      });
    }
  }
  bandeauxServeur();

  // ---------- 4. Raccourci « / » ----------
  addEventListener('keydown', (ev) => {
    if (ev.key !== '/' || ev.ctrlKey || ev.metaKey || ev.altKey || ev.isComposing) return;
    const t = ev.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (document.querySelector('dialog[open]')) return;
    const i = document.querySelector('.recherche-agenda input');
    if (!i || !i.getClientRects().length) return;
    ev.preventDefault();
    const b = barre(); if (b) b.classList.remove('cachee');
    i.focus(); i.select();
  });

  // ---------- 5. Barre du haut ----------
  const barre = () => document.querySelector('[data-barre-liste]');
  const enTete = document.querySelector('.bandeau-appli');
  const petiteHauteur = matchMedia('(max-height: 500px)');
  const telephone = matchMedia('(max-width: 700px)');
  let collee = false, dernierY = scrollY, cumul = 0;
  const hautEnTete = () => (enTete && enTete.getClientRects().length && getComputedStyle(enTete).position === 'sticky' ? enTete.getBoundingClientRect().height : 0);
  function poserHauteurs() {
    const b = barre(); if (!b) return;
    const h0 = hautEnTete();
    document.documentElement.style.setProperty('--haut-entete', h0 + 'px');
    // Ce qu'un élément focalisé ou visé doit laisser libre en haut de l'écran : l'en-tête, plus la barre si elle peut coller.
    const reserve = petiteHauteur.matches ? h0 : h0 + (b.classList.contains('cachee') ? 0 : 48);
    document.documentElement.style.setProperty('--haut-collant', reserve + 'px');
  }
  function suivreDefilement() {
    const b = barre(); if (!b) return;
    const r = document.querySelector('.repere-barre');
    const h0 = hautEnTete();
    const peut = !petiteHauteur.matches;
    // Collée : la barre touche le haut (sous l'en-tête) et son repère est passé au-dessus (sinon elle est au repos).
    const c = peut && !!r && r.getBoundingClientRect().top < h0 - 1 && b.getBoundingClientRect().top <= h0 + 0.5;
    if (c !== collee) { collee = c; b.classList.toggle('collee', c); if (!c) b.classList.remove('cachee'); }
    // Au téléphone : cachée en descendant, revenue en remontant (après 24 px dans le même sens, pour ne pas clignoter).
    const y = scrollY, dy = y - dernierY; dernierY = y;
    if (collee && telephone.matches && !b.contains(document.activeElement)) {
      cumul = Math.sign(dy) === Math.sign(cumul) ? cumul + dy : dy;
      if (cumul > 24) b.classList.add('cachee');
      else if (cumul < -24) b.classList.remove('cachee');
    } else b.classList.remove('cachee');
    poserHauteurs();
  }
  let image = 0;
  addEventListener('scroll', () => { if (!image) image = requestAnimationFrame(() => { image = 0; suivreDefilement(); }); }, { passive: true });
  addEventListener('resize', suivreDefilement);
  petiteHauteur.addEventListener('change', suivreDefilement);
  // Un champ de la barre qui prend le focus la fait revenir.
  document.addEventListener('focusin', (ev) => { const b = barre(); if (b && b.contains(ev.target)) { b.classList.remove('cachee'); poserHauteurs(); } });
  suivreDefilement();

  // ---------- 6. Disposition de la liste ----------
  const fmtJour = (() => { try { return new Intl.DateTimeFormat(S.langue || document.documentElement.lang || 'fr', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }); } catch (e) { return new Intl.DateTimeFormat('fr', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }); } })();
  const heureDe = (li) => { const h = li.querySelector('.quand .heure'); return h ? h.textContent.trim().slice(0, 5) : ''; };
  // Planning par jour : chaque liste est remise dans l'ordre du temps (le rang d'origine est gardé pour revenir en arrière),
  // un titre par jour, l'heure à gauche.
  function planning() {
    const z = zone(); if (!z) return;
    const oui = z.dataset.disposition === 'planning';
    if (S.journee) z.style.setProperty('--journee', JSON.stringify(S.journee));
    for (const ol of z.querySelectorAll('ol.frise')) {
      ol.querySelectorAll(':scope > li.titre-jour').forEach((x) => x.remove());
      const fiches = [...ol.querySelectorAll(':scope > li.evt')];
      fiches.forEach((li, i) => { if (!li.dataset.rang0) li.dataset.rang0 = String(i); });
      const tri = oui
        ? [...fiches].sort((a, b) => (a.dataset.jour || '').localeCompare(b.dataset.jour || '') || heureDe(a).localeCompare(heureDe(b)) || a.dataset.rang0 - b.dataset.rang0)
        : [...fiches].sort((a, b) => a.dataset.rang0 - b.dataset.rang0);
      if (tri.some((li, i) => fiches[i] !== li)) tri.forEach((li) => ol.appendChild(li));
      if (!oui) continue;
      let jour = '';
      for (const li of tri) {
        if (li.hidden) continue;
        if (li.dataset.jour !== jour) {
          jour = li.dataset.jour || '';
          const t = document.createElement('li'); t.className = 'titre-jour'; t.setAttribute('aria-hidden', 'true');
          try { t.textContent = fmtJour.format(new Date(jour + 'T12:00:00Z')); } catch (e) { t.textContent = jour; }
          li.before(t);
        }
      }
    }
  }
  document.addEventListener('submit', async (ev) => {
    const f = ev.target.closest && ev.target.closest('form[data-dispositions]');
    if (!f) return;
    ev.preventDefault();
    const b = ev.submitter; if (!b) return;
    const z = zone(); if (z) z.dataset.disposition = b.value;
    f.querySelectorAll('button[name=disposition]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    planning();
    const fd = new FormData(f); fd.set('disposition', b.value);
    try { await fetch(f.action, { method: 'POST', body: fd, headers: { accept: 'application/json' }, credentials: 'same-origin' }); } catch (e) { /* le choix reste affiché ; il sera repris au prochain envoi */ }
  });

  // ---------- 7. Colonne ----------
  // Survol (ou focus) d'un sujet : ses fiches s'allument dans la liste, sans rien déplacer.
  let surligne = '';
  const allumer = (cle) => {
    if (cle === surligne) return;
    const z = zone(); if (!z) return;
    z.querySelectorAll('.evt.surligne-sujet').forEach((e) => e.classList.remove('surligne-sujet'));
    surligne = cle;
    if (!cle) return;
    for (const e of z.querySelectorAll('.evt[data-interets]')) if (e.dataset.interets.split('|').includes(cle)) e.classList.add('surligne-sujet');
  };
  const cleSous = (t) => { const a = t && t.closest && t.closest('.sujets-agenda a[data-cle]'); return a ? a.dataset.cle : ''; };
  document.addEventListener('mouseover', (ev) => { if (!matchMedia('(hover: hover)').matches) return; const c = cleSous(ev.target); if (c || surligne) allumer(c); });
  document.addEventListener('focusin', (ev) => allumer(cleSous(ev.target)));

  // Nombres qui changent en douceur (sujets, domaine, personnes, nombre d'événements).
  const memo = new Map();
  let ecrit = false;
  function compter(el, de, a, gabarit) {
    if (reduit() || de === a) { el.textContent = gabarit(a); return; }
    const t0 = performance.now(), D = 420;
    const pas = (t) => {
      const u = Math.min(1, (t - t0) / D), k = 1 - Math.pow(1 - u, 3);
      ecrit = true; el.textContent = gabarit(Math.round(de + (a - de) * k)); ecrit = false;
      if (u < 1) requestAnimationFrame(pas);
    };
    requestAnimationFrame(pas);
  }
  function nombres() {
    for (const n of document.querySelectorAll('.sujets-agenda a[data-cle] .nb-sujet[data-n]')) {
      const a = n.closest('a'), cle = a.dataset.cle + (a.closest('.sujets-rangee') ? '@r' : '');
      const v = Number(n.dataset.n), avant = memo.get(cle);
      memo.set(cle, v);
      if (avant == null || avant === v || n._compte === v) continue;
      n._compte = v;
      const texte = n.textContent, gab = (x) => texte.replace(String(v), String(x));
      compter(n, avant, v, gab);
    }
    const nb = document.getElementById('nb-resultats');
    if (nb && nb.dataset.n != null) {
      const v = Number(nb.dataset.n), avant = memo.get('#nb');
      memo.set('#nb', v);
      if (avant != null && avant !== v && v > 1 && avant > 1) { const texte = nb.textContent; if (texte.includes(String(v))) compter(nb, avant, v, (x) => texte.replace(String(v), String(x))); }
    }
  }
  // Ligne repliée des sujets vides : son état ouvert survit aux synchronisations de la colonne.
  let zeroOuvert = false;
  document.addEventListener('toggle', (ev) => { if (ev.target.matches && ev.target.matches('[data-sujets-zero]')) zeroOuvert = ev.target.open; }, true);
  const panneau = document.getElementById('panneau') || document.body;
  let attente = 0;
  new MutationObserver(() => {
    if (ecrit || attente) return;
    attente = requestAnimationFrame(() => {
      attente = 0;
      const d = document.querySelector('[data-sujets-zero]'); if (d && zeroOuvert && !d.open) d.open = true;
      nombres();
    });
  }).observe(panneau, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['data-n'] });
  const nbEl = document.getElementById('nb-resultats');
  if (nbEl) new MutationObserver(() => { if (!ecrit) nombres(); }).observe(nbEl, { attributes: true, attributeFilter: ['data-n'] });
  nombres();

  // Après chaque synchronisation de la liste : planning, bandeaux, fiches rouvertes.
  const z0 = zone();
  if (z0) new MutationObserver((ms) => {
    if (ms.some((m) => m.type === 'childList' && m.target === z0)) { planning(); bandeauxServeur(); suivreDefilement(); }
    else if (z0.dataset.disposition === 'planning' && ms.some((m) => m.type === 'attributes' && m.attributeName === 'hidden')) planning();
  }).observe(z0, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
  planning();

  // ---------- 8. Retour à la même place ----------
  // En quittant la page (annonce ouverte dans le même onglet, carte, itinéraire), on garde la fiche du haut de l'écran, son
  // décalage et les fiches dépliées ; au retour par « Précédent » (page non gardée en mémoire par le navigateur), tout revient.
  const CLE = 'aa-place';
  addEventListener('pagehide', () => {
    const z = zone(); if (!z) return;
    const h = (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--haut-collant')) || 0);
    const haut = [...z.querySelectorAll('.evt[id]')].find((e) => !e.hidden && e.getBoundingClientRect().bottom > h + 8);
    const place = { url: location.pathname + location.search, y: scrollY, ancre: haut ? haut.id : '', dy: haut ? haut.getBoundingClientRect().top : 0,
      ouverts: [...z.querySelectorAll('.evt.deplie[id]')].map((e) => e.id).slice(0, 40), disposition: z.dataset.disposition || '' };
    try { sessionStorage.setItem(CLE, JSON.stringify(place)); } catch (e) {}
  });
  function revenir() {
    let place = null;
    try { place = JSON.parse(sessionStorage.getItem(CLE) || 'null'); } catch (e) {}
    if (!place || place.url !== location.pathname + location.search) return;
    const nav = (performance.getEntriesByType && performance.getEntriesByType('navigation')[0]) || {};
    if (nav.type !== 'back_forward') return;
    for (const id of place.ouverts || []) { const e = document.getElementById(id); if (e) basculer(e, true, true); }
    const a = place.ancre && document.getElementById(place.ancre);
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    requestAnimationFrame(() => {
      if (a) scrollTo({ top: scrollY + a.getBoundingClientRect().top - place.dy, behavior: 'instant' });
      else scrollTo({ top: place.y, behavior: 'instant' });
      suivreDefilement();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', revenir); else revenir();
  addEventListener('pageshow', (ev) => { if (ev.persisted) suivreDefilement(); });
})();
