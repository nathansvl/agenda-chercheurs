// Partager l'agenda : menu de partage du téléphone s'il existe, sinon copie du lien. Toujours le lien de l'accueil, jamais un lien personnel.
document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-partage]');
  if (!b) return;
  const etat = document.querySelector('[data-partage-etat]');
  const donnees = { title: b.dataset.titre, text: b.dataset.texte, url: b.dataset.url };
  if (navigator.share) {
    try { await navigator.share(donnees); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(b.dataset.url);
    const avant = b.textContent; b.textContent = b.dataset.copie;
    if (etat) etat.textContent = b.dataset.copie;
    setTimeout(() => { b.textContent = avant; }, 2500);
  } catch { if (etat) { etat.classList.remove('sr'); etat.textContent = b.dataset.url; } }
});
