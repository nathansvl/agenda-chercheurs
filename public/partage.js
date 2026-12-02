// Recommander le site : menu de partage du téléphone s'il existe, sinon copie du lien, avec un retour visible.
// Toujours le lien de l'accueil, jamais un lien personnel.
// Tests à l'aveugle du 01/12/2026 (T4, T5) : sur un téléphone où le menu de partage ne s'ouvre pas, ou quand la copie est
// refusée, rien ne se voyait. Le lien est désormais toujours copié d'abord (« Lien copié »), puis le menu de partage
// s'ouvre s'il existe ; si la copie est impossible, l'adresse s'affiche avec la consigne de la copier.
// P4-13 (passe 4, 02/12/2026) : « Partager le lien » affichait « Copie ce lien » sans rien copier (P5) : l'API presse-papiers
// était refusée (page sans focus, permission, navigateur ancien) et aucun repli n'était tenté. Repli par un champ sélectionné
// et execCommand('copy') ; le menu de partage natif ne s'ouvre que sur un écran tactile (sur ordinateur, Windows ouvrait une
// fenêtre de partage système inattendue) ; jamais de consigne « Ctrl+C » sur un écran tactile.
const tactile = () => matchMedia('(pointer: coarse)').matches;
async function copierTexte(texte) {
  try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(texte); return true; } } catch (e) {}
  const champ = document.createElement('textarea');
  champ.value = texte; champ.setAttribute('readonly', ''); champ.style.cssText = 'position:fixed;inset-block-start:0;inset-inline-start:0;opacity:0;pointer-events:none;';
  const avant = document.activeElement;
  document.body.appendChild(champ); champ.select(); champ.setSelectionRange(0, texte.length);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (e) {}
  champ.remove();
  if (avant && avant.focus) avant.focus({ preventScroll: true });
  return ok;
}
window.AuxCopier = copierTexte;
document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-partage]');
  if (!b) return;
  const etat = document.querySelector('[data-partage-etat]');
  const dire = (texte, garder) => { if (!etat) return; etat.textContent = texte; clearTimeout(dire.minuteur); if (!garder) dire.minuteur = setTimeout(() => { etat.textContent = ''; }, 5000); };
  let copie = false;
  // Passe 3 (P3-26) : « Lien copié » s'affiche aussi sur le bouton lui-même, là où l'on regarde, pendant 3 s.
  const libelle = b.querySelector('[data-libelle]');
  copie = await copierTexte(b.dataset.url);
  if (copie) {
    dire(b.dataset.copie);
    if (libelle) {
      if (!libelle.dataset.texte) { libelle.dataset.texte = libelle.textContent; b.style.minInlineSize = b.offsetWidth + 'px'; }
      libelle.textContent = b.dataset.copie;
      clearTimeout(libelle.minuteur);
      libelle.minuteur = setTimeout(() => { libelle.textContent = libelle.dataset.texte; }, 3000);
    }
  }
  if (navigator.share && tactile()) {
    try { await navigator.share({ title: b.dataset.titre, text: b.dataset.texte, url: b.dataset.url }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  if (!copie) dire(((tactile() ? b.dataset.copierTactile : b.dataset.copierManuel) || b.dataset.copierManuel || '') + ' ' + b.dataset.url, true);
});

// Passe 3 (P3-26) : « Par mail » ne produisait rien de visible sans logiciel de mail. Le lien mailto part comme avant ; le
// message (objet et texte) est aussi copié, et si la page n'a pas perdu la main dans la seconde et demie (aucune fenêtre de
// mail ouverte), une phrase dit qu'il est copié et qu'on peut le coller dans un mail.
// P4-13 (passe 4, 02/12/2026) : sur téléphone ou sans messagerie, seul un texte apparaissait (« je ne sais pas si un mail est
// parti ni à qui », P4, P10). Avant d'ouvrir le logiciel de mail, une phrase dit ce qui va se passer (« rien n'est envoyé
// sans toi ») ; le lien mailto part 0,7 s plus tard, et le repli (message copié, ou à copier) le dit clairement.
document.addEventListener('click', (ev) => {
  const a = ev.target.closest && ev.target.closest('[data-partage-mail]');
  if (!a || ev.button !== 0 || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
  ev.preventDefault();
  const etat = document.querySelector('[data-partage-etat]');
  const texte = (a.dataset.objet ? a.dataset.objet + String.fromCharCode(10, 10) : '') + (a.dataset.texte || '');
  if (etat) { etat.textContent = ''; setTimeout(() => { etat.textContent = a.dataset.avant || ''; }, 30); }
  const copie = copierTexte(texte);
  setTimeout(() => {
    let parti = false;
    const vu = () => { parti = true; };
    addEventListener('blur', vu, { once: true });
    document.addEventListener('visibilitychange', vu, { once: true });
    addEventListener('pagehide', vu, { once: true });
    location.href = a.href;
    setTimeout(async () => {
      removeEventListener('blur', vu); document.removeEventListener('visibilitychange', vu); removeEventListener('pagehide', vu);
      if (parti || !etat) return;
      etat.textContent = (await copie) ? (a.dataset.repli || '') : (a.dataset.repliTexte || '') + ' ' + (a.dataset.texte || '');
    }, 1800);
  }, 700);
});

// P5-07 (passe 5, 02/12/2026) : l'adresse du collègue, tapée dans le pied de page, complète les trois liens (Gmail, Outlook
// sur le web, logiciel de mail). Elle ne quitte pas la page et n'est enregistrée nulle part.
document.addEventListener('input', (ev) => {
  const champ = ev.target.closest && ev.target.closest('[data-recommander-a]');
  if (!champ) return;
  const a = champ.value.trim();
  const boite = champ.closest('.recommander-corps');
  if (!boite) return;
  boite.querySelectorAll('[data-recommander-lien]').forEach((l) => {
    const genre = l.dataset.recommanderLien;
    if (genre === 'mailto') { l.href = 'mailto:' + encodeURIComponent(a).replace(/%40/g, '@') + l.href.slice(l.href.indexOf('?')); return; }
    const u = new URL(l.href);
    if (a) u.searchParams.set('to', a); else u.searchParams.delete('to');
    l.href = u.toString();
  });
});
// P8-17 et P9-15 (passes 8 et 9, 03/12/2026) : « Recommander Aux aguets » de la colonne descend au pied de page, ouvre
// « Par mail » et met le focus sur le titre, à chaque appui (une ancre ne marche qu'une fois).
document.addEventListener('click', function (ev) {
  var a = ev.target.closest && ev.target.closest('a[data-vers-recommander]');
  if (!a || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
  var cible = document.getElementById('recommander'); if (!cible) return;
  ev.preventDefault();
  var d = document.getElementById('recommander-mail'); if (d) d.open = true;
  var tiroir = a.closest('dialog[open]'); if (tiroir && tiroir.close) tiroir.close();
  cible.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  try { cible.focus({ preventScroll: true }); } catch (e) {}
});
