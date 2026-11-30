// Colonne de droite (30/11/2026, colonne de L4 retenue par Nathan pour les écrans larges) : le mois, avec un point sous
// chaque jour qui a un événement visible (un clic mène au premier de ce jour), et les appels à préparer, qui quittent alors
// la tête de la liste. Tout est relu dans la liste affichée : les filtres instantanés (sujet, type) s'y reflètent aussitôt.
(() => {
  const col = document.querySelector('[data-colonne]');
  const zone = document.getElementById('resultats');
  if (!col || !zone) return;
  const cal = col.querySelector('[data-mini-mois]'), ul = col.querySelector('[data-echeances]');
  const langue = col.dataset.langue || document.documentElement.lang || 'fr';
  const large = matchMedia('(min-width: 1680px)');
  const reduit = matchMedia('(prefers-reduced-motion: reduce)');
  const fmtMois = new Intl.DateTimeFormat(langue, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const fmtJour = new Intl.DateTimeFormat(langue, { day: 'numeric', month: 'long', timeZone: 'UTC' });
  const fmtCourt = new Intl.DateTimeFormat(langue, { month: 'short', timeZone: 'UTC' });
  const fmtSem = new Intl.DateTimeFormat(langue, { weekday: 'narrow', timeZone: 'UTC' });
  const SEM = [...Array(7)].map((_, i) => fmtSem.format(new Date(Date.UTC(2024, 0, 1 + i))));   // le 1er janvier 2024 est un lundi
  const pad = (n) => String(n).padStart(2, '0');
  const ajd = (() => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; })();
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let mois = null;   // « AAAA-MM » affiché

  const visibles = () => [...zone.querySelectorAll('.evt[data-jour]')].filter((e) => !e.hidden && !e.closest('[hidden]'));
  // La colonne n'a de sens que sur la liste (le calendrier et la carte montrent déjà le mois et les lieux).
  const surLaListe = () => !!zone.querySelector('.evt[data-jour]') && !zone.querySelector('.vue-cal, .vue-carte, .resultats-recherche');

  function dessiner() {
    const montrer = surLaListe();
    if (col.hidden === montrer) col.hidden = !montrer;
    if (!montrer) { zone.querySelectorAll('[data-section-echeances].montree').forEach((s) => s.classList.remove('montree')); return; }
    if (!large.matches) return;   // la colonne ne se voit pas : rien à calculer pendant les filtres instantanés
    const evts = visibles();
    const jours = new Map();
    for (const e of evts) if (!e.dataset.appel && !jours.has(e.dataset.jour)) jours.set(e.dataset.jour, e);
    const cles = [...jours.keys()].sort();
    const premier = (cles[0] || ajd).slice(0, 7), dernier = (cles[cles.length - 1] || ajd).slice(0, 7);
    const debut = ajd.slice(0, 7) < premier ? ajd.slice(0, 7) : premier;
    if (!mois || mois < debut) mois = debut;
    if (mois > dernier && mois > debut) mois = dernier < debut ? debut : dernier;
    const [a, m] = mois.split('-').map(Number);
    const d1 = new Date(Date.UTC(a, m - 1, 1)), dec = (d1.getUTCDay() + 6) % 7, nbj = new Date(Date.UTC(a, m, 0)).getUTCDate();
    let h = `<div class="mini-mois-tete"><button type="button" data-pas="-1" aria-label="${esc(col.dataset.prec)}"${mois <= debut ? ' disabled' : ''}>‹</button>`
      + `<span>${esc(fmtMois.format(d1))}</span><button type="button" data-pas="1" aria-label="${esc(col.dataset.suiv)}"${mois >= dernier ? ' disabled' : ''}>›</button></div>`;
    h += '<table><thead><tr>' + SEM.map((x) => `<th scope="col" aria-hidden="true">${esc(x)}</th>`).join('') + '</tr></thead><tbody><tr>';
    for (let i = 0; i < dec; i++) h += '<td></td>';
    for (let j = 1; j <= nbj; j++) {
      const k = `${mois}-${pad(j)}`, e = jours.get(k), auj = k === ajd ? ' class="auj"' : '';
      h += e ? `<td><button type="button"${auj} data-aller="${esc(e.id)}" aria-label="${esc((col.dataset.aller || '').split('{jour}').join(fmtJour.format(new Date(Date.UTC(a, m - 1, j)))))}">${j}</button></td>`
        : `<td><span${auj} aria-hidden="true">${j}</span></td>`;
      if ((dec + j) % 7 === 0 && j < nbj) h += '</tr><tr>';
    }
    cal.innerHTML = h + '</tr></tbody></table>';

    // Les appels à préparer : ceux de la section « À préparer » qui restent visibles avec les filtres choisis.
    const ech = [...zone.querySelectorAll('[data-section-echeances] .evt[data-jour]')].filter((e) => !e.hidden);
    ul.innerHTML = ech.map((e) => {
      const [ea, em, ej] = e.dataset.jour.split('-').map(Number);
      const type = e.querySelector('.type-evt'), t = e.querySelector('.titre-texte');
      const an = String(ea) !== ajd.slice(0, 4) ? ' ' + ea : '';   // l'année seulement si ce n'est pas celle-ci, comme sur la fiche
      return `<li><button type="button" data-aller="${esc(e.id)}"><span class="ech-date">${ej}<small>${esc(fmtCourt.format(new Date(Date.UTC(ea, em - 1, ej))).replace('.', '') + an)}</small></span>`
        + `<span><span class="ech-type">${esc(type ? type.textContent.trim() : '')}</span><span class="ech-titre">${esc(t ? t.textContent.trim() : '')}</span></span></button></li>`;
    }).join('') || `<li><p class="vide-droite">${esc(col.dataset.aucune || '')}</p></li>`;
  }

  function aller(id) {
    const e = document.getElementById(id); if (!e) return;
    const s = e.closest('[data-section-echeances]'); if (s) s.classList.add('montree');
    e.scrollIntoView({ behavior: reduit.matches ? 'auto' : 'smooth', block: 'start' });
    e.classList.remove('repere'); void e.offsetWidth; e.classList.add('repere');
    const b = e.querySelector('.titre-deplier'); if (b) b.focus({ preventScroll: true });
  }
  col.addEventListener('click', (ev) => {
    const p = ev.target.closest('[data-pas]');
    if (p && !p.disabled) {
      const [a, m] = mois.split('-').map(Number), d = new Date(Date.UTC(a, m - 1 + Number(p.dataset.pas), 1));
      mois = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
      dessiner();
      const meme = col.querySelector(`[data-pas="${p.dataset.pas}"]`); if (meme && !meme.disabled) meme.focus(); else col.querySelector('.mini-mois-tete span')?.focus?.();
      return;
    }
    const g = ev.target.closest('[data-aller]');
    if (g) aller(g.dataset.aller);
  });

  // La liste change (filtre instantané, resynchronisation, autre vue) : on redessine à l'image suivante.
  let prevu = 0;
  const plus = () => { if (!prevu) prevu = requestAnimationFrame(() => { prevu = 0; dessiner(); }); };
  new MutationObserver(plus).observe(zone, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });
  large.addEventListener('change', plus);
  dessiner();
})();
