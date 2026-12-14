// Aux aguets Var (09/12/2026) : deux champs à suggestions, sur le modèle des pastilles des chercheurs (public/profil.js).
// 1. [data-lieu] : lieu de départ, villes et lieux-dits (/var/lieux). Le libellé choisi part dans le champ texte ; le
//    serveur le retrouve par src/lib/var-lieux.ts (lieuDuTexte). Sans script, le champ texte suffit.
// 2. [data-interets] : centres d'intérêt en pastilles qu'on retire d'un toucher (/var/interets). Un thème de la taxonomie
//    part en « interets » (son code), un terme du lexique ou le texte tapé en « passions ». Le texte tapé reste toujours
//    proposable tel quel, en dernier.
(() => {
  const attendre = (f, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); }; };
  const el = (tag, attrs = {}, texte) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (texte != null) e.textContent = texte; return e; };
  let compte = 0;

  // Liste de suggestions commune aux deux champs : flèches, Entrée, Échap ; clic ou toucher.
  function combo(input, liste, { chercher, rendre, choisir, texteLibre }) {
    const id = 'sugg-' + (++compte);
    liste.id = id; liste.setAttribute('role', 'listbox'); liste.hidden = true;
    input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list'); input.setAttribute('aria-controls', id); input.setAttribute('aria-expanded', 'false');
    let items = [], actif = -1, demande = 0;
    const fermer = () => { liste.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); actif = -1; };
    const marquer = (k) => {
      actif = k;
      [...liste.children].forEach((li, i) => li.setAttribute('aria-selected', String(i === k)));
      if (k >= 0) { input.setAttribute('aria-activedescendant', id + '-' + k); liste.children[k].scrollIntoView({ block: 'nearest' }); } else input.removeAttribute('aria-activedescendant');
    };
    const montrer = (l) => {
      items = l; liste.replaceChildren();
      l.forEach((x, i) => {
        const li = el('li', { role: 'option', id: id + '-' + i, 'aria-selected': 'false' });
        rendre(li, x);
        li.addEventListener('pointerdown', (e) => { e.preventDefault(); });
        li.addEventListener('click', () => { choisir(x); fermer(); });
        liste.append(li);
      });
      liste.hidden = !l.length; input.setAttribute('aria-expanded', String(!!l.length)); actif = -1;
    };
    // Rouvre la liste avec d'autres propositions (sous-thèmes d'un grand domaine, C9) sans attendre une frappe.
    const rouvrir = (l) => setTimeout(() => montrer(l), 0);
    const lancer = attendre(async () => {
      const q = input.value.trim();
      const n = ++demande;
      if (q.length < 2) { montrer([]); return; }
      try {
        const l = await chercher(q);
        if (n === demande) montrer(l);
      } catch { if (n === demande) montrer(texteLibre ? [texteLibre(q)] : []); }
    }, 120);
    input.addEventListener('input', lancer);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' && items.length) { e.preventDefault(); if (liste.hidden) { liste.hidden = false; input.setAttribute('aria-expanded', 'true'); } marquer(Math.min(items.length - 1, actif + 1)); }
      else if (e.key === 'ArrowUp' && items.length) { e.preventDefault(); marquer(Math.max(0, actif - 1)); }
      else if (e.key === 'Escape') { fermer(); }
      else if (e.key === 'Enter') {
        if (!liste.hidden && actif >= 0) { e.preventDefault(); choisir(items[actif]); fermer(); }
        else if (texteLibre && input.value.trim().length >= 2) { e.preventDefault(); choisir(texteLibre(input.value.trim())); fermer(); }
      }
    });
    input.addEventListener('blur', () => setTimeout(fermer, 150));
    return { fermer, rouvrir };
  }

  // 1. Lieu de départ
  document.querySelectorAll('[data-lieu]').forEach((boite) => {
    const input = boite.querySelector('input[type=text], input:not([type])');
    const liste = boite.querySelector('[data-suggestions]');
    const apres = boite.dataset.lieu === 'avance' ? boite.closest('form') : null;
    // C8 (passe 3, 14/12/2026) : le champ gardait l'ancien texte et le nouveau s'écrivait au bout (« AyguadeAyguadeAyguade »).
    // Au toucher, tout le texte est sélectionné (la frappe le remplace) ; une croix vide le champ d'un geste.
    // Sélection immédiate (différée, elle tombait au milieu d'une frappe rapide) ; le relâché du clic qui a donné le focus
    // ne doit pas la défaire.
    let vientDuFocus = false;
    input.addEventListener('focus', () => { if (input.value) input.select(); vientDuFocus = true; });
    input.addEventListener('mouseup', (e) => { if (vientDuFocus) e.preventDefault(); vientDuFocus = false; });
    input.addEventListener('keydown', () => { vientDuFocus = false; });
    const vider = el('button', { type: 'button', class: 'champ-vider', 'aria-label': 'Effacer le lieu' }, '×');
    const enveloppe = el('div', { class: 'champ-lieu-boite' });
    input.replaceWith(enveloppe); enveloppe.append(input, vider);
    const majVider = () => { vider.hidden = !input.value; };
    vider.addEventListener('click', () => { input.value = ''; majVider(); input.focus(); input.dispatchEvent(new Event('input', { bubbles: true })); });
    input.addEventListener('input', majVider); majVider();
    // Rien ne commence par le texte tapé : la route renvoie des noms proches, proposés en « Vouliez-vous dire … ? ».
    const choisir = (x) => {
      input.value = x.libelle; vider.hidden = !input.value;
      // Une proposition choisie efface le refus affiché par le serveur (« Nous ne trouvons pas… »).
      const err = boite.querySelector('[data-erreur-lieu]');
      if (err) { err.remove(); input.removeAttribute('aria-invalid'); input.setAttribute('aria-describedby', input.id + '-aide'); }
      input.dispatchEvent(new CustomEvent('lieu-choisi', { bubbles: true, detail: x }));
      if (apres) apres.dispatchEvent(new CustomEvent('lieu-choisi', { detail: x }));
    };
    combo(input, liste, {
      chercher: async (q) => {
        const r = await (await fetch('/var/lieux?q=' + encodeURIComponent(q))).json();
        return r.lieux.length ? r.lieux : (r.proches || []).map((x) => ({ ...x, proche: true }));
      },
      rendre: (li, x) => {
        const nom = x.genre === 'l' ? x.nom : x.libelle;
        li.append(el('span', { class: 'sg-t' }, x.proche ? 'Vouliez-vous dire ' + nom + ' ?' : nom));
        li.append(el('span', { class: 'sg-c' }, x.genre === 'l' ? 'lieu-dit, ' + x.libelle.split(', ').slice(1).join(', ') : 'commune'));
      },
      choisir,
    });
    // Propositions du serveur sous le refus : avec le script, un toucher remplit le champ au lieu d'envoyer le formulaire.
    boite.addEventListener('click', (e) => {
      const b = e.target.closest('[data-proche]'); if (!b) return;
      e.preventDefault();
      choisir({ libelle: b.dataset.proche });
      // Le bouton touché a disparu avec le refus : le focus revient au champ, sauf si l'accueil l'a mis sur Continuer.
      if (!document.activeElement || document.activeElement === document.body) input.focus();
    });
  });

  // 2. Centres d'intérêt en pastilles
  document.querySelectorAll('[data-interets]').forEach((boite) => {
    const input = boite.querySelector('[data-saisie]');
    const liste = boite.querySelector('[data-suggestions]');
    const pastilles = boite.querySelector('[data-pastilles]');
    const annonce = boite.querySelector('[data-annonce]');
    const dire = (t) => { if (annonce) { annonce.textContent = ''; setTimeout(() => { annonce.textContent = t; }, 30); } };
    const deja = () => new Set([...pastilles.querySelectorAll('input')].map((i) => i.name + ':' + i.value.toLowerCase()));
    const pastille = (nom, valeur, libelle, emoji) => {
      const li = el('li', { class: 'pastille' });
      if (emoji) li.append(el('i', { class: 'ci-emoji', 'aria-hidden': 'true' }, emoji));
      li.append(el('span', {}, libelle));
      const h = el('input', { type: 'hidden', name: nom, value: valeur }); li.append(h);
      const b = el('button', { type: 'button', class: 'pastille-x', 'aria-label': 'Retirer ' + libelle }, '×');
      li.append(b);
      return li;
    };
    // Note visible sous le champ (C9 : « déjà choisi » n'était dit qu'aux lecteurs d'écran, un toucher semblait sans effet).
    const noter = (t) => {
      let note = boite.querySelector('[data-rien]');
      if (!note) { note = el('p', { class: 'ci-rien', 'data-rien': '' }, ''); liste.after(note); }
      note.textContent = t; note.hidden = !t;
    };
    // Déjà choisi : même code, même mot, ou même nom affiché (un thème pris par son nom).
    const dejaNoms = () => new Set([...pastilles.querySelectorAll('.pastille span')].map((s) => s.textContent.trim().toLowerCase())
      .concat([...document.querySelectorAll('input[type=checkbox][name=interets]:checked')].map((c) => c.closest('label')?.textContent.trim().toLowerCase() || '')));
    const sansAccent = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    // « électro » est pris quand « Électro et DJ » l'est : même mot en tête du nom d'un thème déjà choisi.
    const estPris = (x) => {
      if (deja().has((x.genre === 'theme' ? 'interets:' + x.code : 'passions:' + x.t).toLowerCase())) return true;
      const t = sansAccent(x.t);
      return [...dejaNoms()].some((d) => { const n = sansAccent(d); return n === t || n.startsWith(t + ' '); });
    };
    let liste2 = null;
    const ajouter = (x) => {
      const nom = x.genre === 'theme' ? 'interets' : 'passions';
      const valeur = x.genre === 'theme' ? x.code : x.t;
      if (estPris(x)) { noter('« ' + x.t + ' » est déjà dans vos centres d’intérêt.'); dire(x.t + ' est déjà dans vos centres d’intérêt.'); input.value = ''; return; }
      // C9 : un grand domaine ne compte pas ; le choisir dans la liste ouvre ses thèmes précis au lieu de le cocher.
      if (x.genre === 'theme' && x.niveau === 1 && !x.ouvrir) {
        input.value = '';
        noter('« ' + x.t + ' » est un grand domaine, il ne compte pas : choisissez ce qui vous plaît dedans.');
        fetch('/var/interets?sous=' + encodeURIComponent(x.code)).then((r) => r.json()).then((r) => {
          const l = r.propositions.filter((y) => !estPris(y));
          if (liste2 && l.length) { input.focus(); liste2.rouvrir(l); }
        }).catch(() => {});
        return;
      }
      // Un grand domaine coché plus haut : sa case se coche au lieu d'ajouter une pastille.
      const caseDomaine = x.genre === 'theme' && document.querySelector('input[type=checkbox][name=interets][value="' + CSS.escape(valeur) + '"]');
      if (caseDomaine) { caseDomaine.checked = true; caseDomaine.dispatchEvent(new Event('change', { bubbles: true })); }
      else pastilles.append(pastille(nom, valeur, x.t, x.emoji));
      input.value = '';
      // Rien à venir pour cet intérêt (rapports V2 et V4, 09/12/2026) : on le dit au lieu de laisser croire qu'il servira
      // tout de suite. La note reste visible sous le champ jusqu'au prochain ajout.
      noter(x.n === 0 ? '« ' + x.t + ' » : rien pour l’instant dans l’agenda, on vous le signalera dès qu’une sortie arrive.' : '');
      // Tests W1 à W7 (10/12/2026, P6) : la phrase « rien pour l'instant » se lisait deux fois (la note visible et la zone
      // annoncée aux lecteurs d'écran, toutes deux dans la page). La note visible suffit : l'annonce dit seulement l'ajout.
      dire(x.t + ' ajouté.');
      boite.dispatchEvent(new Event('change', { bubbles: true }));
    };
    pastilles.addEventListener('click', (e) => {
      const b = e.target.closest('.pastille-x'); if (!b) return;
      const li = b.closest('.pastille'); const t = li.querySelector('span').textContent;
      const suivante = li.nextElementSibling?.querySelector('.pastille-x') || li.previousElementSibling?.querySelector('.pastille-x') || input;
      li.remove(); suivante.focus(); dire(t + ' retiré.');
      boite.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const libre = (q) => ({ t: q, genre: 'texte' });
    liste2 = combo(input, liste, {
      chercher: async (q) => {
        const r = await (await fetch('/var/interets?q=' + encodeURIComponent(q))).json();
        // C9 : ce qui est déjà choisi n'est plus proposé ; les grands domaines viennent après les thèmes précis.
        const l = r.propositions.filter((x) => !estPris(x)).sort((x, y) => (x.niveau === 1) - (y.niveau === 1)).slice(0, 10);
        if (!l.some((x) => x.t.toLowerCase() === q.toLowerCase()) && !estPris({ genre: 'texte', t: q })) l.push(libre(q));
        const pris = r.propositions.find((x) => estPris(x) && x.t.toLowerCase() === q.toLowerCase());
        noter(pris ? '« ' + pris.t + ' » est déjà dans vos centres d’intérêt.' : '');
        return l;
      },
      texteLibre: libre,
      rendre: (li, x) => {
        if (x.genre === 'texte') { li.append(el('span', { class: 'sg-t' }, 'Ajouter « ' + x.t + ' »')); li.append(el('span', { class: 'sg-c' }, 'tel que vous l’avez écrit')); return; }
        li.append(el('span', { class: 'sg-t' }, (x.emoji ? x.emoji + ' ' : '') + x.t));
        const c = [x.niveau === 1 ? 'grand domaine, voir ce qu’il contient' : '', x.n ? x.n + (x.n > 1 ? ' sorties à venir' : ' sortie à venir') : '', x.chemin && x.chemin !== x.t ? x.chemin : ''].filter(Boolean).join(', ');
        if (c) li.append(el('span', { class: 'sg-c' + (x.n ? ' sg-n' : '') }, c));
      },
      choisir: ajouter,
    });
  });
})();
