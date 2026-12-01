// Installation de l'application (30/11/2026) : enregistre le service worker (public/sw.js), lui confie la page hors ligne,
// puis, à la fin de l'accueil (/agenda?bienvenue), propose discrètement d'installer Aux aguets sur tous les mobiles :
// - Android et navigateurs Chromium : bouton « Installer » (événement beforeinstallprompt) ;
// - iPhone et iPad (Safari et autres navigateurs iOS) : mode d'emploi Partager puis « Sur l'écran d'accueil » ;
// - Firefox Android, Samsung Internet et autres navigateurs Android sans cet événement : mode d'emploi par le menu.
// Rien si l'application est déjà installée, dans une appli tierce (navigateur intégré d'Instagram, Facebook...), ni après un refus.
(() => {
  if (window.__aaInstaller) return;
  window.__aaInstaller = 1;
  const script = document.currentScript;
  const REFUS = 'aux-aguets-installer-refus';
  const lire = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const ecrire = k => { try { localStorage.setItem(k, '1'); } catch (e) {} };

  /* ---------- Service worker : réseau d'abord, aucune page mise en cache ---------- */
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(() => navigator.serviceWorker.ready).then(reg => {
      const d = script ? script.dataset : {};
      if (reg.active && d.horsLigneTitre) {
        reg.active.postMessage({ type: 'hors-ligne', lang: document.documentElement.lang, titre: d.horsLigneTitre, texte: d.horsLigneTexte, bouton: d.horsLigneBouton });
      }
    }).catch(() => {});
  }

  /* ---------- Invitation à installer ---------- */
  const boite = document.querySelector('[data-installer]');
  if (!boite) return;
  const mm = q => window.matchMedia && matchMedia(q).matches;
  const installee = mm('(display-mode: standalone)') || mm('(display-mode: fullscreen)') || mm('(display-mode: minimal-ui)') || navigator.standalone === true;
  // P3-23 (passe 3) : proposée une seule fois sur cet appareil, et jamais par-dessus un autre message en tête de l'agenda.
  const VUE = 'aux-aguets-installer-vu';
  // Choix de Nathan (30/11) : à la fin de l'accueil (agenda?bienvenue), l'invitation passe quand même.
  const autreEncart = () => !/[?&]bienvenue/.test(location.search) && [...document.querySelectorAll('#contenu .message, #contenu .invite-cal')].some(x => x.getClientRects().length && !x.closest('#resultats'));
  if (installee || lire(REFUS) || lire(VUE)) return;

  const ua = navigator.userAgent || '';
  // iPadOS se présente comme un Mac : on le reconnaît à l'écran tactile.
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua);
  // Navigateurs intégrés aux applis : ils ne savent pas installer (sur iOS, ils n'annoncent pas « Safari/ »).
  const integre = (ios && !/Safari\//.test(ua)) || (android && /; wv\)/.test(ua)) || /FBAN|FBAV|FB_IAB|Instagram|LinkedInApp|Line\//.test(ua);
  if (integre) return;

  let invite = null, pret = false, affiche = false, attente = null;

  // Pose le mode voulu ; l'entrée n'est jouée qu'à la première apparition (un passage du menu au bouton se fait sur place).
  function montrer(mode) {
    clearTimeout(attente);
    if (!affiche && autreEncart()) return;
    for (const el of boite.querySelectorAll('[data-mode]')) el.hidden = el.dataset.mode !== mode;
    if (affiche) return;
    affiche = true;
    ecrire(VUE);
    boite.hidden = false;
    const M = window.AuxMouvement;
    if (M) M.anim(boite, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { d: 400 });
  }
  function cacher(refus) {
    if (refus) ecrire(REFUS);
    const fin = () => { boite.hidden = true; };
    const M = window.AuxMouvement;
    const a = M && !boite.hidden ? M.anim(boite, [{ opacity: 1 }, { opacity: 0 }], { d: 250 }) : null;
    if (a) a.onfinish = fin; else fin();
  }
  function choisir() {
    if (invite) return montrer('bouton');
    if (ios) return montrer('ios');
    // Android : Chrome, Edge, Opera et Brave envoient l'événement peu après le chargement ; sans lui, le menu du navigateur.
    if (android) attente = setTimeout(() => montrer(invite ? 'bouton' : 'menu'), 2500);
    // Ordinateur : seulement si le navigateur sait installer (événement reçu plus tard).
  }

  addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    invite = e;
    if (pret) montrer('bouton');
  });
  addEventListener('appinstalled', () => { invite = null; cacher(true); });

  boite.addEventListener('click', async ev => {
    if (ev.target.closest('[data-installer-fermer]')) return cacher(true);
    if (!ev.target.closest('[data-installer-ok]') || !invite) return;
    const e = invite; invite = null;
    try {
      await e.prompt();
      await e.userChoice;
      // Installée ou refusée dans la fenêtre du navigateur : on ne repropose pas.
      cacher(true);
    } catch (x) { montrer(ios ? 'ios' : 'menu'); }
  });

  // On attend la fin de l'écran d'analyse (classe posée par agenda.astro) pour ne rien montrer par-dessous.
  const racine = document.documentElement;
  function quandPret() {
    if (pret) return;
    pret = true;
    setTimeout(choisir, 600);
  }
  if (!racine.classList.contains('analyse-en-cours')) quandPret();
  else {
    const obs = new MutationObserver(() => { if (!racine.classList.contains('analyse-en-cours')) { obs.disconnect(); quandPret(); } });
    obs.observe(racine, { attributes: true, attributeFilter: ['class'] });
  }
})();
