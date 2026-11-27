// Bascule clair / sombre (bouton de l'en-tête) ; sans choix, l'outil suit le réglage de l'appareil.
// Le nom du bouton dit ce qu'il fera (« Passer en mode sombre »), l'icône montre le mode visé (lune ou soleil).
(() => {
  const b = document.querySelector('[data-theme-bouton]');
  if (!b) return;
  // A40 : sans JavaScript le bouton ne servirait à rien ; il n'apparaît qu'ici.
  b.hidden = false;
  const racine = document.documentElement;
  const sombre = () => racine.dataset.theme ? racine.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  const peindre = () => {
    const s = sombre();
    const nom = s ? b.dataset.versClair : b.dataset.versSombre;
    b.setAttribute('aria-label', nom); b.title = nom;
    b.dataset.etat = s ? 'sombre' : 'clair';
  };
  b.addEventListener('click', () => {
    const vers = sombre() ? 'light' : 'dark';
    const changer = () => {
      racine.dataset.theme = vers;
      try { localStorage.setItem('theme', vers); } catch (e) {}
      peindre();
    };
    // MO11 : la nouvelle teinte se pose en fondu sur l'ancienne, page entière dans la même image, sans rien déplacer.
    // Gardé en mouvement réduit (un fondu de 350 ms est plus doux qu'une bascule sèche) ; bascule nette sans View Transitions.
    if (document.startViewTransition) document.startViewTransition(changer); else changer();
    document.dispatchEvent(new CustomEvent('theme', { detail: vers }));
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', peindre);
  peindre();
})();

// Menu des langues : se ferme à Échap (où que soit le focus), au clic ailleurs, ou quand le focus en sort (A16).
(() => {
  const m = document.querySelector('details.langues');
  if (!m) return;
  document.addEventListener('click', ev => { if (m.open && !m.contains(ev.target)) m.open = false; });
  document.addEventListener('keydown', ev => {
    if (ev.key !== 'Escape' || !m.open) return;
    const dedans = m.contains(document.activeElement);
    m.open = false;
    if (dedans) m.querySelector('summary').focus();
  });
  m.addEventListener('focusout', ev => { if (m.open && ev.relatedTarget && !m.contains(ev.relatedTarget)) m.open = false; });
})();
