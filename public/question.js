// Le « ? » envoie la question sans quitter la page ni perdre ce qui est en cours de saisie.
document.addEventListener('toggle', (ev) => {
  const d = ev.target;
  if (d.matches && d.matches('details.question') && d.open) d.querySelector('textarea')?.focus();
}, true);
async function envoyerQuestion(form, zone) {
  const etat = zone.querySelector('.etat');
  const texte = zone.querySelector('textarea');
  const fd = new FormData(form);
  if (texte && texte.form !== form) fd.set('message', texte.value);
  if (!String(fd.get('message') || '').trim()) { texte?.focus(); return; }
  etat.textContent = etat.dataset.encours;
  try {
    const r = await fetch(form.action, { method: 'POST', body: fd, headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error();
    etat.textContent = etat.dataset.merci;
    if (texte) texte.value = '';
    form.dispatchEvent(new CustomEvent('question-envoyee', { bubbles: true }));
  } catch { etat.textContent = etat.dataset.erreur; }
}
document.addEventListener('submit', (ev) => {
  const form = ev.target;
  if (!form.matches('form[data-question]')) return;
  ev.preventDefault();
  const zone = document.querySelector(`[data-zone-question="${form.id}"]`) || form.closest('details.question');
  envoyerQuestion(form, zone);
});
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('button[data-envoyer-question]');
  if (!b) return;
  ev.preventDefault();
  const form = document.getElementById(b.dataset.envoyerQuestion);
  envoyerQuestion(form, b.closest('details.question'));
});
