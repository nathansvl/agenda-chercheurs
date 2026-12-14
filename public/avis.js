// Agenda sans rechargement quand JavaScript est là (F04 F05 F08 F10 F19 F20) ; sans lui, chaque formulaire et chaque lien marchent seuls.
// Mouvement M5 : transform et opacity seulement, courbe cubic-bezier(.3,0,.2,1), rien si l'appareil demande moins de mouvement.
(() => {
  const annonce = document.getElementById('annonce-avis');
  const T = annonce ? annonce.dataset : {};
  const COURBE = 'cubic-bezier(.3,0,.2,1)';
  const reduit = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const remplir = (g, vars) => Object.entries(vars).reduce((s, [k, v]) => s.split('{' + k + '}').join(v), g || '');
  // Une annonce identique à la précédente doit être relue : on vide, puis on écrit.
  const dire = (texte) => { if (!annonce) return; annonce.textContent = ''; setTimeout(() => { annonce.textContent = texte; }, 60); };
  const titreDe = (li) => { const a = li && li.querySelector('.titre-evt .titre-texte'); return a ? a.textContent.trim() : ''; };
  const M = window.AuxMouvement;
  // MO13 : un focus posé par le script montre aussi son anneau.
  const focaliser = (el) => { if (!el) return; try { el.focus({ preventScroll: true, focusVisible: true }); } catch (e) { el.focus({ preventScroll: true }); } };
  // P4-20 (passe 4, 02/12/2026) : un type à 0 pour le sujet choisi reste à sa place, grisé et désactivé (aria-disabled) ;
  // un clic ou Entrée dessus ne fait rien. Enregistré avant les autres écouteurs de clic (phase de capture).
  document.addEventListener('click', (ev) => {
    const a = ev.target.closest && ev.target.closest('a[aria-disabled="true"]');
    if (!a) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
  }, true);

  // Les éléments sous un changement glissent jusqu'à leur nouvelle place (technique FLIP) : la page ne saute pas.
  // Glissement à sa place 420 ms (MO14), 600 ms au-delà d'un tiers d'écran ; « Pas pour moi » replie en continu en 280 ms.
  function glisser(muter, duree) {
    const h = innerHeight;
    const cibles = document.querySelectorAll('main .evt, main .mois > :not(ol), #resultats > :not(section), footer.pied');
    const avant = new Map();
    for (const el of cibles) { const r = el.getBoundingClientRect(); if (r.bottom > -200 && r.top < h + 900) avant.set(el, r.top); }
    muter();
    if (reduit()) return;
    for (const [el, y] of avant) {
      if (!el.isConnected) continue;
      const dy = y - el.getBoundingClientRect().top;
      if (Math.abs(dy) > 0.5) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }], { duration: duree || (Math.abs(dy) > h / 3 ? 600 : 420), easing: COURBE });
    }
  }

  async function poster(url, fd) {
    const r = await fetch(url, { method: 'POST', body: fd, headers: { Accept: 'application/json' }, credentials: 'same-origin' });
    if (!r.ok) { const e = new Error('http'); e.status = r.status; throw e; }
    return r.json();
  }
  // B6 (30/11/2026) : formulaire « occupé » pendant sa requête ; aria-busy le dit aux lecteurs d'écran, les boutons restent focalisables.
  const occupe = (form) => form.dataset.occupe === '1';
  const marquer = (form, oui) => {
    if (oui) { form.dataset.occupe = '1'; form.setAttribute('aria-busy', 'true'); }
    else { delete form.dataset.occupe; form.removeAttribute('aria-busy'); }
  };
  // Repli : le formulaire part normalement, avec la valeur du bouton touché.
  function soumettre(form, nom, valeur) {
    const i = document.createElement('input'); i.type = 'hidden'; i.name = nom; i.value = valeur;
    form.appendChild(i); HTMLFormElement.prototype.submit.call(form);
  }

  // ---------- Avis : « Ça m'intéresse », « J'y vais », « Pas pour moi » ----------
  function majBoutons(form, valeur) {
    for (const b of form.querySelectorAll('button[name="valeur"]')) {
      const presse = b.value === valeur;
      // P4-15 (passe 4, 02/12/2026) : « Masquer » / « Remettre dans mon agenda » se dit par son libellé, sans état « enfoncé »
      // (data-masque choisit l'icône) ; seul « Enregistrer » reste un bouton à bascule.
      if (b.classList.contains('pas_pour_moi')) { b.removeAttribute('aria-pressed'); b.toggleAttribute('data-masque', presse); }
      else b.setAttribute('aria-pressed', String(presse));
      if (b.dataset.oui) (b.querySelector('.libelle-avis') || b).textContent = presse ? b.dataset.oui : b.dataset.non;
      if ('titreOui' in b.dataset) { const ti = presse ? b.dataset.titreOui : b.dataset.titreNon; if (ti) b.title = ti; else b.removeAttribute('title'); }
    }
    const li = form.closest('.evt');
    const marque = li && li.querySelector('.marque-ecarte');
    if (marque) marque.hidden = valeur !== 'pas_pour_moi';
    if (li) li.classList.toggle('ecarte', valeur === 'pas_pour_moi');
  }
  function compterEcartes(delta) {
    const lien = document.querySelector('.lien-ecartes');
    if (!lien || !delta) return;
    const n = Math.max(0, Number(lien.dataset.n || 0) + delta);
    lien.dataset.n = String(n);
    const vueEcartes = new URLSearchParams(location.search).has('ecartes');
    (lien.querySelector('span') || lien).textContent = n === 0 && lien.dataset.gabarit0 ? lien.dataset.gabarit0 : remplir(lien.dataset.gabarit, { n });  // L2 : pas de « (0) »
    // A33 : le nombre d'événements de la vue suit (« 6 événements » devient « 5 événements » après un écart).
    const nb = document.getElementById('nb-resultats');
    if (nb && !vueEcartes && nb.dataset.nbN) {
      const v = Math.max(0, Number(nb.dataset.n || 0) - delta);
      nb.dataset.n = String(v);
      // B2 (30/11/2026) : data-nb-0 et data-nb-1 ne donnent pas dataset.nb0 (un chiffre ne passe pas en majuscule) : lus par getAttribute.
      nb.textContent = v === 0 ? nb.getAttribute('data-nb-0') : v === 1 ? nb.getAttribute('data-nb-1') : remplir(nb.dataset.nbN, { n: v });
    }
  }

  // Tests à l'aveugle du 01/12/2026 : « Enregistrés (n) » dans le panneau suit chaque signet posé ou retiré.
  const ENREG = ['interesse', 'jyvais'];
  function compterEnregistres(avant, apres) {
    const lien = document.querySelector('.lien-enregistres');
    const delta = (ENREG.includes(apres) ? 1 : 0) - (ENREG.includes(avant) ? 1 : 0);
    if (!lien || !delta) return;
    const n = Math.max(0, Number(lien.dataset.n || 0) + delta);
    lien.dataset.n = String(n);
    (lien.querySelector('span') || lien).textContent = n === 0 && lien.dataset.gabarit0 ? lien.dataset.gabarit0 : remplir(lien.dataset.gabarit, { n });  // L2 : pas de « (0) »
  }

  // A15 : on retient si la dernière action venait du clavier (lecteur d'écran compris) : le focus posé sur « Annuler »
  // ne retient alors la barre que pour ces personnes ; à la souris, elle s'efface comme avant si on ne la survole pas.
  let auClavier = false;
  addEventListener('keydown', () => { auClavier = true; }, true);
  addEventListener('pointerdown', () => { auClavier = false; }, true);

  // F04 : la fiche se replie sur place en une ligne « Événement écarté. Annuler », puis s'efface sans saut.
  // Lot des micro-interactions (02/12/2026) : « Annuler » 6 s (10 s avant), et la même barre pour « Pas pour moi »
  // (opts.texte, opts.annulerAvec : la requête qui défait l'action).
  function replier(li, form, avant, opts) {
    opts = opts || {};
    const contenu = [...li.children];
    const titre = titreDe(li);
    const barre = document.createElement('div');
    barre.className = 'barre-ecarte';
    const texte = document.createElement('span');
    texte.textContent = opts.texte || T.ecarteBarre || '';
    const annuler = document.createElement('button');
    annuler.type = 'button'; annuler.className = 'bouton discret'; annuler.textContent = T.annuler || '';
    if (titre) annuler.setAttribute('aria-label', (T.annuler || '') + ' : ' + titre);
    barre.append(texte, annuler);
    // La barre prend la place du bouton touché : si la fiche commençait hors de l'écran (téléphone), on la ramène sous le doigt.
    const yBouton = form.getBoundingClientRect().top;
    glisser(() => {
      contenu.forEach(c => { c.hidden = true; }); li.classList.add('replie'); li.appendChild(barre);
      const r = barre.getBoundingClientRect();
      if (r.top < 8 || r.bottom > innerHeight - 8) scrollBy(0, r.top - Math.max(8, Math.min(yBouton, innerHeight - r.height - 16)));
    }, 280);
    focaliser(annuler);
    dire(T.annonceEcarte || '');
    compterEcartes(1);

    // A15 : 6 s pour annuler (choix de Nathan, 02/12/2026), et la minuterie s'arrête tant que la souris, le doigt ou le
    // focus est sur la barre (WCAG 2.2.1) ; une fois repartie, elle laisse au moins 3 s.
    let fini = false, minuteur = null, reste = 6000, depuis = 0;
    const retenue = () => auClavier && barre.contains(document.activeElement);
    const lancer = () => { if (fini || minuteur || retenue()) return; depuis = Date.now(); minuteur = setTimeout(retirer, reste); };
    const pause = () => { if (!minuteur) return; clearTimeout(minuteur); minuteur = null; reste = Math.max(3000, reste - (Date.now() - depuis)); };
    barre.addEventListener('mouseenter', pause);
    barre.addEventListener('mouseleave', lancer);
    barre.addEventListener('focusin', () => { if (auClavier) pause(); });
    barre.addEventListener('focusout', ev => { if (!barre.contains(ev.relatedTarget)) setTimeout(lancer, 0); });
    barre.addEventListener('touchstart', pause, { passive: true });
    lancer();

    function suivantDe() {
      const tous = [...document.querySelectorAll('main .evt:not(.replie)')];
      const apres = tous.find(x => li.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING);
      const avantLi = tous.reverse().find(x => li.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_PRECEDING);
      const cible = apres || avantLi;
      return (cible && cible.querySelector('[data-deplier]')) || document.querySelector('.lien-ecartes');
    }
    function retirer() {
      if (fini) return;
      // Focus encore sur « Annuler » : on attend qu'il en sorte.
      if (retenue()) { minuteur = null; return; }
      fini = true; minuteur = null;
      const avaitFocus = barre.contains(document.activeElement);
      const cible = suivantDe();
      const finir = () => {
        glisser(() => { const section = li.closest('section'); li.remove(); if (section && !section.querySelector('.evt')) section.remove(); }, 280);
        if (avaitFocus && cible) focaliser(cible);
      };
      if (reduit()) finir();
      else barre.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: COURBE }).onfinish = finir;
    }
    annuler.addEventListener('click', async () => {
      if (fini) return;
      clearTimeout(minuteur); minuteur = null; fini = true;
      // P9-12 : la fiche se replie avant la réponse du serveur ; « Annuler » attend d'abord que l'action soit enregistrée.
      if (opts.attente) { try { await opts.attente; } catch (e) { return; } }
      const fd = new FormData(form);
      fd.set('valeur', avant || 'pas_pour_moi');   // ancien avis rétabli, ou « Pas pour moi » retiré
      // B6 (30/11/2026) : le formulaire reste occupé jusqu'à la réponse, pour qu'un appui sur la fiche remise n'en croise pas une autre.
      marquer(form, true);
      try {
        if (opts.annulerAvec) await opts.annulerAvec(); else await poster(form.action, fd);
        marquer(form, false);
        form.dataset.avisAvant = avant || '';
        majBoutons(form, avant || null);
        const yBarre = barre.getBoundingClientRect().top;
        glisser(() => {
          barre.remove(); li.classList.remove('replie'); contenu.forEach(c => { c.hidden = false; });
          // Le bouton « Pas pour moi » revient sous le doigt, là où était « Annuler ».
          const r = form.getBoundingClientRect();
          if (r.top < 8 || r.bottom > innerHeight - 8) scrollBy(0, r.top - Math.max(8, Math.min(yBarre, innerHeight - r.height - 16)));
        }, 280);
        focaliser(opts.focusApres ? opts.focusApres() : form.querySelector('button.pas_pour_moi'));
        dire(T.annonceRemis || '');
        compterEcartes(-1);
      } catch { marquer(form, false); fini = false; dire(T.erreur || ''); lancer(); }
    });
    // P9-12 : l'action a échoué côté serveur : la fiche revient telle quelle, sans requête.
    return function defaire() {
      if (fini && !barre.isConnected) return;
      fini = true; clearTimeout(minuteur); minuteur = null;
      glisser(() => { barre.remove(); li.classList.remove('replie'); contenu.forEach(c => { c.hidden = false; }); }, 280);
      compterEcartes(-1);
    };
  }

  document.addEventListener('submit', async (ev) => {
    const form = ev.target.closest && ev.target.closest('form[data-avis]');
    if (!form) return;
    ev.preventDefault();
    const bouton = ev.submitter;
    if (!bouton || !bouton.value) return HTMLFormElement.prototype.submit.call(form);
    // B6 (30/11/2026) : un second appui pendant la requête est ignoré (sinon un double « Pas pour moi » repliait une fiche que le serveur venait de remettre).
    if (occupe(form)) return;
    const avant = form.dataset.avisAvant || '';
    // P8-06 (passe 8, 02/12/2026) : masquer un événement enregistré le retirait des enregistrés sans prévenir (P1, P4).
    if (bouton.value === 'pas_pour_moi' && (avant === 'interesse' || avant === 'jyvais') && bouton.dataset.confirmer && !window.confirm(bouton.dataset.confirmer)) return;
    const fd = new FormData(form); fd.set('valeur', bouton.value);
    let valeur;
    const li = form.closest('.evt');
    const vueEcartes = new URLSearchParams(location.search).has('ecartes');
    // P9-12 (passe 9, 03/12/2026) : « Masquer » ne faisait rien de visible pendant plusieurs secondes (réponse attendue), ou
    // laissait la fiche en place : elle se replie tout de suite, avec « Annuler », et revient si l'enregistrement échoue.
    if (bouton.value === 'pas_pour_moi' && avant !== 'pas_pour_moi' && li && !vueEcartes) {
      marquer(form, true);
      const envoi = poster(form.action, fd);
      majBoutons(form, 'pas_pour_moi');
      const defaire = replier(li, form, avant, { attente: envoi });
      try { valeur = (await envoi).valeur; } catch (e) {
        marquer(form, false); majBoutons(form, avant || null); defaire();
        if (e.status === 401 || e.status === 404) return soumettre(form, 'valeur', bouton.value);
        dire(T.erreur || ''); return;
      }
      marquer(form, false);
      form.dataset.avisAvant = valeur || '';
      compterEnregistres(avant, valeur || '');
      if (valeur !== 'pas_pour_moi') { majBoutons(form, valeur || null); defaire(); }
      return;
    }
    marquer(form, true);
    try { valeur = (await poster(form.action, fd)).valeur; } catch (e) { marquer(form, false); if (e.status === 401 || e.status === 404) return soumettre(form, 'valeur', bouton.value); dire(T.erreur || ''); return; }
    marquer(form, false);
    form.dataset.avisAvant = valeur || '';
    compterEnregistres(avant, valeur || '');
    if (valeur === 'pas_pour_moi' && li && !vueEcartes) { majBoutons(form, valeur); replier(li, form, avant); return; }
    majBoutons(form, valeur);
    if (avant !== 'pas_pour_moi' && valeur === 'pas_pour_moi') compterEcartes(1);
    if (avant === 'pas_pour_moi' && valeur !== 'pas_pour_moi') compterEcartes(-1);
    inviterCalendrier(form, valeur);
    // F19 : la confirmation est sur le bouton (coche) et dans la zone de statut, jamais dans un bandeau par-dessus la fiche.
    const titre = titreDe(li);
    if (bouton.value === 'pas_pour_moi') dire(valeur ? (T.ecarteBarre || '') : (T.annonceRemis || ''));
    else dire(remplir(valeur ? T.annonceAvis : T.annonceRetire, { avis: bouton.textContent.trim(), titre }));
  });

  // ---------- Lot des micro-interactions : « Plus comme ça » et « Pas pour moi » (api/gout, 040) ----------
  // « Plus comme ça » se coche et se décoche sur place ; « Pas pour moi » masque la fiche (même barre « Annuler » 6 s que
  // Masquer) et l'annule en rétablissant l'avis d'avant. Le classement suivant reçoit ces exemples, jamais tout de suite.
  const I = (document.querySelector('script[src="/interactions.js"]') || {}).dataset || {};
  document.addEventListener('submit', async (ev) => {
    const form = ev.target.closest && ev.target.closest('form[data-gout]');
    if (!form) return;
    ev.preventDefault();
    const bouton = ev.submitter;
    if (!bouton || !bouton.value || occupe(form)) return;
    const li = form.closest('.evt');
    const avis = li && li.querySelector('form[data-avis]');
    const avant = avis ? (avis.dataset.avisAvant || '') : '';
    const fd = new FormData(form); fd.set('sens', bouton.value); fd.set('avant', avant);
    marquer(form, true);
    let rep;
    try { rep = await poster(form.action, fd); } catch (e) { marquer(form, false); if (e.status === 401 || e.status === 404) return soumettre(form, 'sens', bouton.value); dire(T.erreur || ''); return; }
    marquer(form, false);
    const plus = form.querySelector('.outil-plus');
    if (plus) plus.setAttribute('aria-pressed', String(rep.sens === 'plus'));
    if (avis) { avis.dataset.avisAvant = rep.avis || ''; majBoutons(avis, rep.avis || null); }
    if (bouton.value === 'plus') { dire(remplir(rep.sens === 'plus' ? I.annoncePlus : I.annoncePlusRetire, { titre: titreDe(li) })); return; }
    const vueEcartes = new URLSearchParams(location.search).has('ecartes');
    if (rep.sens === 'moins' && li && !vueEcartes) {
      replier(li, avis || form, avant, {
        texte: I.moinsBarre || T.ecarteBarre,
        annulerAvec: async () => { const f2 = new FormData(form); f2.set('sens', 'moins'); f2.set('avant', avant); const r2 = await poster(form.action, f2); if (avis) avis.dataset.avisAvant = r2.avis || ''; },
        focusApres: () => form.querySelector('.outil-moins'),
      });
    } else if (rep.sens === 'moins') compterEcartes(1);
  });

  // ---------- A6 : au premier « J'y vais » ou « Ça m'intéresse », proposer le calendrier, sous la fiche touchée ----------
  const invite = document.querySelector('[data-invite-cal]');
  const CLE_INVITE = 'aux-aguets-invite-cal';
  function inviterCalendrier(form, valeur) {
    if (!invite || !(valeur === 'jyvais' || valeur === 'interesse')) return;
    try { if (localStorage.getItem(CLE_INVITE)) return; localStorage.setItem(CLE_INVITE, '1'); } catch (e) {}
    if (!invite.hidden) return;
    // P9-11 (passe 9) : l'invitation s'insérait sous la fiche et décalait les boutons sous le geste (P8 a ouvert le menu
    // voisin, P5 a enregistré une autre fiche à l'Entrée suivante). Elle s'affiche en bas de l'écran, hors du fil de la page,
    // et ne prend pas le focus.
    invite.hidden = false;
    if (!reduit()) invite.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: COURBE });
  }
  if (invite) {
    invite.querySelector('[data-fermer-invite]').addEventListener('click', () => { invite.hidden = true; });
    invite.querySelector('a[data-ouvrir]').addEventListener('click', () => { invite.hidden = true; });
  }

  // ---------- Partager un événement (test en personas du 29/11/2026) : menu de partage du téléphone, sinon copie ----------
  document.addEventListener('click', async (ev) => {
    const b = ev.target.closest && ev.target.closest('[data-partager]');
    if (!b) return;
    const d = b.dataset;
    const texte = [d.titre, [d.quand, d.lieu].filter(Boolean).join(', '), d.lien].filter(Boolean).join(String.fromCharCode(10));
    // Passe 3 (P3-26) : copié d'abord, et dit sur le bouton (3 s), puis le menu de partage s'il existe.
    let copie = false;
    try {
      await navigator.clipboard.writeText(texte); copie = true; dire(d.copie || '');
      if (!d.texte0) { d.texte0 = b.textContent; b.style.minInlineSize = b.offsetWidth + 'px'; }
      b.textContent = d.copie || b.textContent;
      clearTimeout(b.minuteurCopie); b.minuteurCopie = setTimeout(() => { b.textContent = d.texte0; }, 3000);
    } catch (e) {}
    if (navigator.share) { try { await navigator.share({ title: d.titre, text: texte, url: d.lien }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    if (!copie) dire(texte);
  });

  // La section « Les personnes que tu suis » est relue seule, sans toucher au reste de la page ni au focus (P8).
  async function majSuivies() {
    try {
      const r = await fetch(location.href, { credentials: 'same-origin', headers: { Accept: 'text/html' } });
      if (!r.ok) return;
      const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
      const neuf = doc.querySelector('[data-section-suivies]'), ancien = document.querySelector('[data-section-suivies]');
      // P4-12 (passe 4, 02/12/2026) : la rubrique insérée au-dessus poussait hors de l'écran le bouton « Suivre » qui avait le
      // focus. La position à l'écran de l'élément focalisé est relevée avant, et le défilement compense l'insertion.
      const ancre = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
      const y0 = ancre ? ancre.getBoundingClientRect().top : 0;
      if (neuf && ancien && !ancien.contains(document.activeElement)) ancien.replaceWith(neuf);
      else if (neuf && !ancien) { const liste = document.querySelector('main .mois:not([data-section-semaine])'); if (liste) liste.before(neuf); }
      if (ancre && ancre.isConnected) { const dy = ancre.getBoundingClientRect().top - y0; if (Math.abs(dy) > 1) scrollBy({ top: dy, behavior: 'instant' }); }
      // Tests à l'aveugle du 01/12/2026 (T3) : la personne suivie depuis une fiche n'apparaissait dans la colonne qu'après
      // un rechargement ; les pastilles des sujets et personnes suivent tout de suite.
      for (const cle of ['sujets-agenda', 'sujets-personnes', 'sujets-domaine', 'sujets-rangee']) {
        const n2 = doc.querySelector(`[data-maj="${cle}"]`), a2 = document.querySelector(`[data-maj="${cle}"]`);
        if (n2 && a2 && !a2.contains(document.activeElement)) a2.innerHTML = n2.innerHTML;
      }
    } catch (e) { /* la page complète se mettra à jour au prochain chargement */ }
  }

  // ---------- Calendrier au clavier : les flèches passent d'un jour à l'autre (P8) ----------
  document.addEventListener('keydown', (ev) => {
    const a = ev.target.closest && ev.target.closest('table.cal a.num');
    if (!a || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(ev.key)) return;
    const jours = [...document.querySelectorAll('table.cal a.num')];
    const cellules = [...document.querySelectorAll('table.cal td')];
    const ici = cellules.indexOf(a.closest('td'));
    const pas = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[ev.key];
    // Le jour suivant qui a un événement, dans la direction choisie.
    for (let i = ici + pas; i >= 0 && i < cellules.length; i += Math.sign(pas)) {
      const cible = cellules[i].querySelector('a.num');
      if (cible && (Math.abs(pas) === 1 || (i - ici) % 7 === 0 || Math.abs(i - ici) >= 7)) { ev.preventDefault(); cible.focus(); return; }
    }
    ev.preventDefault();
  });

  // ---------- F10 : suivre un intervenant depuis la fiche ----------
  document.addEventListener('submit', async (ev) => {
    const form = ev.target.closest && ev.target.closest('form[data-suivre]');
    if (!form) return;
    ev.preventDefault();
    const b = ev.submitter;
    if (!b || !b.value) return;
    // B6 (30/11/2026) : suivre puis ne plus suivre d'un double appui ne part qu'une fois.
    if (occupe(form)) return;
    const fd = new FormData(form); fd.set('nom', b.value);
    marquer(form, true);
    try {
      const { suivi } = await poster(form.action, fd);
      for (const x of document.querySelectorAll('.nom-suivre')) {
        if (x.dataset.nom !== b.dataset.nom) continue;
        x.setAttribute('aria-pressed', String(suivi));
        const p = x.querySelector('.pastille'); if (p) { const pt = p.querySelector('.pastille-texte') || p; pt.textContent = suivi ? p.dataset.oui : p.dataset.non; }
      }
      dire(remplir(suivi ? T.annonceSuivi : T.annoncePlusSuivi, { nom: b.value }));
      majSuivies();
      // Lot des micro-interactions : « Annuler » 6 s après « ne plus suivre », près du nom touché.
      if (!suivi && window.AuxAnnuler) window.AuxAnnuler(remplir(I.plusSuivi, { nom: b.value }), async () => {
        const f2 = new FormData(form); f2.set('nom', b.value);
        const r2 = await poster(form.action, f2);
        for (const x of document.querySelectorAll('.nom-suivre')) {
          if (x.dataset.nom !== b.dataset.nom) continue;
          x.setAttribute('aria-pressed', String(r2.suivi));
          const p = x.querySelector('.pastille'); if (p) { const pt = p.querySelector('.pastille-texte') || p; pt.textContent = r2.suivi ? p.dataset.oui : p.dataset.non; }
        }
        dire(remplir(I.deNouveauSuivi, { nom: b.value }));
        majSuivies();
      }, b);
    } catch (e) {
      if (e.status === 409) dire(T.suiviLimite || '');
      else if (e.status === 401) soumettre(form, 'nom', b.value);
      else dire(T.erreur || '');
    } finally { marquer(form, false); }
  });

  // Le lien « l'ajouter à mon calendrier » ouvre le panneau sur place.
  document.addEventListener('click', (ev) => {
    const a = ev.target.closest && ev.target.closest('a[data-ouvrir]');
    if (!a) return;
    const d = document.getElementById(a.dataset.ouvrir);
    if (!d) return;
    ev.preventDefault();
    d.open = true;
    const s = d.querySelector('summary');
    s.focus();
    s.scrollIntoView({ block: 'nearest', behavior: reduit() ? 'auto' : 'smooth' });
  });

  // A35 : le panneau « Ajouter à mon calendrier », posé par-dessus la liste sur écran large, se ferme à Échap ou d'un clic à côté.
  const pliCal = document.getElementById('ajout-calendrier');
  if (pliCal) {
    document.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape' || !pliCal.open) return;
      const dedans = pliCal.contains(document.activeElement);
      pliCal.open = false;
      if (dedans) pliCal.querySelector('summary').focus();
    });
    document.addEventListener('click', (ev) => {
      if (pliCal.open && !pliCal.contains(ev.target) && !(ev.target.closest && ev.target.closest('a[data-ouvrir]')) && innerWidth > 600) pliCal.open = false;
    });
  }

  // ---------- F08 et F20 : filtres, onglets et écartés sans rechargement ----------
  const filtres = document.querySelector('form[data-filtres]');
  let controleur = null;
  async function relancerScripts(zone) {
    for (const ancien of [...zone.querySelectorAll('script')]) {
      const s = document.createElement('script');
      if (ancien.src) { s.src = ancien.getAttribute('src'); s.async = false; } else s.textContent = ancien.textContent;
      const charge = ancien.src ? new Promise(r => { s.onload = s.onerror = r; }) : null;
      ancien.replaceWith(s);
      if (charge) await charge;
    }
  }
  // MO5 et MO7 : un filtre garde la vue (ce qui reste glisse à sa place, ce qui arrive apparaît après, rien ne s'efface ni ne clignote) ;
  // une autre vue se pose en fondu sur l'ancienne estompée, sans blanc ; un autre mois glisse dans le sens de la flèche.
  // Seul le résultat final s'affiche : une requête dépassée est abandonnée, jamais un « 0 » ni un état vide de passage.
  const vueDe = (u) => new URL(u, location.href).searchParams.get('vue') || 'liste';
  const cleDe = (el) => el.id ? '#' + el.id : el.matches('.mois > h2, .mois > h3') ? 'h:' + el.textContent.trim() : '';
  function relever(zone) {
    const m = new Map();
    for (const el of zone.querySelectorAll('.evt[id], .mois > h2, .mois > h3')) {
      const r = el.getBoundingClientRect();
      const k = cleDe(el);
      if (k && r.bottom > -300 && r.top < innerHeight + 300 && !m.has(k)) m.set(k, r);
    }
    return m;
  }
  function rejouer(zone, avant) {
    if (!M) return;
    let n = 0;
    for (const el of zone.querySelectorAll('.evt[id], .mois > h2, .mois > h3, .message, p.vide')) {
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight) continue;
      const a = avant.get(cleDe(el));
      if (a) {
        const dx = a.left - r.left, dy = a.top - r.top;
        if (Math.abs(dx) + Math.abs(dy) > 0.5) M.anim(el, [{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { d: Math.abs(dy) > innerHeight / 3 ? 600 : 420 });
      } else if (!el.parentElement.closest('.evt')) {
        M.anim(el, [{ opacity: 0 }, { opacity: 1 }], { d: 400, delai: 200 + Math.min(n++, 5) * 50 });
      }
    }
  }
  function glisserMois(vieux, neuf, sens) {
    if (!M || !vieux || !neuf || M.reduit()) return;
    const hote = neuf.closest('.vue-cal');
    if (!hote) return;
    const b = hote.getBoundingClientRect(), r = neuf.getBoundingClientRect();
    vieux.classList.add('mois-sortant'); vieux.removeAttribute('id'); vieux.setAttribute('aria-hidden', 'true'); vieux.inert = true;
    vieux.style.top = (r.top - b.top) + 'px'; vieux.style.left = (r.left - b.left) + 'px'; vieux.style.width = r.width + 'px';
    hote.appendChild(vieux);
    const d = 36 * sens;
    const a = M.anim(vieux, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${-d}px)` }], { d: 220 });
    M.anim(neuf, [{ opacity: 0, transform: `translateX(${d}px)` }, { opacity: 1, transform: 'none' }], { d: 220 });
    const fin = () => vieux.remove();
    if (a) { a.onfinish = fin; a.oncancel = fin; } else fin();
  }
  // 03/12/2026 (« quand je clique sur Calendrier il ne se passe rien », puis « ça mettait juste beaucoup de temps à
  // répondre ») : changer de vue recalcule tout l'agenda (0,4 à 0,6 s de serveur à chaud, 0,7 à 1,1 Mo de page). La page de
  // l'autre vue part dès le survol, le focus ou l'appui sur son onglet, et le clic la reprend si elle date de moins de 10 s ;
  // tout autre clic ou envoi de formulaire l'oublie (les données ont pu changer).
  let prech = null;
  const lireReponse = (r) => r.text().then((texte) => ({ ok: r.ok, url: r.url, texte }));
  function precharger(a) {
    const url = new URL(a.getAttribute('href'), location.href).toString();
    if (a.getAttribute('aria-current') === 'page' || (prech && prech.url === url && Date.now() - prech.t < 10000)) return;
    const p = fetch(url, { credentials: 'same-origin', headers: { Accept: 'text/html' } }).then(lireReponse);
    p.catch(() => {});
    prech = { url, t: Date.now(), p };
  }
  for (const type of ['pointerenter', 'pointerdown', 'focusin']) document.addEventListener(type, (ev) => {
    const a = ev.target && ev.target.closest && ev.target.closest('.vues a[data-nav-agenda]');
    if (a) precharger(a);
  }, true);
  document.addEventListener('click', (ev) => { if (!(ev.target && ev.target.closest && ev.target.closest('.vues a[data-nav-agenda]'))) prech = null; }, true);
  document.addEventListener('submit', () => { prech = null; }, true);
  async function charger(url, pousser, opts) {
    opts = opts || {};
    if (controleur) controleur.abort();
    controleur = new AbortController();
    const signal = controleur.signal;
    const pre = prech && prech.url === url && Date.now() - prech.t < 10000 ? prech.p : null;
    prech = null;
    const zone = document.getElementById('resultats');
    const memeVue = vueDe(url) === vueDe(location.href) && !opts.mois;
    // Une autre vue s'estompe tout de suite ; un filtre ou un mois ne s'estompe que si la réponse tarde (200 ms).
    let estompe = null;
    // Recherche (01/12/2026, demande de Nathan) : si la réponse tarde plus de 200 ms, des fiches squelettes remplacent la
    // liste (jamais de flash pour une réponse rapide) ; déjà affichées par une frappe précédente, elles restent.
    let squelette = !!(zone && zone.classList.contains('en-squelette'));
    if (zone && opts.recherche) {
      zone.setAttribute('aria-busy', 'true');
      if (!squelette) estompe = setTimeout(() => { montrerSquelette(zone); squelette = true; }, 200);
    } else if (zone && !opts.silencieux) { if (memeVue || opts.mois) estompe = setTimeout(() => zone.setAttribute('aria-busy', 'true'), 200); else zone.setAttribute('aria-busy', 'true'); }
    const finYeux = window.AuxYeux && !opts.silencieux ? window.AuxYeux.attendre() : null;
    // P3-20 : la liste reste affichée, la barre fine du haut dit que la suite arrive.
    const barre = !opts.silencieux && window.AuxBarre ? window.AuxBarre : null;
    if (barre) barre.debut();
    try {
      const r = pre ? await pre : await fetch(url, { signal, credentials: 'same-origin', headers: { Accept: 'text/html' } }).then(lireReponse);
      if (signal.aborted) return;
      if (!r.ok || new URL(r.url).pathname !== '/agenda') throw new Error('page');
      const doc = new DOMParser().parseFromString(r.texte, 'text/html');
      // Réponse arrivée : plus de squelette à venir pour cette recherche.
      clearTimeout(estompe);
      let resultatsChanges = false;
      const avant = zone && memeVue ? relever(zone) : new Map();
      const vieuxMois = opts.mois ? [document.querySelector('.vue-cal .cal-titre'), document.querySelector('.vue-cal table.cal')].map(x => x && x.cloneNode(true)) : [];
      for (const neuf of doc.querySelectorAll('[data-maj]')) {
        const ancien = document.querySelector(`[data-maj="${neuf.dataset.maj}"]`);
        if (!ancien) continue;
        // Le nombre change en place, sans passer par un blanc ; la zone polie l'annonce.
        if (neuf.dataset.maj === 'nb') { if (ancien.textContent !== neuf.textContent) ancien.textContent = neuf.textContent; }
        // P3-07 : un bloc qui contient un vrai champ (la case des lointains) ne garde que ses attributs : remplacer son contenu
        // ferait perdre le focus clavier ; ses morceaux variables ont leur propre data-maj.
        else if (neuf.hasAttribute('data-maj-attributs')) { /* attributs seulement, ci-dessous */ }
        else if (ancien.innerHTML !== neuf.innerHTML) {
          // P4-12 (passe 4, 02/12/2026) : après le choix d'une pastille au clavier, la synchro remplaçait la rangée et le focus
          // partait sur l'onglet « Liste ». L'élément focalisé est retrouvé dans le contenu neuf (même pastille, même id).
          const f = document.activeElement, sel = f && f !== ancien && ancien.contains(f) ? selecteurFocus(f) : '';
          ancien.innerHTML = neuf.innerHTML; if (ancien === zone) resultatsChanges = true;
          if (sel) { const x = ancien.querySelector(sel); if (x) focaliser(x); }
        }
        // B2 (30/11/2026) : data-nb-0 recopié aussi, sinon le texte « aucun événement » reste celui de la vue précédente.
        for (const a of ['href', 'aria-current', 'value', 'disabled', 'data-n', 'data-nb-0', 'data-nb-1', 'data-nb-n', 'data-gabarit-0', 'hidden']) {
          if (neuf.hasAttribute(a)) ancien.setAttribute(a, neuf.getAttribute(a)); else ancien.removeAttribute(a);
        }
      }
      // 30/11/2026 (mise en page L2) : le formulaire des filtres est dans le panneau et la recherche au-dessus de la liste
      // (attribut form) ; form.elements les réunit, ici comme dans la page reçue.
      const docFiltres = doc.querySelector('form[data-filtres]');
      const champsDoc = docFiltres ? [...docFiltres.elements] : [];
      if (filtres) for (const i of [...filtres.elements].filter(x => x.type === 'radio' || x.type === 'checkbox')) {
        const n = champsDoc.find(x => x.name === i.name && x.value === i.value);
        if (n) i.checked = n.checked;
      }
      // R32 (30/11/2026) : le menu des types et le champ de recherche suivent aussi ce que le serveur applique
      // (avant, le menu gardait « Colloque » sur une liste qui n'était plus filtrée). Jamais pendant la frappe.
      if (filtres) for (const i of [...filtres.elements].filter(x => x.name && (x.tagName === 'SELECT' || x.type === 'search'))) {
        const n = champsDoc.find(x => x.name === i.name);
        if (n && i !== document.activeElement && i.value !== n.value) i.value = n.value;
      }
      document.title = doc.title;
      // Les résultats remplacent les squelettes en fondu court (180 ms), sans le glissement des fiches.
      if (zone && squelette) {
        zone.classList.remove('en-squelette');
        if (M && !reduit()) M.anim(zone, [{ opacity: 0 }, { opacity: 1 }], { d: 180 });
      }
      if (pousser) history.pushState({ agenda: true }, '', url); else history.replaceState({ agenda: true }, '', url);
      if (zone && resultatsChanges && memeVue && !squelette) rejouer(zone, avant);
      if (opts.mois) {
        glisserMois(vieuxMois[0], document.querySelector('.vue-cal .cal-titre'), opts.mois);
        glisserMois(vieuxMois[1], document.querySelector('.vue-cal table.cal:not(.mois-sortant)'), opts.mois);
        const t = document.querySelector('.vue-cal .cal-titre:not(.mois-sortant)');
        if (t && T.moisAffiche) dire(remplir(T.moisAffiche, { mois: t.textContent.trim() }));
        focaliser(document.querySelector(`.vue-cal .cal-tete a[rel="${opts.mois > 0 ? 'next' : 'prev'}"]`));
      }
      if (zone && resultatsChanges) await relancerScripts(zone);
      // Si le contrôle touché a été remplacé, le focus va à l'onglet de la vue affichée, jamais en haut de page ;
      // tiroir ouvert (téléphone), il reste dans le tiroir, sur le choix en cours.
      if (!document.activeElement || document.activeElement === document.body) {
        const tiroir = document.querySelector('dialog.tiroir[open]');
        focaliser(tiroir ? (tiroir.querySelector('.filtres-liste a[aria-current="true"]') || tiroir.querySelector('.panneau-titre')) : document.querySelector('.vues a[aria-current="page"]'));
      }
      majDebord();
      verifierProposition();
      // Tests à l'aveugle du 01/12/2026 (T1) : après un filtre choisi tout en bas de la colonne, la liste restait hors de
      // l'écran. Si son début est passé au-dessus, on y remonte (jamais pour un mois du calendrier).
      // Tests à l'aveugle T9 : les lointains ajoutés arrivaient tout en bas, hors de vue ; on y descend.
      // P3-14 (passe 3) : le lien du bas de liste rechargeait la page en haut sans rien dire. On descend jusqu'à la section,
      // son titre prend le focus (lu par les lecteurs d'écran) et la zone polie annonce l'ajout.
      // P9-07 (passe 9) : la commande des lointains est dans leur section ; après l'ajout ou le retrait, elle reste exactement
      // où elle était à l'écran (les fiches ajoutées apparaissent juste dessous), au lieu de sauter.
      const cmd = opts.versLoin && opts.cmdTop != null && document.querySelector('[data-commande-loin]');
      const loin = opts.versLoin && document.querySelector('.section-loin:not([hidden])');
      if (cmd) {
        scrollBy(0, cmd.getBoundingClientRect().top - opts.cmdTop);
        // Commande touchée tout en bas de l'écran : les fiches ajoutées seraient hors de vue ; elle remonte au quart haut.
        const aj = document.querySelector('[data-loin-autres]');
        if (aj && aj.getBoundingClientRect().top > innerHeight * 0.7) scrollBy({ top: cmd.getBoundingClientRect().top - innerHeight * 0.25, behavior: reduit() ? 'auto' : 'smooth' });
        const x = cmd.querySelector('a'); if (x) focaliser(x);
        if (loin && loin.dataset.annonce && loin.querySelector('[data-loin-autres]')) dire(loin.dataset.annonce);
      }
      else if (loin) {
        // De loin (la liste vient d'être remplacée, plusieurs écrans d'écart), on y va d'un coup plutôt que de faire défiler
        // toute la liste sous les yeux.
        loin.scrollIntoView({ block: 'start', behavior: reduit() || Math.abs(loin.getBoundingClientRect().top) > innerHeight * 1.5 ? 'auto' : 'smooth' });
        const h = loin.querySelector('h2');
        if (h && opts.depuisLien) { h.setAttribute('tabindex', '-1'); try { h.focus({ preventScroll: true }); } catch (e) {} }
        if (loin.dataset.annonce) dire(loin.dataset.annonce);
      }
      else if (zone && !opts.mois && !opts.silencieux) hautDeListe(zone);
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      location.href = url;
    } finally {
      if (!signal.aborted) document.documentElement.classList.remove('vue-en-cours');
      clearTimeout(estompe);
      zone && zone.removeAttribute('aria-busy');
      if (finYeux) finYeux();
      if (barre) barre.fin();
    }
  }
  // P4-12 : de quoi retrouver un élément focalisé après le remplacement de son bloc.
  function selecteurFocus(el) {
    const esc = (v) => (window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/["\\]/g, '\\$&'));
    if (el.hasAttribute('data-cle')) return `[data-cle="${esc(el.getAttribute('data-cle'))}"]`;
    if (el.hasAttribute('data-type-cle')) return `[data-type-cle="${esc(el.getAttribute('data-type-cle'))}"]`;
    if (el.id) return '#' + esc(el.id);
    return '';
  }
  function montrerSquelette(zone) {
    const g = document.getElementById('gabarit-squelette');
    if (!g || !zone.isConnected) return;
    zone.replaceChildren(g.content.cloneNode(true));
    zone.classList.add('en-squelette');
    // P4-19 (passe 4, 02/12/2026) : « Aucun événement » (réponse d'une frappe précédente) restait au-dessus des fiches grises ;
    // pendant le chargement, le nombre dit « Recherche en cours », et seule la réponse peut annoncer un état vide.
    const nb = document.getElementById('nb-resultats');
    if (nb && nb.dataset.enCours) nb.textContent = nb.dataset.enCours;
    const p = document.querySelector('[data-proposition-zone]'); if (p) p.hidden = true;
  }
  function hautDeListe(zone) {
    const cible = document.querySelector('.barre-liste') || zone;
    if (cible.getBoundingClientRect().top < 0) cible.scrollIntoView({ block: 'start', behavior: reduit() ? 'auto' : 'smooth' });
  }
  // P4-14 (passe 4, 02/12/2026) : la vue Masqués est exclusive ; une recherche lancée depuis elle en sort (sinon le bandeau
  // « Tu vois seulement tes événements masqués » restait au-dessus de résultats non masqués).
  const urlFiltres = (recherche) => {
    const u = new URL('/agenda', location.href);
    for (const [k, v] of new FormData(filtres)) if (!(recherche && k === 'ecartes')) u.searchParams.append(k, String(v));
    if (recherche) { const ec = filtres.elements.namedItem('ecartes'); if (ec) ec.disabled = true; }
    return u.toString();
  };
  if (filtres) {
    // Un champ rattaché par l'attribut form (la recherche, posée au-dessus de la liste) ne fait pas remonter son « change »
    // jusqu'au formulaire : on écoute le document.
    // Recherche lancée à la frappe (300 ms après la dernière touche, 3 caractères au moins, ou champ vidé) et à Entrée.
    const qAffiche = () => (new URL(location.href).searchParams.get('q') || '').trim();
    const estRecherche = (i) => i && i.name === 'q' && i.form === filtres;
    let minuterieQ = null;
    document.addEventListener('input', (ev) => {
      if (!estRecherche(ev.target)) return;
      clearTimeout(minuterieQ);
      const v = ev.target.value.trim();
      if (v === qAffiche() || (v.length > 0 && v.length < 3)) return;
      minuterieQ = setTimeout(() => charger(urlFiltres(true), false, { recherche: true }), 300);
    });
    document.addEventListener('change', (ev) => {
      if (!ev.target || ev.target.form !== filtres) return;
      if (estRecherche(ev.target)) { clearTimeout(minuterieQ); if (ev.target.value.trim() === qAffiche()) return; charger(urlFiltres(true), false, { recherche: true }); return; }
      // P3-07 : la case des lointains est un vrai champ du formulaire ; cochée, on descend jusqu'aux événements ajoutés.
      charger(urlFiltres(), false, ev.target.name === 'loin' && ev.target.checked ? { versLoin: true } : undefined);
    });
    filtres.addEventListener('submit', (ev) => {
      ev.preventDefault(); clearTimeout(minuterieQ);
      const i = filtres.elements.namedItem('q');
      const rech = !!(i && i.value.trim() !== qAffiche());
      charger(urlFiltres(rech), false, rech ? { recherche: true } : undefined);
    });
  }
  // MO7 : « Mois précédent » et « Mois suivant » changent la grille sans recharger ni faire bouger la page.
  document.addEventListener('click', (ev) => {
    const a = ev.target.closest && ev.target.closest('.vue-cal .cal-tete a[rel]');
    if (!a || ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    ev.preventDefault();
    const u = new URL(a.getAttribute('href'), location.href); u.hash = '';
    charger(u.toString(), true, { mois: a.rel === 'next' ? 1 : -1 });
  });
  // Filtre par sujet instantané (30/11/2026) : en vue liste, la page contient tout le tri ; changer de sujet masque ou
  // Rubrique « Sujets voisins » (02/12/2026) : seules les data-vus premières fiches VISIBLES sont montrées tant que la suite
  // n'est pas demandée ; recompté après chaque filtre instantané (le serveur fait le même calcul au rendu).
  function replierVoisins(zone) {
    for (const s of (zone || document).querySelectorAll('[data-section-voisins]')) {
      const max = Number(s.dataset.vus || 5);
      const vis = [...s.querySelectorAll('.evt[data-interets]')].filter(f => !f.hidden);
      vis.forEach((f, i) => f.toggleAttribute('data-suite', i >= max));
      // P4-11 (passe 4, 02/12/2026) : l'intertitre d'une suite de voisins (par tes sujets, par ton domaine) se cache quand
      // aucune de ses fiches n'est montrée (filtrée, ou repliée derrière « Voir les autres »).
      for (const h of s.querySelectorAll('h3.sous-voisins')) {
        const fs = h.nextElementSibling ? [...h.nextElementSibling.querySelectorAll('.evt[data-interets]')].filter(f => !f.hidden) : [];
        h.hidden = fs.length === 0;
        h.classList.toggle('tout-replie', fs.every(f => f.hasAttribute('data-suite')));
        // P9-13 : « Autres événements (23) » suit le filtre (nombre des fiches visibles de la suite).
        if (h.dataset.tAutres) h.textContent = remplir(h.dataset.tAutres, { n: fs.length });
      }
      const b = s.querySelector('[data-voisins-plus]'); if (!b) continue;
      const reste = Math.max(0, vis.length - max);
      b.hidden = !s.hasAttribute('data-replie') || reste === 0;
      b.textContent = reste === 1 ? b.dataset.un : remplir(b.dataset.n, { n: reste });
    }
  }
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest && ev.target.closest('[data-voisins-plus]');
    if (!b) return;
    const s = b.closest('[data-section-voisins]'); if (!s) return;
    const premiere = s.querySelector('.evt[data-suite]:not([hidden])');
    glisser(() => { s.removeAttribute('data-replie'); b.hidden = true; });
    // Le focus passe sur la première fiche dépliée (son titre), pour qu'on lise la suite au clavier.
    if (premiere) focaliser(premiere.querySelector('[data-deplier]') || premiere);
  });
  // montre les fiches sur place, tout de suite, puis la page se resynchronise sans bruit avec le serveur (compteurs exacts).
  document.addEventListener('click', (ev) => {
    // Pastilles de sujet (data-cle), de type (data-type-cle, 30/11/2026) et de pays (data-pays-cle, 14/12/2026 : En France,
    // À l'étranger) : les trois filtres se combinent.
    // 30/11/2026 (mise en page L2, L5) : les sujets sont à la fois dans le panneau et, sur téléphone, en rangée sur la page.
    const a = ev.target.closest && ev.target.closest('.sujets-agenda a[data-cle], .sujets-rangee a[data-cle], .types-agenda a[data-type-cle], .pays-agenda a[data-pays-cle]');
    if (!a || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    const zone = document.getElementById('resultats');
    const fiches = zone ? zone.querySelectorAll('.evt[data-interets]') : [];
    if (!fiches.length || a.classList.contains('sans-resultat')) return;   // agenda vide ou sujet sans résultat : le serveur s'en charge
    ev.preventDefault();
    const estType = a.hasAttribute('data-type-cle'), estPays = a.hasAttribute('data-pays-cle'), estSujet = !estType && !estPays;
    const actif = (sel, attr) => { const x = document.querySelector(sel + ' a[aria-current="true"]'); return x ? x.getAttribute(attr) || '' : ''; };
    // Lot des micro-interactions : un second clic sur le sujet actif montre tout (son lien mène déjà à « tous »).
    const deselection = estSujet && !!a.dataset.cle && a.getAttribute('aria-current') === 'true';
    const cle = !estSujet ? actif('.sujets-agenda', 'data-cle') : deselection ? '' : a.dataset.cle;
    const type = estType ? a.getAttribute('data-type-cle') : actif('.types-agenda', 'data-type-cle');
    const pays = estPays ? a.getAttribute('data-pays-cle') : actif('.pays-agenda', 'data-pays-cle');
    for (const f of fiches) {
      const garde = (!cle || f.dataset.interets.split('|').includes(cle)) && (!type || f.dataset.type === type) && (!pays || f.dataset.pays === pays);
      f.hidden = !garde;
    }
    for (const s of zone.querySelectorAll('.mois')) {
      // P9-07 (passe 9) : la section des lointains reste (sa commande y est) ; ses blocs et intertitres suivent le filtre,
      // et le nombre de la commande est celui des fiches « autres » visibles, comme au rendu.
      if (s.matches('[data-section-loin]')) {
        for (const b of s.querySelectorAll('[data-loin-coeur], [data-loin-autres]')) b.hidden = ![...b.querySelectorAll('.evt[data-interets]')].some(f => !f.hidden);
        for (const h of s.querySelectorAll('[data-loin-autres] h3.sous-cercle:not(.sous-loin-autres)')) { const ol = h.nextElementSibling; h.hidden = !ol || ![...ol.querySelectorAll('.evt[data-interets]')].some(f => !f.hidden); }
        const c = s.querySelector('[data-commande-loin] a[data-t-n]');
        if (c) { const k = new Set([...s.querySelectorAll('[data-loin-autres] .evt[data-interets]')].filter(f => !f.hidden).map(f => f.id)).size; if (k > 0) c.textContent = k === 1 ? c.dataset.t1 : remplir(c.dataset.tN, { n: k }); }
        continue;
      }
      const ev2 = s.querySelectorAll('.evt[data-interets]');
      if (ev2.length) s.hidden = ![...ev2].some(f => !f.hidden);
      else if (s.querySelector('p.vide')) s.hidden = !!(cle || type || pays);
    }
    replierVoisins(zone);
    // P9-13 : bandeau « Filtres actifs » recomposé tout de suite (sujet, type, puis format et gratuit inchangés).
    const fa = document.querySelector('.filtres-actifs[data-fa-autres]'), faL = fa && fa.querySelector('[data-fa-liste]');
    if (fa && faL) {
      const lib = (x) => x ? ((x.querySelector('span:not(.nb-sujet):not(.lib)') || x).textContent || '').trim() : '';
      let autres = []; try { autres = JSON.parse(fa.dataset.faAutres || '[]'); } catch (e) {}
      const liste = [cle ? lib(document.querySelector(`.sujets-agenda a[data-cle="${CSS.escape(cle)}"]`)) : '', type ? lib(document.querySelector(`.types-agenda a[data-type-cle="${CSS.escape(type)}"]`)) : '',
        pays ? lib(document.querySelector(`.pays-agenda a[data-pays-cle="${CSS.escape(pays)}"]`)) : '', ...autres].filter(Boolean);
      faL.textContent = liste.join(', '); fa.hidden = liste.length === 0;
    }
    const vus = new Set(); for (const f of fiches) if (!f.hidden) vus.add(f.id);
    const n = vus.size;
    const nb = document.getElementById('nb-resultats');
    // L3 (panel UX) : « N avec ce filtre » dès qu'un sujet ou un type est choisi, « N dans ton agenda » sinon.
    if (nb && nb.dataset.nbN) {
      const f = cle || type || pays, un = nb.getAttribute(f ? 'data-nbf-1' : 'data-nba-1'), plusieurs = nb.getAttribute(f ? 'data-nbf-n' : 'data-nba-n');
      // D21 : sans aucun filtre, le zéro ne parle pas de filtres.
      let autresF = []; try { autresF = JSON.parse((fa && fa.dataset.faAutres) || '[]'); } catch (e) {}
      const zero = nb.getAttribute(f || autresF.length ? 'data-nbf-0' : 'data-nba-0') || nb.getAttribute('data-nb-0');
      nb.dataset.n = String(n); nb.textContent = n === 0 ? zero : n === 1 ? (un || nb.getAttribute('data-nb-1')) : remplir(plusieurs || nb.dataset.nbN, { n });
    }
    // Le type est rangé dans le panneau : la pastille du bouton « Menu » (filtres actifs du panneau) suit tout de suite.
    const badge = document.querySelector('.badge-menu');
    if ((estType || estPays) && badge) {
      const avant = estType ? actif('.types-agenda', 'data-type-cle') : actif('.pays-agenda', 'data-pays-cle'), apres = a.getAttribute(estType ? 'data-type-cle' : 'data-pays-cle');
      const n = Math.max(0, (badge.hidden ? 0 : Number(badge.textContent || 0)) - (avant ? 1 : 0) + (apres ? 1 : 0));
      badge.textContent = String(n); badge.hidden = n === 0;
      // Lieux (11/12/2026) : la ville choisie (interactions.js) reste comptée dans le nombre ainsi recalculé.
      if (badge.dataset.ville === '1') badge.dataset.villeVu = String(n);
    }
    const attrCle = estType ? 'data-type-cle' : estPays ? 'data-pays-cle' : 'data-cle';
    const memes = estType ? document.querySelectorAll('.types-agenda a[data-type-cle]') : estPays ? document.querySelectorAll('.pays-agenda a[data-pays-cle]') : document.querySelectorAll('.sujets-agenda a[data-cle], .sujets-rangee a[data-cle]');
    const val0 = estType ? type : estPays ? pays : cle;
    for (const x of memes) { if ((x.getAttribute(attrCle) || '') === val0) x.setAttribute('aria-current', 'true'); else x.removeAttribute('aria-current'); }
    // La valeur rappelée en bout de titre du groupe replié (pli-valeur) suit le choix du pays tout de suite.
    if (estPays) { const pv = document.querySelector('#pli-pays [data-pli-valeur]'); if (pv) pv.textContent = pays ? (a.querySelector('.lib') || a).textContent.trim() : ''; }
    // L'adresse part de l'état affiché (et non du lien, qui peut dater d'avant la dernière synchro) : seul le filtre touché change.
    const url = new URL(location.href);
    for (const k of ['q', 'ecarte', 'ajuste', 'bienvenue', 'passe']) url.searchParams.delete(k);
    const dim = estType ? 'type' : estPays ? 'pays' : 'sujet', val = deselection ? null : new URL(a.getAttribute('href'), location.href).searchParams.get(dim);
    if (val) url.searchParams.set(dim, val); else url.searchParams.delete(dim);
    // Les onglets de vue et le formulaire des filtres gardent sujet et type tout de suite, sans attendre la synchro.
    const garder = (u) => { for (const k of ['sujet', 'type', 'pays']) { const v = url.searchParams.get(k); if (v) u.searchParams.set(k, v); else u.searchParams.delete(k); } return u; };
    for (const v of document.querySelectorAll('.vues a[href]')) { const u = garder(new URL(v.getAttribute('href'), location.href)); v.setAttribute('href', u.pathname + u.search); }
    for (const k of ['sujet', 'type', 'pays']) {
      const champ = filtres && filtres.elements.namedItem(k);
      if (champ) { const v = url.searchParams.get(k) || ''; champ.value = v; champ.disabled = !v; }
    }
    history.pushState({ agenda: true }, '', url);
    hautDeListe(zone);
    charger(url.toString(), false, { silencieux: true });
  }, true);
  // P9-07 : « Aller aux événements à plus de N h » descend à la section à chaque appui (une ancre ne marche qu'une fois).
  document.addEventListener('click', (ev) => {
    const a = ev.target.closest && ev.target.closest('a[data-aller-loin]');
    if (!a || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    const s = document.getElementById('lointains'); if (!s) return;
    ev.preventDefault();
    s.scrollIntoView({ block: 'start', behavior: reduit() || Math.abs(s.getBoundingClientRect().top) > innerHeight * 1.5 ? 'auto' : 'smooth' });
    const h = s.querySelector('h2'); if (h) { h.setAttribute('tabindex', '-1'); try { h.focus({ preventScroll: true }); } catch (e) {} }
    history.replaceState(history.state, '', location.pathname + location.search + '#lointains');
  });
  document.addEventListener('click', (ev) => {
    const a = ev.target.closest && ev.target.closest('a[data-nav-agenda]');
    if (!a || ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    ev.preventDefault();
    // Tests à l'aveugle T8 et T9 (01/12/2026) : la case des lointains restait vide pendant le chargement (« j'ai cru qu'elle ne
    // marchait pas »). La case se coche, et le lien de liste (Masqués, Enregistrés) s'allume, au moment du clic ; la réponse
    // du serveur remet ensuite l'état exact.
    let versLoin = false, depuisLien = false;
    if (a.getAttribute('role') === 'checkbox') { versLoin = a.getAttribute('aria-checked') !== 'true'; a.setAttribute('aria-checked', versLoin ? 'true' : 'false'); }
    // P3-14 : le lien du bas de liste descend jusqu'aux lointains. P4-06 : il ne coche plus la case (vue ponctuelle, loin=vue).
    else if (a.hasAttribute('data-vers-loin')) versLoin = depuisLien = true;
    else if (a.matches('.lien-ecartes, .lien-enregistres')) {
      const actif = a.getAttribute('aria-current') === 'true';
      for (const x of document.querySelectorAll('.lien-ecartes, .lien-enregistres')) x.removeAttribute('aria-current');
      if (!actif) a.setAttribute('aria-current', 'true');
    }
    // 03/12/2026 : un onglet de vue répond au clic même, sans attendre la page : il passe actif, la barre du haut part tout
    // de suite (pas après 150 ms) et le curseur dit que ça charge. La réponse du serveur remet ensuite l'état exact.
    if (a.closest('.vues')) {
      for (const x of document.querySelectorAll('.vues a[aria-current]')) x.removeAttribute('aria-current');
      a.setAttribute('aria-current', 'page');
      document.documentElement.classList.add('vue-en-cours');
      if (window.AuxChargement) window.AuxChargement.montrer();
    }
    const cmdLoin = a.closest('[data-commande-loin]');
    charger(new URL(a.getAttribute('href'), location.href).toString(), true, versLoin ? { versLoin: true, depuisLien, cmdTop: cmdLoin ? cmdLoin.getBoundingClientRect().top : null } : undefined);
  });
  // P3-07 (passe 3) : toute case à cocher de l'agenda répond à Espace (le navigateur) ET à Entrée, qui sinon envoyait le
  // formulaire sans rien cocher.
  document.addEventListener('keydown', (ev) => {
    const c = ev.target;
    if (ev.key !== 'Enter' || ev.isComposing || ev.altKey || ev.ctrlKey || ev.metaKey || !c || c.tagName !== 'INPUT' || c.type !== 'checkbox' || c.disabled) return;
    ev.preventDefault();
    c.click();
  });
  addEventListener('popstate', () => { if (location.pathname === '/agenda') charger(location.href, false); });

  // ---------- Proposition d'ajout du mot cherché (01/12/2026, demande de Nathan) ----------
  // Le serveur propose ce qu'il sait (étiquettes et intervenants des résultats) ; sinon il pose data-proposition-verifier et
  // l'on demande au lexique (sujet connu, même sans résultat) puis aux annuaires (nom exact, seulement s'il y a des résultats).
  const norm = (x) => String(x || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[’']/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
  const zoneProp = () => document.querySelector('[data-proposition-zone]');
  // D22 (tests C1, 14/12/2026) : « j'ai ajouté un sujet sans le vouloir en cliquant près du titre » (Y7). Le bouton
  // « Ajouter « terme » à mes sujets » arrive après les résultats (vérification au lexique) et pousse la liste vers le bas
  // juste sous le pointeur. Un clic dans les 700 ms qui suivent son apparition (ou un changement de son contenu) est ignoré.
  (() => {
    const z = zoneProp(); if (!z || !('MutationObserver' in window)) return;
    const marquer = () => { if (!z.hidden) z.dataset.apparu = String(Date.now()); };
    new MutationObserver(marquer).observe(z, { attributes: true, attributeFilter: ['hidden'], childList: true });
    z.addEventListener('click', (e) => {
      const b = e.target.closest && e.target.closest('button');
      if (b && e.detail > 0 && Date.now() - Number(z.dataset.apparu || 0) < 700) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);
  })();
  const jsonDe = (u) => fetch(u, { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  function poserProposition(z, genre, libelle, aucun, ajouterAuxAutres) {
    const d = z.dataset;
    const f = document.createElement('form');
    f.method = 'post'; f.action = '/api/ajuster'; f.className = 'proposition'; f.dataset.proposition = ''; f.dataset.genre = genre; f.dataset.libelle = libelle;
    const cache = (n, v) => { const i = document.createElement('input'); i.type = 'hidden'; i.name = n; i.value = v; f.appendChild(i); };
    cache('retour', location.pathname + location.search); cache(genre === 'personne' ? 'personne' : 'sujet', libelle);
    const b = document.createElement('button'); b.type = 'submit'; b.className = 'bouton discret';
    b.innerHTML = genre === 'personne' ? (d.icoPersonne || '') : (d.icoPlus || '');
    const s = document.createElement('span');
    s.textContent = genre === 'personne' ? remplir(d.tPersonne, { nom: libelle }) : remplir(d.tSujet, { terme: libelle });
    b.appendChild(s); f.appendChild(b);
    // P5-08 (passe 5) : à 0 résultat, le bouton dit ce qui se passera (le mot part aussi en recherche dans d'autres sources).
    if (aucun && d.tAilleurs) { const n = document.createElement('span'); n.className = 'proposition-note'; n.textContent = d.tAilleurs; f.appendChild(n); }
    if (ajouterAuxAutres) z.appendChild(f); else z.replaceChildren(f);
    z.hidden = false;
    if (M && !reduit()) M.anim(z, [{ opacity: 0 }, { opacity: 1 }], { d: 180 });
  }
  async function verifierProposition() {
    const z = zoneProp(), v = z && z.querySelector('[data-proposition-verifier]');
    if (!v) return;
    const terme = v.dataset.terme || '', n = norm(terme), resultats = Number(v.dataset.resultats || 0);
    const encore = () => v.isConnected;
    const enc = encodeURIComponent(terme);
    const [s, d] = await Promise.all([jsonDe('/api/lexique?genre=sujets&q=' + enc), jsonDe('/api/lexique?genre=domaines&q=' + enc)]);
    if (!encore()) return;
    if ([...(s.termes || []), ...(d.termes || [])].some((x) => norm(x.t) === n)) { poserProposition(z, 'sujet', terme, resultats === 0); return; }
    // Passe 3 (P3-10, P3-13) : « Dirringer » ou « Despret » ne proposaient pas de suivre, et rien n'était proposé à 0
    // résultat (P7, P10). Les annuaires sont interrogés même sans résultat : nom complet exact, ou nom de famille seul qui
    // ne désigne qu'une personne connue (en tête des annuaires). Sinon, le mot est proposé comme sujet.
    if (n.split(' ').length <= 4) {
      const r = await jsonDe('/api/noms?q=' + enc);
      if (!encore()) return;
      // D7 (tests C1, 14/12/2026) : « carbone » proposait de suivre une personne nommée Carbone, « cell biology » de suivre
      // « Cell Biology ». Un terme tapé tout en minuscules ne désigne une personne que si elle intervient dans l'agenda.
      const minuscules = terme === terme.toLowerCase();
      const noms = (r.noms || []).filter((x) => !/\d/.test(x.nom) && (!minuscules || x.source === 'agenda'));
      let nom = noms.find((x) => norm(x.nom) === n);
      if (!nom && n.split(' ').length === 1) {
        const memeFamille = noms.filter((x) => norm(x.nom).split(' ').pop() === n);
        const distincts = [...new Map(memeFamille.map((x) => [norm(x.nom), x])).values()];
        if (distincts.length === 1) nom = distincts[0];
        // P6-08 (passe 6) : « Lahire » proposait « Ajouter à mes sujets » (P4) : plusieurs personnes portent ce nom dans les
        // annuaires. Les trois premières de ce nom (agenda d'abord, puis annuaires rangés selon la discipline du profil) sont
        // proposées à suivre, chacune avec son bouton.
        else if (distincts.length >= 2) { distincts.slice(0, 3).forEach((x, i) => poserProposition(z, 'personne', x.nom, false, i > 0)); return; }
      }
      if (nom) { poserProposition(z, 'personne', nom.nom); return; }
    }
    // P5-08 (passe 5, 02/12/2026) : le bouton manquait pour « pigeon », « livreurs », « États-Unis », « AFDA » (0 résultat,
    // absents du lexique) et apparaissait pour « Uber » ou « EPA » : la règle tenait au lexique, que personne ne voit. Tout mot
    // qui n'est ni un lieu ni un sujet déjà suivi (le serveur ne pose pas la vérification sinon) est proposé, avec la note « on
    // le cherchera aussi ailleurs » à 0 résultat ; seule une suite sans lettre ou de moins de 3 caractères ne l'est pas.
    // Un mot à voyelle (« pigeon », « États-Unis ») ou un sigle en capitales (« AFDA ») ; pas une suite de lettres au hasard.
    const mot = terme.trim();
    if (mot.length >= 3 && (/[aeiouàâäéèêëîïôöùûü]/i.test(mot) && !/[bcdfghjklmnpqrstvwxz]{5}/i.test(mot) || /^[A-ZÀ-Ý]{2,8}$/.test(mot))) poserProposition(z, 'sujet', mot, resultats === 0);
  }
  document.addEventListener('submit', async (ev) => {
    const f = ev.target.closest && ev.target.closest('form[data-proposition]');
    if (!f) return;
    ev.preventDefault();
    const z = zoneProp(), b = f.querySelector('button');
    if (b) {
      if (b.disabled) return; b.disabled = true; b.setAttribute('aria-busy', 'true');
      // Le bouton répond au premier clic : « Un instant… » tant que l'ajout n'est pas enregistré.
      const s0 = b.querySelector('span'); if (s0 && z && z.dataset.tEnCours) { b.dataset.texte = s0.textContent; s0.textContent = z.dataset.tEnCours; }
    }
    const genre = f.dataset.genre, libelle = f.dataset.libelle;
    // P6-08 (passe 6, 02/12/2026) : « Ajouter « droit américain » à mes sujets » ne réagissait pas au premier clic et
    // disparaissait au second sans confirmation (P6) ; « Suivre Jean-François Cesaro » restait affiché (P7). La confirmation
    // attendait le rechargement de toute la liste (plusieurs secondes sur un serveur chargé), et un rechargement interrompu
    // passait pour un échec, dit seulement au lecteur d'écran. La confirmation vient désormais dès que l'ajout est
    // enregistré, la liste se met à jour derrière, et un échec se lit à l'écran.
    const confirmer = () => {
      if (!z) return null;
      const p = document.createElement('p');
      p.className = 'proposition-ok'; p.setAttribute('role', 'status'); p.tabIndex = -1;
      p.textContent = genre === 'personne' ? remplir(z.dataset.tPersonneOk, { nom: libelle }) : remplir(z.dataset.tSujetOk, { terme: libelle });
      z.replaceChildren(p); z.hidden = false;
      return p;
    };
    let r;
    try {
      r = await fetch(f.action, { method: 'POST', body: new FormData(f), credentials: 'same-origin', redirect: 'manual' });
      if (!(r.type === 'opaqueredirect' || r.ok)) throw new Error('ajout');
    } catch (e) {
      if (b) { b.disabled = false; b.removeAttribute('aria-busy'); const s0 = b.querySelector('span'); if (s0 && b.dataset.texte) s0.textContent = b.dataset.texte; }
      if (z && z.dataset.tErreur) {
        dire(z.dataset.tErreur);
        let x = z.querySelector('.proposition-erreur');
        if (!x) { x = document.createElement('p'); x.className = 'proposition-erreur'; x.setAttribute('role', 'alert'); z.appendChild(x); }
        x.textContent = z.dataset.tErreur;
      }
      return;
    }
    const p = confirmer();
    if (p) {
      if (M && !reduit()) M.anim(p, [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { d: 220 });
      focaliser(p);
    }
    // La colonne (pastilles) et la rangée du téléphone se mettent à jour sans recharger ; la confirmation reste affichée.
    try { await charger(location.href, false, { silencieux: true }); } catch (e) {}
    if (p && z && !z.contains(p)) { z.replaceChildren(p); z.hidden = false; }
  });
  verifierProposition();

  // ---------- F18 : onglets qui défilent sur téléphone, avec un fondu au bord tant qu'il reste à voir ----------
  const nav = document.querySelector('[data-vues]');
  const liste = nav && nav.querySelector('.vues');
  function majDebord() {
    if (!liste) return;
    nav.classList.toggle('deborde', liste.scrollWidth > liste.clientWidth + 1);
    nav.classList.toggle('au-bout', liste.scrollLeft + liste.clientWidth >= liste.scrollWidth - 2);
  }
  if (liste) {
    liste.addEventListener('scroll', majDebord, { passive: true });
    addEventListener('resize', majDebord);
    const actif = liste.querySelector('a[aria-current="page"]');
    if (actif && actif.offsetLeft + actif.offsetWidth > liste.clientWidth) liste.scrollLeft = actif.offsetLeft - 16;
    majDebord();
  }
})();

// Fiche compacte (30/11/2026) : une puce ouvre ou ferme son volet ; la liste peut être rechargée, d'où la délégation.
document.addEventListener('click', function (ev) {
  var b = ev.target.closest && ev.target.closest('.evt button.puce');  // 02/12/2026 : l'étiquette jaune (span) n'est pas un bouton ; le titre et « Détails » : public/interactions.js
  if (!b) return;
  var ouvrir = b.getAttribute('aria-expanded') !== 'true';
  b.setAttribute('aria-expanded', String(ouvrir));
  var poser = function () { (b.getAttribute('aria-controls') || '').split(' ').forEach(function (id) { var v = id && document.getElementById(id); if (v) v.classList.toggle('ouvert', b.getAttribute('aria-expanded') === 'true' && v.textContent.trim() !== ''); }); };  // 30/11/2026 : une rubrique vide ne s'ouvre pas (plus de bande grise vide)
  // 03/12/2026 : le détail d'une fiche de l'agenda se charge au premier dépliage (public/interactions.js, window.AuxFiche).
  var li = b.closest('.evt'), F = window.AuxFiche;
  if (ouvrir && F && F.enAttente(li)) F.charger(li).then(function (ok) { if (!ok) b.setAttribute('aria-expanded', 'false'); poser(); });
  else poser();
});

// Filtres repliés sur téléphone (30/11/2026).
document.addEventListener('click', function (ev) {
  var b = ev.target.closest && ev.target.closest('[data-filtres-bascule]');
  if (!b) return;
  var ouvrir = b.getAttribute('aria-expanded') !== 'true';
  b.setAttribute('aria-expanded', String(ouvrir));
  var barre = document.getElementById('barre-agenda'); if (barre) barre.classList.toggle('filtres-ouverts', ouvrir);
});

// Ajout d'un sujet ou d'une personne depuis l'agenda (30/11/2026, revu après les tests à l'aveugle du 01/12/2026) :
// propositions du lexique (sujets) et des annuaires (personnes), dans une liste à soi qui se vide avec le champ (la
// datalist d'avant gardait ses anciennes propositions et les montrait sur un champ vide). Une personne choisie est suivie.
(function () {
  var minuterie = null, demande = 0;
  var liste = function () { return document.querySelector('[data-ajout-propositions]'); };
  var champ = function (f) { return f && f.querySelector('input[name=sujet]'); };
  // P7-09 (passe 7, 02/12/2026) : « François Jarrige » tapé ici était ajouté comme sujet, à 0. Un texte qui a la forme
  // d'un nom de personne (deux à quatre mots qui commencent par une capitale, particules permises, sans chiffre) est
  // proposé d'abord à suivre, même si les annuaires ne le connaissent pas, et Entrée le suit.
  var ressembleNom = function (q) { return /^\p{Lu}[\p{Ll}'’-]+(?:\s+(?:(?:de|du|des|da|di|van|von|le|la|d['’])\s*)?\p{Lu}[\p{Ll}'’-]+){1,3}$/u.test(q.trim()); };
  function fermer(f) {
    var ul = liste(); if (ul) { ul.hidden = true; ul.textContent = ''; }
    var i = champ(f || document.querySelector('[data-ajout-sujet]')); if (i) { i.setAttribute('aria-expanded', 'false'); i.removeAttribute('aria-activedescendant'); }
  }
  function choisir(f, valeur, personne) {
    var i = champ(f), p = f.querySelector('[data-ajout-personne]');
    i.value = valeur;
    if (p) { p.value = personne ? valeur : ''; p.disabled = !personne; }
    fermer(f);
    if (f.requestSubmit) f.requestSubmit(); else f.submit();
  }
  function option(ul, texte, f, valeur, personne, n) {
    var li = document.createElement('li'); li.setAttribute('role', 'option'); li.id = 'ajout-prop-' + n; li.tabIndex = -1;
    li.textContent = texte; li.dataset.valeur = valeur; if (personne) li.dataset.personne = '1';
    li.addEventListener('pointerdown', function (e) { e.preventDefault(); });
    li.addEventListener('click', function () { choisir(f, valeur, personne); });
    ul.appendChild(li);
  }
  function titre(ul, texte) { var li = document.createElement('li'); li.className = 'ajout-groupe'; li.setAttribute('role', 'presentation'); li.textContent = texte; ul.appendChild(li); }
  document.addEventListener('input', function (ev) {
    var i = ev.target;
    if (!i.closest || !i.closest('[data-ajout-sujet]') || i.name !== 'sujet') return;
    var f = i.closest('form'), p = f.querySelector('[data-ajout-personne]');
    if (p) { p.value = ''; p.disabled = true; }
    var q = i.value.trim();
    clearTimeout(minuterie);
    if (q.length < 2) { demande++; fermer(f); return; }
    var n = ++demande;
    minuterie = setTimeout(function () {
      var enc = encodeURIComponent(q);
      Promise.all([
        fetch('/api/lexique?genre=sujets&q=' + enc, { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : { termes: [] }; }).catch(function () { return { termes: [] }; }),
        fetch('/api/noms?q=' + enc, { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : { noms: [] }; }).catch(function () { return { noms: [] }; }),
      ]).then(function (rep) {
        if (n !== demande || i.value.trim() !== q) return;   // le champ a changé (ou a été vidé) entre-temps
        var ul = liste(); if (!ul) return;
        ul.textContent = '';
        var termes = (rep[0].termes || []).slice(0, 6), k = 0;
        // Seulement des noms de personnes (prénom et nom, sans chiffre) : pas « 75 - Paris (France). Centre de… ».
        var noms = (rep[1].noms || []).filter(function (x) { var n = String(x.nom || ''); return n.length <= 50 && !/\d/.test(n) && n.trim().split(/\s+/).length >= 2 && n.trim().split(/\s+/).length <= 5; }).slice(0, 5);
        var exact = termes.some(function (x) { return String(x.t).toLowerCase() === q.toLowerCase(); });
        var nomTape = ressembleNom(q) && !exact && !noms.some(function (x) { return String(x.nom).toLowerCase() === q.toLowerCase(); });
        f.dataset.nomTape = nomTape || (ressembleNom(q) && !exact) ? q : '';
        var suivre = function (x) { return (ul.dataset.tSuivre || '{nom}').split('{nom}').join(x); };
        var personnes = function () { if (noms.length || nomTape) { titre(ul, ul.dataset.tPersonnes || ''); if (nomTape) option(ul, suivre(q), f, q, true, k++); noms.forEach(function (x) { option(ul, suivre(x.nom + (x.precision ? ', ' + x.precision : '')), f, x.nom, true, k++); }); } };
        // P9-09 : ouvert depuis « Suivre une personne », le champ ne propose que des personnes, et toujours le nom tapé.
        if (f.dataset.depuis === 'personne') { nomTape = !noms.some(function (x) { return String(x.nom).toLowerCase() === q.toLowerCase(); }); f.dataset.nomTape = q; personnes(); }
        else {
          if (ressembleNom(q) && !exact) personnes();
          if (termes.length) { titre(ul, ul.dataset.tSujets || ''); termes.forEach(function (x) { option(ul, x.t, f, x.t, false, k++); }); }
          if (!(ressembleNom(q) && !exact)) personnes();
        }
        ul.hidden = k === 0; i.setAttribute('aria-expanded', String(k > 0));
      });
    }, 200);
  });
  // Flèches, Entrée et Échap dans la liste ; un clic ailleurs la ferme.
  document.addEventListener('keydown', function (ev) {
    var i = ev.target;
    if (!i.closest || !i.closest('[data-ajout-sujet]') || i.name !== 'sujet') return;
    var ul = liste(); if (!ul || ul.hidden) return;
    var opts = [].slice.call(ul.querySelectorAll('[role=option]')), cur = opts.findIndex(function (o) { return o.getAttribute('aria-selected') === 'true'; });
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      var k = ev.key === 'ArrowDown' ? Math.min(opts.length - 1, cur + 1) : Math.max(0, cur - 1);
      opts.forEach(function (o, x) { o.setAttribute('aria-selected', String(x === k)); });
      i.setAttribute('aria-activedescendant', opts[k].id); opts[k].scrollIntoView({ block: 'nearest' });
    } else if (ev.key === 'Enter' && cur >= 0) { ev.preventDefault(); choisir(i.closest('form'), opts[cur].dataset.valeur, !!opts[cur].dataset.personne); }
    else if (ev.key === 'Escape') { fermer(i.closest('form')); }
  });
  document.addEventListener('click', function (ev) {
    if (ev.target.closest && (ev.target.closest('[data-ajout-sujet]') || ev.target.closest('[data-ajout-propositions]'))) return;
    var ul = liste(); if (ul && !ul.hidden) fermer();
  });
})();

// Mail de la semaine expliqué sur l'agenda : la croix le range pour de bon (sur cet appareil).
document.addEventListener('click', function (ev) {
  var b = ev.target.closest && ev.target.closest('[data-fermer-mail]');
  if (!b) return;
  var a = b.closest('[data-mail-semaine]'); if (a) a.hidden = true;
  try { localStorage.setItem('aux-aguets-mail-vu', '1'); } catch (e) {}
});

// « Ajouter à mon agenda » : un seul menu ouvert à la fois, refermé par un clic ailleurs, Échap ou un choix.
document.addEventListener('click', function (ev) {
  var dans = ev.target.closest && ev.target.closest('.ajout-evt');
  document.querySelectorAll('.ajout-evt[open]').forEach(function (d) {
    if (d !== dans || (ev.target.closest && ev.target.closest('.ajout-evt-menu a'))) d.open = false;
  });
});
document.addEventListener('keydown', function (ev) {
  if (ev.key !== 'Escape') return;
  document.querySelectorAll('.ajout-evt[open]').forEach(function (d) { d.open = false; var s = d.querySelector('summary'); if (s) s.focus(); });
});
// Passe 3 à l'aveugle (P3-19, P3-23) : le déclencheur du menu est annoncé comme un bouton ouvert ou fermé ; et le menu ne
// s'ouvre plus par-dessus l'invitation à abonner son calendrier posée juste sous la fiche : elle se replie le temps du menu.
document.addEventListener('toggle', function (ev) {
  var d = ev.target;
  if (!d || !d.matches || !d.matches('details.ajout-evt')) return;
  var s = d.querySelector('summary'); if (s) s.setAttribute('aria-expanded', String(d.open));
  // P9-11 (passe 9) : le menu s'ouvrait sous le bas de l'écran (P2) ; il s'ouvre vers le haut quand la place manque dessous.
  d.classList.remove('vers-haut');
  var m = d.open && d.querySelector('.ajout-evt-menu');
  if (m) { var r = m.getBoundingClientRect(); if (r.bottom > innerHeight - 8 && r.height + 12 < d.getBoundingClientRect().top) d.classList.add('vers-haut'); }
  // Lot des micro-interactions : le menu peut venir de l'icône de la tête de fiche, hors du formulaire des avis.
  // P9-11 : l'invitation n'est plus sous la fiche mais en bas de l'écran ; tout menu ouvert la range le temps du choix.
  var inv = document.querySelector('[data-invite-cal]');
  if (!inv) return;
  if (d.open && !inv.hidden) { inv.hidden = true; inv.dataset.replie = '1'; }
  else if (!d.open && inv.dataset.replie) { delete inv.dataset.replie; inv.hidden = false; }
}, true);

// Menu « Ajouter à mon calendrier » au clavier (tests à l'aveugle du 01/12/2026, T5) : les flèches parcourent les choix,
// et après un choix le focus revient sur le bouton du menu (il repartait en haut de la page).
document.addEventListener('keydown', function (ev) {
  if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
  var d = ev.target.closest && ev.target.closest('.ajout-evt[open]');
  if (!d) return;
  var liens = [].slice.call(d.querySelectorAll('.ajout-evt-menu a')), i = liens.indexOf(document.activeElement);
  if (!liens.length) return;
  ev.preventDefault();
  var k = i < 0 ? (ev.key === 'ArrowDown' ? 0 : liens.length - 1) : (i + (ev.key === 'ArrowDown' ? 1 : -1) + liens.length) % liens.length;
  liens[k].focus();
});
document.addEventListener('click', function (ev) {
  var a = ev.target.closest && ev.target.closest('.ajout-evt-menu a');
  if (!a) return;
  var d = a.closest('.ajout-evt'), s = d && d.querySelector('summary');
  if (s) setTimeout(function () { s.focus({ preventScroll: true }); }, 0);
});

// Rangée des sujets sur téléphone (T4) : un fondu au bord droit dit qu'elle défile, tant qu'il reste à voir.
(function () {
  document.querySelectorAll('.sujets-rangee, .types-rangee').forEach(function (r) {
    var ul = r.querySelector('ul'); if (!ul) return;
    var maj = function () { r.classList.toggle('deborde', ul.scrollWidth > ul.clientWidth + 1 && ul.scrollLeft + ul.clientWidth < ul.scrollWidth - 2); };
    ul.addEventListener('scroll', maj, { passive: true }); addEventListener('resize', maj);
    // P4-18 (passe 4, 02/12/2026) : mesuré aussi une fois la police chargée (la rangée s'allonge alors), sinon l'indice manquait.
    addEventListener('load', maj); if (document.fonts && document.fonts.ready) document.fonts.ready.then(maj);
    new MutationObserver(maj).observe(ul, { childList: true, subtree: true }); maj();
  });
})();

// Passe 3 à l'aveugle (P3-19, clavier) : une trentaine de Tab avant le premier événement, la rangée des sujets parcourue
// pastille par pastille. Chaque rangée (sujets, types) n'est plus qu'un arrêt au Tab, sur la pastille choisie ; les flèches,
// Début et Fin passent d'une pastille à l'autre, Entrée choisit. La rangée peut être rechargée : on repose l'arrêt après.
// Même chose pour les listes de sujets et de types de la colonne et pour les jours de son petit calendrier.
(function () {
  var GROUPES = '.sujets-rangee ul, .types-rangee ul, #panneau .filtres-liste, [data-mini-mois]';
  var cibles = function (g) { return [].slice.call(g.querySelectorAll(g.matches('[data-mini-mois]') ? 'td > button' : 'a')); };
  // P4-12 (passe 4, 02/12/2026) : rien n'annonçait que ces rangées se parcourent aux flèches ; chaque pastille est décrite par
  // la consigne (#consigne-fleches, posée par la page de l'agenda).
  var consigne = document.getElementById('consigne-fleches');
  function poser(ul) {
    var liens = cibles(ul);
    if (!liens.length) return;
    if (consigne) liens.forEach(function (a) { if (a.getAttribute('aria-describedby') !== 'consigne-fleches') a.setAttribute('aria-describedby', 'consigne-fleches'); });
    var actif = liens.filter(function (a) { return a.getAttribute('aria-current') === 'true' || a.getAttribute('aria-current') === 'date'; })[0] || liens[0];
    if (liens.indexOf(document.activeElement) >= 0) actif = document.activeElement;
    liens.forEach(function (a) { var v = a === actif ? 0 : -1; if (a.tabIndex !== v) a.tabIndex = v; });
  }
  document.querySelectorAll(GROUPES).forEach(function (ul) {
    poser(ul);
    new MutationObserver(function () { poser(ul); }).observe(ul, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-current'] });
  });
  document.addEventListener('keydown', function (ev) {
    var a = ev.target.closest && ev.target.closest('.sujets-rangee a, .types-rangee a, #panneau .filtres-liste a, [data-mini-mois] td > button');
    if (!a || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    var liens = cibles(a.closest(GROUPES)), i = liens.indexOf(a), k = null;
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') k = Math.min(liens.length - 1, i + 1);
    else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') k = Math.max(0, i - 1);
    else if (ev.key === 'Home') k = 0;
    else if (ev.key === 'End') k = liens.length - 1;
    if (k === null) return;
    ev.preventDefault();
    liens.forEach(function (x) { x.tabIndex = -1; });
    liens[k].tabIndex = 0; liens[k].focus(); liens[k].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
})();

// P5-15 (passe 5) : le bandeau « Recherche en cours sur le web » se referme ; il ne revient que si les thèmes cherchés changent.
document.addEventListener('click', function (e) {
  var b = e.target.closest && e.target.closest('[data-fermer-bandeau]');
  if (!b) return;
  var p = b.closest('[data-bandeau-recherche]');
  if (!p) return;
  document.cookie = 'aa_bandeau_recherche=' + encodeURIComponent(p.getAttribute('data-bandeau-recherche')) + '; path=/; max-age=2592000; samesite=lax';
  p.remove();
});

// P7-09 : Entrée sans proposition choisie sur un texte en forme de nom : la personne est suivie (pas ajoutée comme sujet).
document.addEventListener('submit', function (ev) {
  var f = ev.target;
  if (!f.matches || !f.matches('[data-ajout-sujet]')) return;
  var i = f.querySelector('input[name=sujet]'), p = f.querySelector('[data-ajout-personne]');
  if (!i || !p || !p.disabled) return;
  // P9-09 : depuis « Suivre une personne », Entrée suit toujours le nom tapé, même avant l'arrivée des propositions.
  if (f.dataset.depuis === 'personne' && i.value.trim()) { p.value = i.value.trim(); p.disabled = false; return; }
  if (f.dataset.nomTape && f.dataset.nomTape === i.value.trim()) { p.value = i.value.trim(); p.disabled = false; }
}, true);
