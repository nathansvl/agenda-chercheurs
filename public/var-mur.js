// Interface du mur d'intérêts du Var (14/12/2026 ; src/components/var/MurInterets.astro, moteur public/var-mur-moteur.js).
// Un seul état fait foi (la liste des choix) ; mur, pastilles, compteur, aperçu, ponts et champs envoyés en sont tirés à
// chaque changement. Aucun appel réseau au toucher ; seuls l'autocomplétion (/var/interets) et l'examen d'un texte libre
// (/var/libre, en tâche de fond) parlent au serveur.
(() => {
  const boite = document.querySelector('[data-mur-interets]');
  if (!boite || !window.VarMur) return;
  const $ = (s) => boite.querySelector(s);
  const D = JSON.parse($('[data-mi-donnees]').textContent);
  const M = window.VarMur.creer(D);
  const { nom, emoji, k, norm } = M;
  const mode = boite.dataset.mode;
  const MIN = M.MIN;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  const JOURS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
  const date = (j) => { if (!j) return 'en continu'; const d = new Date(j + 'T12:00:00'); return JOURS[d.getDay()] + ' ' + d.getDate() + ' ' + MOIS[d.getMonth()]; };
  const sorties = (n) => n + ' ' + (n > 1 ? 'sorties' : 'sortie');
  const CLE = 'aa_var_mur';

  // ---------------------------------------------------------------- état
  let choix = JSON.parse($('[data-mi-depart]').textContent);
  if (mode === 'accueil') {
    try { const v = JSON.parse(localStorage.getItem(CLE) || 'null'); if (Array.isArray(v) && v.length && !choix.some(M.compte)) choix = v.filter((c) => c && typeof c.t === 'string'); } catch (e) { /* rien */ }
  }
  let mur = M.murDe(null);     // codes ou « nom:texte|genre » dans l'ordre affiché
  const notes = new Map();     // élément du mur -> provenance (suggestions en jaune)
  let neuves = new Set();
  let alerte = '';
  const cle = (c) => (c.code ? 'c:' + c.code : 't:' + norm(c.t));
  // C9 (passe 3, 14/12/2026) : un thème est « déjà choisi » aussi quand on l'a pris sous son nom par le champ (« vie marine »
  // du lexique pour le thème Vie marine) : le mur ne le repropose plus comme s'il ne l'était pas.
  const prisCode = (code) => choix.find((c) => c.code === code) || choix.find((c) => !c.code && norm(c.t) === norm(nom(code)));
  const a = (code) => !!prisCode(code);
  const aTexte = (t) => choix.some((c) => norm(c.t) === norm(t));

  function sauver() {
    if (mode !== 'accueil') return;
    try { localStorage.setItem(CLE, JSON.stringify(choix)); } catch (e) { /* navigation privée */ }
  }

  // Après un choix, ses suggestions viennent juste à côté dans le mur, en jaune, avec leur raison.
  function enchainer(apres) {
    const G = M.inspirer(choix);
    const items = [];
    G.forEach((g) => g.items.slice(0, 2).forEach((it) => items.push(it)));
    const ajout = [];
    for (const it of items) {
      const id = it.code || 'nom:' + it.nom + '|' + it.g;
      if (it.code ? a(it.code) : aTexte(it.nom)) continue;
      notes.set(id, it.note);
      if (!ajout.includes(id)) ajout.push(id);
      if (ajout.length >= 5) break;
    }
    mur = mur.filter((x) => !ajout.includes(x));
    const i = apres ? mur.indexOf(apres) : -1;
    mur.splice(i + 1, 0, ...ajout);
    neuves = new Set(ajout);
  }

  function ajouter(c) {
    alerte = '';
    if (c.code ? a(c.code) : aTexte(c.t)) return;
    choix.push(c);
    if (c.libre) examiner(c);
    enchainer(c.code || (c.nom ? 'nom:' + c.t + '|' + c.g : null));
    rendre(); sauver();
  }
  function retirer(k0) { choix = choix.filter((c) => cle(c) !== k0); neuves = new Set(); rendre(); sauver(); }

  // Texte libre : jugé par Opus en tâche de fond. La page n'attend pas ; l'état revient quand il revient.
  function examiner(c) {
    c.etat = 'attente';
    fetch('/var/libre', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ t: c.t }) })
      .then((r) => r.json()).then((r) => { c.etat = r.etat; rendre(); sauver(); })
      .catch(() => { c.etat = 'mots'; rendre(); });
  }
  const noteChoix = (c) => {
    if (c.libre && c.etat === 'attente') return 'en cours d\'examen';
    if (c.libre && c.etat !== 'catalogue' && c.etat !== 'fait' && c.etat) return 'cherché par ses mots';
    return '';
  };

  // ---------------------------------------------------------------- rendus
  const prop = (id) => {
    if (id.startsWith('nom:')) {
      const [t, g] = id.slice(4).split('|');
      const pris = aTexte(t);
      return `<button type="button" class="mi-prop${neuves.has(id) && !pris ? ' neuve arrive' : ''}" data-nom="${esc(t)}" data-g="${esc(g)}" aria-pressed="${pris}">${esc(t)}<small>${esc(notes.get(id) || (g === 'lieu' ? 'lieu à l\'affiche' : 'à l\'affiche'))}</small></button>`;
    }
    const pris = a(id); const neuve = neuves.has(id) && !pris;
    return `<button type="button" class="mi-prop${neuve ? ' neuve arrive' : ''}" data-code="${id}" aria-pressed="${pris}"><span><span class="mi-e" aria-hidden="true">${emoji(id)}</span>${esc(nom(id))}</span><small>${esc(neuve && notes.get(id) ? notes.get(id) : sorties(k(id)))}</small></button>`;
  };
  const ligne = (l) => `<div class="mi-ligne"><p class="mi-ligne-t">${esc(l.s.t)}</p><p class="mi-ligne-f">${date(l.s.jour)}${l.s.ville ? ', ' + esc(l.s.ville) : ''}${l.pour ? ', pour ' + esc(l.pour.t) : ''}</p>${l.relie ? `<span class="mi-relie">Relie ${l.relie.map((q) => esc(q.t)).join(' et ')}${l.sens ? ' (par le sens)' : ''}</span>` : ''}</div>`;

  function rendreEnvoi() {
    const z = $('[data-mi-envoi]'); z.replaceChildren();
    for (const c of choix) {
      const h = document.createElement('input'); h.type = 'hidden';
      if (c.code) { h.name = 'interets'; h.value = c.code; } else { h.name = 'passions'; h.value = c.t; }
      z.append(h);
    }
  }

  function rendre() {
    const n = M.nombre(choix);
    majDomaines();
    // Vos choix
    $('[data-mi-choix]').innerHTML = choix.length ? `<p class="mi-choix-t">Vos choix</p><ul class="pastilles">${choix.map((c) => {
      const e = c.code ? emoji(c.code) : (c.codes && c.codes[0] ? emoji(c.codes[0]) : '');
      const note = noteChoix(c);
      return `<li class="pastille${c.libre ? ' libre' : ''}${c.domaine ? ' domaine' : ''}"><span>${e ? `<span class="mi-e" aria-hidden="true">${e}</span>` : ''}${esc(c.t)}${note ? `<em>${note}</em>` : ''}</span><button type="button" class="pastille-x" data-retirer="${esc(cle(c))}" aria-label="Retirer ${esc(c.t)}">×</button></li>`;
    }).join('')}</ul>` : '';
    // Mur, avec « Un pont avec… » après le dernier choix qui en a un.
    const o = choix.some(M.compte) ? M.ouverture(choix) : null;
    let html = mur.map(prop);
    if (o && !a(o.autre)) {
      const carte = `<div class="mi-pont-avec"><p class="mi-section-t">Un pont avec ${esc(o.ch.t)}</p><p class="mi-ligne-t">${esc(o.s.t)}</p><p class="mi-ligne-f">${date(o.s.jour)}${o.s.ville ? ', ' + esc(o.s.ville) : ''}</p><button type="button" class="mi-prop neuve" data-code="${o.autre}" aria-pressed="false"><span><span class="mi-e" aria-hidden="true">${emoji(o.autre)}</span>${esc(nom(o.autre))}</span><small>une autre sphère</small></button></div>`;
      const i = Math.max(...[...neuves].map((x) => mur.indexOf(x)), mur.indexOf(o.ch.code));
      html.splice(i >= 0 ? i + 1 : 0, 0, carte);
    }
    $('[data-mi-mur]').innerHTML = html.join('');
    // Aperçu et ponts
    const ap = M.apercu(choix);
    const p = M.ponts(choix, 3);
    $('[data-mi-ponts]').innerHTML = p.length ? `<p class="mi-section-t">Des sorties qui relient vos choix</p>${p.map((x) => ligne({ s: x.s, relie: x.qui, sens: x.sens })).join('')}` : '';
    const asp = $('[data-mi-apercu]'); asp.hidden = false;
    asp.innerHTML = `<p class="mi-apercu-t">${ap.total ? sorties(ap.total) + ' pour vous' : 'Vos sorties'}</p>${ap.lignes.length ? ap.lignes.map(ligne).join('') : '<p class="mi-vide">Touchez un premier intérêt : vos sorties apparaissent ici.</p>'}`;
    // Compteur et bouton
    const reste = Math.max(0, MIN - n);
    $('[data-mi-compte]').innerHTML = `<span class="mi-cases" aria-hidden="true">${[0, 1, 2, 3, 4].map((i) => `<i class="${i < n ? 'plein' : ''}"></i>`).join('')}</span><span class="mi-compte-t">${reste ? `Encore ${reste}` : `${n} intérêts précis, c'est bon`}</span><span class="mi-compte-s">${ap.total ? `${sorties(ap.total)} pour vous${ap.ponts ? `, dont ${ap.ponts} qui ${ap.ponts > 1 ? 'relient' : 'relie'} vos choix` : ''}` : ''}</span>`;
    const b = $('[data-mi-continuer]');
    b.setAttribute('aria-disabled', String(reste > 0));
    $('[data-mi-alerte]').textContent = reste ? alerte : '';
    // Le refus du serveur (moins de cinq à l'envoi) n'a plus lieu d'être une fois les cinq atteints.
    if (!reste) { const er = $('[data-erreur-interets]'); if (er) er.remove(); }
    rendreEnvoi();
    if (refusOuvert) dessinerRefus();
    boite.dispatchEvent(new CustomEvent('mur-change', { bubbles: true, detail: { nombre: n, reste } }));
  }

  // ---------------------------------------------------------------- refus doux et champ
  const zr = $('[data-mi-refus]');
  let refusOuvert = null;
  const dessinerRefus = () => {
    if (!refusOuvert) { zr.innerHTML = ''; return; }
    const { dom, tape } = refusOuvert;
    zr.innerHTML = `<div class="mi-refus" role="status"><p class="mi-refus-t">« ${esc(tape || nom(dom))} », c'est vaste. Qu'est-ce qui vous plaît dedans ?</p><div class="mi-mur">${M.precisDe(dom, 10).map(prop).join('')}</div><p><button type="button" class="lien-var" data-refus-fermer>Fermer</button></p></div>`;
  };
  const refus = (dom, tape) => { refusOuvert = { dom, tape }; dessinerRefus(); zr.scrollIntoView({ block: 'nearest' }); };
  const fermerRefus = () => { refusOuvert = null; zr.innerHTML = ''; };
  // Déjà choisi, tapé dans le champ : on le dit à l'écran (avant, toucher la ligne ne faisait rien, sans un mot).
  const direDeja = (t) => { refusOuvert = null; zr.innerHTML = `<p class="mi-message" role="status">« ${esc(t)} » est déjà dans vos choix.</p>`; };
  const inp = $('[data-mi-saisie]');
  const ul = $('[data-mi-sugg]');
  ul.id = 'mi-sugg'; ul.setAttribute('role', 'listbox'); ul.hidden = true;
  inp.setAttribute('role', 'combobox'); inp.setAttribute('aria-autocomplete', 'list'); inp.setAttribute('aria-controls', 'mi-sugg'); inp.setAttribute('aria-expanded', 'false');
  let liste = [], actif = -1, demande = 0, minuterie = 0;
  const fermer = () => { ul.hidden = true; ul.replaceChildren(); inp.setAttribute('aria-expanded', 'false'); inp.removeAttribute('aria-activedescendant'); actif = -1; };
  const montrer = (l) => {
    liste = l; ul.replaceChildren();
    l.forEach((x, i) => {
      const li = document.createElement('li'); li.id = 'mi-sugg-' + i; li.setAttribute('role', 'option'); li.setAttribute('aria-selected', 'false');
      const t = document.createElement('span'); t.className = 'sg-t';
      t.textContent = x.genre === 'texte' ? 'Garder « ' + x.t + ' »' : (x.emoji ? x.emoji + ' ' : '') + x.t;
      const s = document.createElement('span'); s.className = 'sg-c';
      s.textContent = x.genre === 'texte' ? 'votre mot, examiné pendant que vous continuez' : [x.niveau === 1 ? 'grand domaine' : '', x.n ? sorties(x.n) + ' à venir' : '', x.chemin && x.chemin !== x.t ? x.chemin : ''].filter(Boolean).join(', ');
      li.append(t); if (s.textContent) li.append(s);
      li.addEventListener('pointerdown', (e) => e.preventDefault());
      li.addEventListener('click', () => prendre(x));
      ul.append(li);
    });
    ul.hidden = !l.length; inp.setAttribute('aria-expanded', String(!!l.length)); actif = -1;
  };
  const marquer = (i) => { actif = i; [...ul.children].forEach((li, j) => li.setAttribute('aria-selected', String(j === i))); if (i >= 0) inp.setAttribute('aria-activedescendant', 'mi-sugg-' + i); };
  function prendre(x) {
    fermer(); inp.value = ''; fermerRefus();
    if (x.genre === 'theme' && x.niveau === 1) { refus(x.code, x.t); return; }
    if (x.genre === 'theme' ? a(x.code) : aTexte(x.t)) { direDeja(x.t); return; }
    if (x.genre === 'theme') ajouter({ code: x.code, t: x.t });
    else if (x.genre === 'lexique') ajouter({ t: x.t, passion: true, codes: x.codes || [] });
    else ajouter({ t: x.t, passion: true, libre: true });
  }
  const libre = (q) => ({ t: q, genre: 'texte' });
  inp.addEventListener('input', () => {
    const q = inp.value.trim();
    clearTimeout(minuterie);
    const g = M.general(q);
    if (g) { fermer(); refus(g, q); return; }
    fermerRefus();
    if (q.length < 2) { fermer(); return; }
    const n0 = ++demande;
    minuterie = setTimeout(async () => {
      try {
        const r = await (await fetch('/var/interets?q=' + encodeURIComponent(q))).json();
        if (n0 !== demande) return;
        // C9 : ce qui est déjà choisi n'est plus proposé (« techno » proposait d'abord Électro et DJ, déjà pris) ; les grands
        // domaines passent après les thèmes précis, puisqu'ils ne comptent pas.
        const pris = (x) => (x.genre === 'theme' ? a(x.code) : aTexte(x.t));
        const deja = r.propositions.filter(pris);
        const l = r.propositions.filter((x) => !pris(x)).sort((x, y) => (x.niveau === 1) - (y.niveau === 1)).slice(0, 8);
        if (!l.some((x) => norm(x.t) === norm(q)) && !aTexte(q)) l.push(libre(q));
        montrer(l);
        if (deja.length && deja.some((x) => norm(x.t) === norm(q) || !l.length)) direDeja(deja[0].t);
      } catch (e) { if (n0 === demande) montrer([libre(q)]); }
    }, 120);
  });
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && liste.length) { e.preventDefault(); if (ul.hidden) { ul.hidden = false; inp.setAttribute('aria-expanded', 'true'); } marquer(Math.min(liste.length - 1, actif + 1)); }
    else if (e.key === 'ArrowUp' && liste.length) { e.preventDefault(); marquer(Math.max(0, actif - 1)); }
    else if (e.key === 'Escape') fermer();
    else if (e.key === 'Enter') {
      e.preventDefault();
      if (!ul.hidden && actif >= 0) prendre(liste[actif]);
      else if (inp.value.trim().length >= 2 && !M.general(inp.value)) prendre(libre(inp.value.trim()));
    }
  });
  inp.addEventListener('blur', () => setTimeout(fermer, 150));

  // ---------------------------------------------------------------- grands domaines en accordéon
  // Retour de Nathan du 15/12/2026 : un grand domaine ne se choisit pas, il se déplie juste en dessous de lui.
  // Accordéon commun avec les réglages (public/var-domaines.js) ; le toucher d'un thème reste traité plus bas.
  const dansDom = (dom) => choix.filter((c) => !c.domaine && M.compte(c) && (c.code ? M.domaineDe(c.code) === dom : (c.codes || []).some((x) => M.domaineDe(x) === dom))).length;
  function themesDom(dom) {
    const l = M.precisDe(dom, 18);
    // Un domaine sans sortie à venir montre quand même ses thèmes (jamais un panneau vide).
    if (!l.length) l.push(...M.fils(dom).slice(0, 18));
    // Ce qui est déjà choisi dans ce domaine reste visible dans son panneau, même hors des plus riches.
    choix.forEach((c) => { if (c.code && !c.domaine && M.domaineDe(c.code) === dom && !l.includes(c.code)) l.unshift(c.code); });
    return l;
  }
  const majDomaines = () => { if (domaines) domaines.maj(); };
  let domaines = null;

  // ---------------------------------------------------------------- touchers
  boite.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-dom]')) return;
    if (ev.target.closest('[data-refus-fermer]')) { fermerRefus(); return; }
    const x = ev.target.closest('[data-retirer]');
    if (x) { retirer(x.dataset.retirer); return; }
    const b = ev.target.closest('.mi-prop[data-code]');
    if (b) {
      const code = b.dataset.code;
      const dansRefus = !!b.closest('[data-mi-refus]');
      if (a(code)) { retirer(cle(prisCode(code))); return; }
      // C9 : le refus doux reste ouvert après un choix (Gérard devait retaper « patrimoine » pour chaque sous-thème).
      if (dansRefus) { inp.value = ''; if (!mur.includes(code)) mur.unshift(code); }
      if (b.closest('.mi-pont-avec') && !mur.includes(code)) mur.splice(mur.length ? Math.max(0, ...[...neuves].map((n) => mur.indexOf(n))) + 1 : 0, 0, code);
      ajouter({ code, t: nom(code) });
      return;
    }
    const nm = ev.target.closest('.mi-prop[data-nom]');
    if (nm) { const t = nm.dataset.nom; if (aTexte(t)) retirer('t:' + norm(t)); else ajouter({ t, passion: true, nom: true, g: nm.dataset.g }); return; }
    const c = ev.target.closest('[data-mi-continuer]');
    // Mode « compléter » : le mur est seul à l'écran, Enregistrer envoie le formulaire.
    if (c && c.getAttribute('aria-disabled') !== 'true' && mode === 'completer') { const f = boite.closest('form'); if (f) f.requestSubmit(); return; }
    if (c && c.getAttribute('aria-disabled') === 'true') {
      const reste = MIN - M.nombre(choix);
      alerte = `Encore ${reste} intérêt${reste > 1 ? 's' : ''} précis : touchez-en dans le mur, ou tapez le vôtre.`;
      rendre();
    }
  });
  // L'accueil part : le brouillon du mur est effacé.
  const form = boite.closest('form');
  if (form) form.addEventListener('submit', () => { try { localStorage.removeItem(CLE); } catch (e) { /* rien */ } });
  // « Tout passer » retenu sur le mur (moins de cinq) : la page reste, le brouillon aussi.
  (document.querySelector('[data-passer-tout]') || { addEventListener() {} }).addEventListener('submit', (e) => { if (e.defaultPrevented) return; try { localStorage.removeItem(CLE); } catch (x) { /* rien */ } });

  domaines = window.VarDomaines.monter($('[data-mi-domaines]'), { domaines: D.dom, nom, emoji, sous: (c) => (k(c) ? sorties(k(c)) : ''), themes: themesDom, pris: a, nombre: dansDom, bas: () => $('[data-mi-bas]') });
  // Choix déjà faits : ils montent en tête du mur.
  choix.filter((c) => c.code && !c.domaine && !mur.includes(c.code)).reverse().forEach((c) => mur.unshift(c.code));
  $('[data-mi-vivant]').hidden = false;
  rendre();
  window.VarMurEtat = { choix: () => choix.slice(), nombre: () => M.nombre(choix) };
})();
