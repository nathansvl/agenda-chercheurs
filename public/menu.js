// Un seul panneau, deux présentations (30/11/2026, choix L2 et L5 à L7 de Nathan) : colonne de gauche à partir de 1100 px,
// tiroir sous 1100 px. Le tiroir est un <dialog> modal (le reste de la page devient inerte, le focus y reste piégé) ; il
// glisse en 240 ms (cubic-bezier(.3,0,.2,1), transform seul), rien ne glisse si l'appareil demande moins d'animations.
// Il se ferme par Échap, le voile, la croix ou « Voir les N événements », et le focus revient au bouton « Menu ».
(() => {
  const panneau = document.getElementById('panneau');
  const tiroir = document.getElementById('tiroir');
  const bouton = document.querySelector('[data-menu]');
  // AFF01 (revue du 14/12/2026) : le bouton est visible dès le rendu ; sans tiroir utilisable, il se retire.
  if (!panneau || !tiroir || !bouton || typeof tiroir.showModal !== 'function') { if (bouton) bouton.hidden = true; return; }
  const appli = panneau.parentNode, ancre = panneau.nextElementSibling;
  const titre = panneau.querySelector('.panneau-titre');
  const large = matchMedia('(min-width: 1100px)');
  const reduit = matchMedia('(prefers-reduced-motion: reduce)');
  bouton.hidden = false;

  // AFF18 (revue du 14/12/2026) : sous 1100 px, la langue et le thème quittaient l'en-tête (relégués au bas du tiroir) alors
  // que les autres pages les gardent à droite du logo. Ils y restent aussi sur les pages de l'application.
  const outils = panneau.querySelector('.panneau-outils'), bandeau = document.querySelector('.bandeau-appli');
  const outilsParent = outils && outils.parentNode, outilsSuivant = outils && outils.nextSibling;
  function placerOutils() {
    if (!outils || !bandeau) return;
    if (large.matches) { if (outils.parentNode !== outilsParent) outilsParent.insertBefore(outils, outilsSuivant); }
    else if (outils.parentNode !== bandeau) bandeau.appendChild(outils);
  }
  function placer() {
    placerOutils();
    if (large.matches) {
      if (tiroir.open) { tiroir.classList.remove('ouvert'); tiroir.close(); bouton.setAttribute('aria-expanded', 'false'); }
      if (panneau.parentNode !== appli) appli.insertBefore(panneau, ancre);
    } else if (panneau.parentNode !== tiroir) tiroir.appendChild(panneau);
  }
  function ouvrir() {
    if (tiroir.open || large.matches) return;
    placer();
    tiroir.showModal();
    bouton.setAttribute('aria-expanded', 'true');
    if (titre) titre.focus({ preventScroll: true });
    if (reduit.matches) { tiroir.classList.add('ouvert'); return; }
    // Deux images : le tiroir part bien de sa position fermée avant de glisser.
    requestAnimationFrame(() => requestAnimationFrame(() => tiroir.classList.add('ouvert')));
  }
  function fermer() {
    if (!tiroir.open) return;
    bouton.setAttribute('aria-expanded', 'false');
    tiroir.classList.remove('ouvert');
    let fait = false;
    const fin = () => {
      if (fait || tiroir.classList.contains('ouvert')) return; fait = true;
      tiroir.removeEventListener('transitionend', fin);
      tiroir.close();
      bouton.focus({ preventScroll: true });
    };
    if (reduit.matches) fin(); else { tiroir.addEventListener('transitionend', fin); setTimeout(fin, 320); }
  }
  window.AuxMenu = { ouvrir, fermer, ouvert: () => tiroir.open };

  bouton.addEventListener('click', ouvrir);
  // Échap : le dialogue l'annonce par « cancel » ; on ferme en glissant plutôt que d'un coup.
  tiroir.addEventListener('cancel', (ev) => { ev.preventDefault(); fermer(); });
  tiroir.addEventListener('click', (ev) => {
    // Le voile : un clic hors du tiroir (la cible est alors le <dialog> lui-même).
    if (ev.target === tiroir) { const r = tiroir.getBoundingClientRect(); if (ev.clientX > r.right || ev.clientX < r.left || ev.clientY < r.top || ev.clientY > r.bottom) fermer(); return; }
    if (ev.target.closest('[data-fermer-menu], [data-voir], [data-fermer-tiroir]')) fermer();
  });
  // Un lien qui ouvre un élément du panneau (« l'ajouter à mon calendrier ») ouvre d'abord le tiroir.
  document.addEventListener('click', (ev) => {
    const a = ev.target.closest && ev.target.closest('a[data-ouvrir]');
    if (!a || large.matches || tiroir.open) return;
    const cible = document.getElementById(a.dataset.ouvrir);
    if (cible && panneau.contains(cible)) ouvrir();
  }, true);

  // « Voir les N événements » suit le nombre affiché au-dessus de la liste.
  const nb = document.getElementById('nb-resultats');
  const voir = panneau.querySelector('[data-voir]');
  if (nb && voir) {
    const maj = () => {
      const n = Number(nb.dataset.n || 0);
      voir.textContent = n === 0 ? voir.getAttribute('data-voir-0') : n === 1 ? voir.getAttribute('data-voir-1') : (voir.getAttribute('data-voir-n') || '').split('{n}').join(String(n));
    };
    new MutationObserver(maj).observe(nb, { attributes: true, attributeFilter: ['data-n'], childList: true, characterData: true, subtree: true });
  }

  // Le nombre de filtres actifs sur le bouton (pastille relue par avis.js après chaque filtre) est aussi dit dans son nom.
  const badge = bouton.querySelector('.badge-menu');
  if (badge) new MutationObserver(() => {
    const n = badge.hidden ? 0 : Number(badge.textContent || 0);
    // data-libelle-0 ne donne pas dataset.libelle0 (un chiffre ne passe pas en majuscule) : lu par getAttribute.
    const g = (k) => bouton.getAttribute('data-libelle-' + k) || '';
    bouton.setAttribute('aria-label', n === 0 ? g('0') : n === 1 ? g('1') : g('n').split('{n}').join(String(n)));
  }).observe(badge, { attributes: true, childList: true, characterData: true, subtree: true });

  large.addEventListener('change', placer);
  placer();
})();
