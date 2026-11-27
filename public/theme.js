// Bascule clair / sombre à la main ; sans choix, l'outil suit le réglage de l'appareil.
(() => {
  const b = document.querySelector('[data-theme-bouton]');
  if (!b) return;
  const racine = document.documentElement;
  const sombre = () => racine.dataset.theme ? racine.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  const peindre = () => { const s = sombre(); b.textContent = s ? b.dataset.clair : b.dataset.sombre; b.setAttribute('aria-pressed', String(s)); };
  b.addEventListener('click', () => {
    const vers = sombre() ? 'light' : 'dark';
    racine.dataset.theme = vers;
    try { localStorage.setItem('theme', vers); } catch (e) {}
    peindre();
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', peindre);
  peindre();
})();
