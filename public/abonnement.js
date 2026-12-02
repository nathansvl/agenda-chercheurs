// F06 : copier l'adresse d'agenda (avec confirmation), la préparer ou la changer sans recharger la page.
// Sans JavaScript, le formulaire part normalement et la page revient sur le panneau.
(() => {
  if (window.__abonnement) return;
  window.__abonnement = true;
  const annoncer = (zone, texte) => {
    const e = zone && zone.querySelector('[data-abonnement-etat]');
    if (!e) return;
    e.textContent = '';
    setTimeout(() => { e.textContent = texte; }, 60);
  };

  document.addEventListener('click', async (ev) => {
    const b = ev.target.closest && ev.target.closest('[data-copier]');
    if (!b) return;
    const zone = b.closest('[data-abonnement]');
    const champ = document.getElementById(b.dataset.copier);
    const etat = zone && zone.querySelector('[data-copie-etat]');
    // P4-13 (passe 4, 02/12/2026) : sur téléphone, « Copier l'adresse » disait de faire Ctrl+C (P4) : l'API presse-papiers
    // échouait sans autre essai. Repli par le champ lui-même sélectionné et execCommand('copy') ; si tout échoue, la consigne
    // suit l'écran (appui long au doigt, Ctrl+C au clavier). « Adresse copiée » s'affiche aussi sur le bouton 3 s.
    let ok = false;
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(champ.value); ok = true; } } catch {}
    if (!ok) {
      try { champ.focus({ preventScroll: true }); champ.select(); champ.setSelectionRange(0, champ.value.length); ok = document.execCommand('copy'); } catch {}
    }
    if (ok) {
      if (etat) { etat.textContent = ''; setTimeout(() => { etat.textContent = b.dataset.ok; }, 60); }
      if (!b.dataset.texte) { b.dataset.texte = b.textContent; b.style.minInlineSize = b.offsetWidth + 'px'; }
      b.textContent = b.dataset.ok;
      clearTimeout(b.minuteurCopie);
      b.minuteurCopie = setTimeout(() => { b.textContent = b.dataset.texte; }, 3000);
    } else {
      champ.focus(); champ.select();
      const auDoigt = matchMedia('(pointer: coarse)').matches;
      if (etat) etat.textContent = (auDoigt ? b.dataset.echecTactile : b.dataset.echec) || b.dataset.echec;
    }
  });

  document.addEventListener('submit', async (ev) => {
    const form = ev.target.closest && ev.target.closest('form[data-abonnement-form]');
    if (!form) return;
    ev.preventDefault();
    const bouton = ev.submitter || form.querySelector('button');
    // B5 (30/11/2026) : pendant l'envoi, tout nouvel appui est ignoré (un triple clic pouvait afficher un jeton déjà remplacé).
    if (form.dataset.occupe === '1') return;
    // Changer d'adresse se confirme d'un second appui : l'ancienne cessera de marcher.
    if (bouton && bouton.dataset.confirmer && !bouton.dataset.arme) {
      bouton.dataset.arme = String(Date.now());
      bouton.dataset.texte = bouton.textContent;
      bouton.textContent = bouton.dataset.confirmer;
      setTimeout(() => { if (bouton.isConnected) { delete bouton.dataset.arme; bouton.textContent = bouton.dataset.texte; } }, 8000);
      return;
    }
    // B5 (30/11/2026) : un double clic ne vaut pas confirmation ; le second appui compte seulement 500 ms après l'armement.
    if (bouton && bouton.dataset.confirmer && Date.now() - Number(bouton.dataset.arme) < 500) return;
    const zone = form.closest('[data-abonnement]');
    const action = new FormData(form).get('action');
    form.dataset.occupe = '1'; form.setAttribute('aria-busy', 'true');
    if (zone) zone.setAttribute('aria-busy', 'true');
    // Tests à l'aveugle du 01/12/2026 (T3) : « Préparer mon adresse » ne montrait rien pendant plusieurs secondes.
    if (bouton && bouton.dataset.attenteAbo) { bouton.style.minInlineSize = bouton.offsetWidth + 'px'; bouton.textContent = bouton.dataset.attenteAbo; }
    try {
      const r = await fetch(form.getAttribute('action'), { method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' }, credentials: 'same-origin' });
      if (!r.ok) throw new Error();
      // Passe 3 (P3-11) : la section restait sur « Création de ton adresse… » (la page entière était relue, parfois plusieurs
      // secondes). Le jeton revient dans la réponse : le gabarit de la page est rempli tout de suite.
      const rep = await r.json().catch(() => ({}));
      const gab = zone && zone.querySelector('template[data-abonnement-gabarit]');
      const corps = zone && zone.querySelector('[data-abonnement-corps]');
      if (!rep.jeton || !/^[A-Za-z0-9_-]+$/.test(rep.jeton) || !gab || !corps) throw new Error();
      corps.innerHTML = gab.innerHTML.split(gab.dataset.jeton).join(rep.jeton);
      const intro = zone.querySelector('.ajout-cal-intro');
      if (intro && intro.dataset.introChoix) intro.textContent = intro.dataset.introChoix;
      const premier = zone.querySelector('[data-premier-lien]');
      if (premier) { premier.focus({ preventScroll: true }); premier.scrollIntoView({ block: 'nearest' }); }
      annoncer(zone, action === 'renouveler' ? (zone.querySelector('[data-abonnement-etat]')?.dataset.change || '') : (zone.querySelector('[data-abonnement-etat]')?.dataset.pret || ''));
    } catch {
      HTMLFormElement.prototype.submit.call(form);
    } finally {
      delete form.dataset.occupe; form.removeAttribute('aria-busy');
      if (zone) zone.removeAttribute('aria-busy');
    }
  });
})();

// Tout l'agenda ou seulement les choix (022) : les liens et l'adresse suivent le bouton coché.
document.addEventListener('change', function (ev) {
  var f = ev.target.closest && ev.target.closest('[data-cal-contenu]');
  if (!f) return;
  var bloc = f.closest('.ajout-cal'); var tout = ev.target.value === 'tout';
  try { localStorage.setItem('aa_cal_contenu', tout ? 'tout' : 'choix'); } catch (e) {}
  var intro = bloc.querySelector('.ajout-cal-intro');
  if (intro) intro.textContent = intro.getAttribute(tout ? 'data-intro-tout' : 'data-intro-choix') || intro.textContent;
  bloc.querySelectorAll('[data-choix][data-tout]').forEach(function (x) {
    var v = tout ? x.getAttribute('data-tout') : x.getAttribute('data-choix');
    if (x.tagName === 'INPUT') x.value = v; else x.setAttribute('href', v);
  });
});

// Passe 3 (P3-11, P8) : le panneau s'ouvrait en bas de la colonne, hors de l'écran ; il vient dans la vue à l'ouverture.
document.addEventListener('toggle', function (ev) {
  var d = ev.target;
  if (!d || !d.matches || !d.matches('details.ajout-cal-pli') || !d.open) return;
  var p = d.querySelector('.ajout-cal-panneau');
  if (p) requestAnimationFrame(function () { p.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); });
}, true);

// P5-20 (passe 5) : « tout ton agenda » était oublié d'une visite à l'autre (l'adresse perdait ?tout=1). Le choix est gardé
// sur l'appareil et réappliqué à chaque bloc d'abonnement affiché, y compris celui que la page remplit après création.
function appliquerContenuGarde(racine) {
  var v = null; try { v = localStorage.getItem('aa_cal_contenu'); } catch (e) {}
  if (v !== 'tout') return;
  (racine || document).querySelectorAll('[data-cal-contenu] input[value="tout"]').forEach(function (r) {
    if (r.checked) return; r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
function suivreContenuGarde() {
  appliquerContenuGarde();
  new MutationObserver(function (ms) { ms.forEach(function (m) { m.addedNodes.forEach(function (n) { if (n.querySelectorAll) appliquerContenuGarde(n); }); }); })
    .observe(document.body, { childList: true, subtree: true });
}
if (document.body) suivreContenuGarde(); else document.addEventListener('DOMContentLoaded', suivreContenuGarde);
