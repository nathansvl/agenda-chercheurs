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
  // Passe 3 (P3-26) : « Lien copié » s'affiche aussi sur le bouton lui-même, là où l'on regarde, pendant 3 s.
  const libelle = b.querySelector('[data-libelle]');
  try {
    await navigator.clipboard.writeText(b.dataset.url); copie = true; dire(b.dataset.copie);
    if (libelle) {
      if (!libelle.dataset.texte) { libelle.dataset.texte = libelle.textContent; b.style.minInlineSize = b.offsetWidth + 'px'; }
      libelle.textContent = b.dataset.copie;
      clearTimeout(libelle.minuteur);
      libelle.minuteur = setTimeout(() => { libelle.textContent = libelle.dataset.texte; }, 3000);
    }
  } catch (e) {}
  if (navigator.share) {
    try { await navigator.share({ title: b.dataset.titre, text: b.dataset.texte, url: b.dataset.url }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  if (!copie) dire((b.dataset.copierManuel || '') + ' ' + b.dataset.url, true);
});

// Passe 3 (P3-26) : « Par mail » ne produisait rien de visible sans logiciel de mail. Le lien mailto part comme avant ; le
// message (objet et texte) est aussi copié, et si la page n'a pas perdu la main dans la seconde et demie (aucune fenêtre de
// mail ouverte), une phrase dit qu'il est copié et qu'on peut le coller dans un mail.
document.addEventListener('click', (ev) => {
  const a = ev.target.closest && ev.target.closest('[data-partage-mail]');
  if (!a || ev.button !== 0) return;
  const etat = document.querySelector('[data-partage-etat]');
  const texte = (a.dataset.objet ? a.dataset.objet + String.fromCharCode(10, 10) : '') + (a.dataset.texte || '');
  let parti = false;
  const vu = () => { parti = true; };
  addEventListener('blur', vu, { once: true });
  document.addEventListener('visibilitychange', vu, { once: true });
  addEventListener('pagehide', vu, { once: true });
  const copie = navigator.clipboard ? navigator.clipboard.writeText(texte).then(() => true, () => false) : Promise.resolve(false);
  setTimeout(async () => {
    removeEventListener('blur', vu); document.removeEventListener('visibilitychange', vu); removeEventListener('pagehide', vu);
    if (parti || !etat) return;
    etat.textContent = (await copie) ? (a.dataset.repli || '') : (a.dataset.texte || '');
  }, 1500);
});
