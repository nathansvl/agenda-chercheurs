// Recommander le site : menu de partage du téléphone s'il existe, sinon copie du lien, avec un retour visible.
// Toujours le lien de l'accueil, jamais un lien personnel.
document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-partage]');
  if (!b) return;
  const etat = document.querySelector('[data-partage-etat]');
  const dire = (texte) => { if (!etat) return; etat.textContent = texte; clearTimeout(dire.minuteur); dire.minuteur = setTimeout(() => { etat.textContent = ''; }, 4000); };
  const donnees = { title: b.dataset.titre, text: b.dataset.texte, url: b.dataset.url };
  if (navigator.share) {
    try { await navigator.share(donnees); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(b.dataset.url);
    dire(b.dataset.copie);
  } catch { if (etat) etat.textContent = b.dataset.url; }
});
