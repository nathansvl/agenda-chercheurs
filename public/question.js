// Le « ? » envoie la question sans quitter la page ni perdre ce qui est en cours de saisie.
document.addEventListener('toggle', (ev) => {
  const d = ev.target;
  if (d.matches && d.matches('details.question') && d.open) { const t = d.querySelector('textarea'); if (t) t.focus(); }
}, true);
// P7-10 (passe 7, 02/12/2026) : depuis les réglages, une question partait à la trappe sans un mot (zone d'état introuvable,
// erreur avant l'envoi) ; depuis l'agenda, seul « Envoi… » restait, et la personne la renvoyait (doublon). Une zone d'état
// est toujours trouvée ou créée sous le formulaire, et le résultat (merci ou erreur) y est toujours écrit.
function zoneEtat(form, zone) {
  let etat = (zone && zone.querySelector('.etat')) || form.querySelector('.etat') || (form.nextElementSibling && form.nextElementSibling.matches && form.nextElementSibling.matches('.etat') && form.nextElementSibling);
  if (!etat) {
    etat = document.createElement('p'); etat.className = 'etat note'; etat.setAttribute('role', 'status');
    const l = document.documentElement.lang || 'fr';
    const M = { fr: ['Envoi…', 'Merci, ta question est bien envoyée. La réponse arrivera dans « Mes questions et retours ».', 'L’envoi n’a pas marché. Réessaie dans un instant.'],
      en: ['Sending…', 'Thanks, your question has been sent. The answer will appear in “My questions and feedback”.', 'Sending failed. Please try again in a moment.'] };
    const base = M[l.slice(0, 2)] || M.en;
    etat.dataset.encours = base[0]; etat.dataset.merci = base[1]; etat.dataset.erreur = base[2];
    form.after(etat);
  }
  etat.setAttribute('role', 'status');
  return etat;
}
async function envoyerQuestion(form, zone) {
  const etat = zoneEtat(form, zone);
  const texte = (zone && zone.querySelector('textarea')) || form.querySelector('textarea');
  const fd = new FormData(form);
  if (texte && texte.form !== form) fd.set('message', texte.value);
  if (!String(fd.get('message') || '').trim()) { if (texte) texte.focus(); return; }
  // B6 (30/11/2026) : un double appui n'envoie pas deux fois la même question ; aria-busy le temps de la requête.
  if (form.dataset.occupe === '1') return;
  form.dataset.occupe = '1'; form.setAttribute('aria-busy', 'true');
  etat.textContent = etat.dataset.encours;
  try {
    const r = await fetch(form.action, { method: 'POST', body: fd, headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error();
    const j = await r.json().catch(() => null);
    if (!j || !j.ok) throw new Error();
    // P9-15 : « Me prévenir par mail » cochée et enregistrée : la confirmation le dit (elle disait le contraire ailleurs).
    etat.textContent = j.prevenir && etat.dataset.merciMail ? etat.dataset.merciMail : etat.dataset.merci;
    if (texte) texte.value = '';
    form.dispatchEvent(new CustomEvent('question-envoyee', { bubbles: true }));
  } catch { etat.textContent = etat.dataset.erreur; }
  finally { delete form.dataset.occupe; form.removeAttribute('aria-busy'); }
}
document.addEventListener('submit', (ev) => {
  const form = ev.target;
  if (!form.matches('form[data-question]')) return;
  ev.preventDefault();
  const zone = (form.id && document.querySelector(`[data-zone-question="${form.id}"]`)) || form.closest('details.question') || form.parentElement;
  envoyerQuestion(form, zone);
});
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('button[data-envoyer-question]');
  if (!b) return;
  ev.preventDefault();
  const form = document.getElementById(b.dataset.envoyerQuestion);
  if (form) envoyerQuestion(form, b.closest('details.question') || form.parentElement);
});
