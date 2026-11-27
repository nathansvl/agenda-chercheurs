// Avis sans rechargement quand JavaScript est là ; sinon le formulaire marche seul.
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
    form.closest('.evt')?.classList.toggle('ecarte', valeur === 'pas_pour_moi');
  } catch { form.submit(); }
});
