// Avis sans rechargement quand JavaScript est là ; sinon le formulaire marche seul.
// « Pas pour moi » retire l'événement de la liste (il reste visible avec « Voir aussi les événements écartés »).
document.addEventListener('submit', async (ev) => {
  const form = ev.target.closest('form[data-avis]');
  if (!form) return;
  ev.preventDefault();
  const bouton = ev.submitter;
  const donnees = new FormData(form);
  if (bouton) donnees.set('valeur', bouton.value);
  try {
    const r = await fetch(form.action, { method: 'POST', body: donnees, headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error();
    const { valeur } = await r.json();
    form.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.value === valeur)));
    const li = form.closest('.evt');
    const montrerEcartes = new URLSearchParams(location.search).has('ecartes');
    if (valeur === 'pas_pour_moi' && li && !montrerEcartes) {
      const annonce = document.getElementById('annonce-avis');
      const suivant = li.nextElementSibling || li.previousElementSibling;
      const section = li.closest('section');
      li.remove();
      if (section && !section.querySelector('.evt')) section.remove();
      if (annonce) annonce.textContent = document.documentElement.dataset.ecarte || '';
      suivant?.querySelector('h4 a')?.focus();
    } else li?.classList.toggle('ecarte', valeur === 'pas_pour_moi');
  } catch { form.submit(); }
});
