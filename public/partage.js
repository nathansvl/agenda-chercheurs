// Recommander le site : menu de partage du téléphone s'il existe, sinon copie du lien, avec un retour visible.
// Toujours le lien de l'accueil, jamais un lien personnel.
// Tests à l'aveugle du 01/12/2026 (T4, T5) : sur un téléphone où le menu de partage ne s'ouvre pas, ou quand la copie est
// refusée, rien ne se voyait. Le lien est désormais toujours copié d'abord (« Lien copié »), puis le menu de partage
// s'ouvre s'il existe ; si la copie est impossible, l'adresse s'affiche avec la consigne de la copier.
document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-partage]');
  if (!b) return;
  const etat = document.querySelector('[data-partage-etat]');
  const dire = (texte, garder) => { if (!etat) return; etat.textContent = texte; clearTimeout(dire.minuteur); if (!garder) dire.minuteur = setTimeout(() => { etat.textContent = ''; }, 5000); };
  let copie = false;
  try { await navigator.clipboard.writeText(b.dataset.url); copie = true; dire(b.dataset.copie); } catch (e) {}
  if (navigator.share) {
    try { await navigator.share({ title: b.dataset.titre, text: b.dataset.texte, url: b.dataset.url }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  if (!copie) dire((b.dataset.copierManuel || '') + ' ' + b.dataset.url, true);
});
