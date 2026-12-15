// Grands domaines du Var en accordéon (15/12/2026, retour de Nathan ; src/components/var/DomainesDepliants.astro).
// Commun au mur de l'accueil (public/var-mur.js) et aux réglages (public/var-choix.js). Un grand domaine ne se choisit
// pas, il se déplie : le toucher ouvre ses thèmes juste en dessous de lui (grille en « dense » : le panneau prend la
// rangée suivante, les domaines voisins comblent la rangée du dessus), le retoucher les replie ; un seul ouvert à la fois.
// Aucune phrase d'explication : le chevron dit qu'il s'ouvre, le nombre dit ce qui est déjà choisi dedans. Le panneau est
// construit à l'ouverture ; maj() ne touche que les états, pour garder le focus et l'animation (hauteur mesurée, 180 ms,
// rien en mouvement réduit).
// Toucher un thème du panneau est laissé à la page (bouton .mi-prop[data-code], aria-pressed) : chacune tient son état.
//   VarDomaines.monter(zone, {
//     domaines: [codes], nom(code), emoji(code), sous(code) -> petite ligne sous un thème (« 12 sorties »),
//     themes(dom) -> [codes] du panneau, pris(code) -> bool, nombre(dom) -> thèmes choisis dedans,
//     bas() -> bande collée en bas d'écran (ou null), prefixe : préfixe des identifiants des panneaux })
//   -> { maj(), ouvrir(dom) }
(function (racine) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const CHEVRON = '<svg class="mi-dom-chev" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3.5 6 8 10.5 12.5 6"/></svg>';
  const lent = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function monter(zone, o) {
    const pre = o.prefixe || 'mi-dom-';
    // L'émoji reste collé au premier mot : jamais seul sur sa ligne (« Conférences, » partait dessous) ;
    // un mot de plus de douze lettres (« Professionnel ») passe à la ligne plutôt que de déborder sur le chevron.
    const tete = (c) => { const [m, ...r] = o.nom(c).split(' '); return `<span class="mi-dom-1${m.length > 12 ? ' long' : ''}"><span class="mi-dom-e" aria-hidden="true">${o.emoji(c)}</span>${esc(m)}</span>${r.length ? ' ' + esc(r.join(' ')) : ''}`; };
    zone.innerHTML = o.domaines.map((c) => `<button type="button" class="mi-dom" data-dom="${c}" aria-expanded="false" aria-controls="${pre}${c}"><span class="mi-dom-t">${tete(c)}<span class="mi-dom-n" data-dom-n></span></span>${CHEVRON}</button><div class="mi-dom-p" id="${pre}${c}" role="group" aria-label="${esc(o.nom(c))}" hidden></div>`).join('');

    function remplir(p, dom) {
      p.innerHTML = `<div class="mi-dom-l">${o.themes(dom).map((c) => `<button type="button" class="mi-prop" data-code="${c}" aria-pressed="${!!o.pris(c)}"><span><span class="mi-e" aria-hidden="true">${o.emoji(c)}</span>${esc(o.nom(c))}</span>${o.sous && o.sous(c) ? `<small>${esc(o.sous(c))}</small>` : ''}</button>`).join('')}</div>`;
    }
    function maj() {
      zone.querySelectorAll('[data-dom]').forEach((b) => {
        const n = o.nombre(b.dataset.dom);
        b.querySelector('[data-dom-n]').innerHTML = n ? `<span class="mi-vh">, </span>${n}<span class="mi-vh"> ${n > 1 ? 'choisis' : 'choisi'}</span>` : '';
        b.classList.toggle('a-choix', n > 0);
      });
      zone.querySelectorAll('.mi-dom-p .mi-prop[data-code]').forEach((b) => b.setAttribute('aria-pressed', String(!!o.pris(b.dataset.code))));
    }
    const fini = (p, f) => { let fait = false; const go = () => { if (!fait) { fait = true; f(); } }; p.addEventListener('transitionend', go, { once: true }); setTimeout(go, 260); };
    function fermer(b, anime) {
      const p = document.getElementById(b.getAttribute('aria-controls'));
      b.setAttribute('aria-expanded', 'false');
      if (!anime || !lent()) { p.hidden = true; p.style.height = ''; return; }
      p.style.height = p.offsetHeight + 'px'; void p.offsetHeight;
      p.classList.add('bouge'); p.style.height = '0px';
      fini(p, () => { if (b.getAttribute('aria-expanded') === 'false') p.hidden = true; p.style.height = ''; p.classList.remove('bouge'); });
    }
    function basculer(b) {
      if (b.getAttribute('aria-expanded') === 'true') { fermer(b, true); return; }
      // Un autre domaine ouvert se referme d'un coup, et la page compense : le domaine touché ne bouge pas sous le doigt.
      const avant = b.getBoundingClientRect().top;
      zone.querySelectorAll('[data-dom][aria-expanded="true"]').forEach((x) => fermer(x, false));
      const ecart = b.getBoundingClientRect().top - avant;
      if (ecart) window.scrollBy(0, ecart);
      const p = document.getElementById(b.getAttribute('aria-controls'));
      remplir(p, b.dataset.dom);
      b.setAttribute('aria-expanded', 'true');
      p.hidden = false;
      const h = p.scrollHeight;
      if (lent()) {
        p.style.height = '0px'; void p.offsetHeight;
        p.classList.add('bouge'); p.style.height = h + 'px';
        fini(p, () => { p.style.height = ''; p.classList.remove('bouge'); });
      }
      montrer(b, h);
    }
    // Le panneau ouvert reste à l'écran au-dessus de la bande du bas, sans jamais faire sortir le domaine par le haut ;
    // un domaine hors de l'écran (ouvert depuis le champ) y revient d'abord.
    function montrer(b, h) {
      const bas = o.bas ? o.bas() : null;
      const limite = window.innerHeight - (bas && getComputedStyle(bas).position === 'sticky' ? bas.offsetHeight : 0) - 16;
      const r = b.getBoundingClientRect();
      const comment = lent() ? 'smooth' : 'auto';
      if (r.top < 16 || r.top > limite - 48) { window.scrollBy({ top: r.top - 16, behavior: comment }); return; }
      const deborde = r.bottom + h - limite;
      if (deborde > 0) window.scrollBy({ top: Math.min(deborde, Math.max(0, r.top - 16)), behavior: comment });
    }
    zone.addEventListener('click', (ev) => { const b = ev.target.closest('[data-dom]'); if (b && zone.contains(b)) basculer(b); });
    /** Ouvre un domaine (s'il ne l'est pas déjà) et y met le focus : un grand domaine arrivé par le champ texte. */
    function ouvrir(dom) {
      const b = zone.querySelector(`[data-dom="${CSS.escape(dom)}"]`);
      if (!b) return false;
      if (b.getAttribute('aria-expanded') !== 'true') basculer(b);
      else montrer(b, document.getElementById(b.getAttribute('aria-controls')).offsetHeight);
      b.focus({ preventScroll: true });
      return true;
    }
    maj();
    return { maj, ouvrir };
  }
  racine.VarDomaines = { monter };
})(window);
