// Profil (bienvenue et réglages) : étiquettes (F03), compteurs en direct et sujets voisins (F01, F02), noms connus et
// reconnaissance des personnes suivies (F10), commune retenue (F14), modifications non enregistrées et envoi (F07, F14).
// Sans ce script, les zones de texte et les compteurs calculés au chargement suffisent.
(function () {
  'use strict';
  var norm = function (s) {
    return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’']/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
  };
  var fmt = function (s, v) { return String(s || '').replace(/\{(\w+)\}/g, function (m, k) { return k in v ? v[k] : m; }); };
  var el = function (tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  // P4-07 (passe 4, 02/12/2026) : « + Suivre « pigeons » » était proposé pour tout texte tapé dans les personnes suivies.
  // Même règle que src/lib/nom-personne.ts (estNomPersonne) : 2 à 4 mots (particules en plus), sans virgule ni chiffre,
  // sans mot d'institution ou de publication, sans sigle final.
  var NON_PERSONNE = ('recension recensions review reviews rezension resena recensione compte rendu comptes rendus laboratoire laboratoires ' +
    'laboratory lab labo societe society gesellschaft sociedad societa association associations asociacion associazione verein universite ' +
    'university universidad universita universitat institut institute instituto istituto centre center centro zentrum agence agences agency ' +
    'agencies agencia agenzia umr cnrs ehess inserm inrae ecole school escuela scuola fondation foundation fundacion fondazione stiftung groupe ' +
    'group equipe team departement department faculte faculty facultad maison musee museum museo bibliotheque library revue journal editions ' +
    'press presses comite committee conseil council ministere ministry commission reseau network programme program projet project seminaire ' +
    'seminar colloque conference protection environmental environnement legislation comparee comparative avec with pour for sur dans and the ' +
    'of et les aux au une un comptrasec larhra cresppa irhis ihrim cercrid triangle afs').split(' ');
  var PARTICULES = 'de du des d la le van von der den da di del della dos das ben bin ibn al el ter ten y zu'.split(' ');
  function estNomPersonne(texte) {
    var brut = String(texte || '').trim().replace(/\s+/g, ' ');
    if (!brut || brut.length > 60 || /[,;:()\[\]\/@&+|"«»“”0-9]/.test(brut) || !/^[\p{L}\s.'’-]+$/u.test(brut)) return false;
    var mots = brut.split(' ');
    var porteurs = mots.filter(function (m) { return PARTICULES.indexOf(norm(m)) < 0; });
    if (porteurs.length < 2 || porteurs.length > 4) return false;
    if (mots.some(function (m) { return NON_PERSONNE.indexOf(norm(m)) >= 0; })) return false;
    var dernier = porteurs[porteurs.length - 1];
    if (/^\p{L}\.?$/u.test(dernier)) return false;
    var sigle = function (m) { return m.length >= 3 && m === m.toLocaleUpperCase('fr') && /\p{Lu}/u.test(m); };
    if (porteurs.length >= 3 && sigle(dernier)) return false;
    if (porteurs.some(function (m) { return sigle(m) && !/[AEIOUYÀÂÄÉÈÊËÎÏÔÖÙÛÜ]/u.test(m); })) return false;
    return true;
  }
  // Mouvement MO3 (noyau dans Page.astro) : transform et opacity seulement, rien en mouvement réduit.
  var anim = function (e, kf, o) { return window.AuxMouvement ? window.AuxMouvement.anim(e, kf, o) : null; };
  // Passe 3 (P3-03, 01/12/2026) : la saisie en cours est gardée dans le navigateur (localStorage, propre à chaque compte,
  // 7 jours au plus) et non plus seulement dans l'onglet : un rechargement, une autre appli, un onglet rouvert ne la perdent
  // plus. Elle part aussi dans la base au fil de la saisie (sauverAuto, plus bas).
  var stock = (function () { try { localStorage.setItem('aux-aguets-t', '1'); localStorage.removeItem('aux-aguets-t'); return localStorage; } catch (e) { try { return sessionStorage; } catch (e2) { return null; } } })();
  var SEPT_JOURS = 7 * 864e5;
  var lireStock = function (k) { try { var x = JSON.parse(stock.getItem(k) || 'null'); if (x && x.le && Date.now() - x.le > SEPT_JOURS) { stock.removeItem(k); return null; } return x; } catch (e) { return null; } };
  var ecrireStock = function (k, v) { try { v.le = Date.now(); stock.setItem(k, JSON.stringify(v)); } catch (e) {} };
  var oublierStock = function (k) { try { stock.removeItem(k); } catch (e) {} };

  // C2 (11/12/2026) : les suggestions partent du dernier sujet ou domaine ajouté, quel que soit le champ.
  var dernierAjout = '';
  function etiquettes(div, T, quandChange, champsDe) {
    var ta = div.querySelector('textarea');
    var genre = div.getAttribute('data-etiquettes');
    var label = div.querySelector('label.champ');
    var aide = div.querySelector('.aide');
    var valeurs = [];
    var vus = {};
    // Saisie en cours gardée dans l'onglet (test en personas du 29/11/2026 : sujets et domaine perdus quand on rechargeait,
    // revenait en arrière ou passait par une autre appli avant « Continuer »). Effacée à l'envoi du formulaire.
    var formParent = div.closest('form');
    var cleBrouillon = 'aux-aguets-saisie:' + ((formParent && formParent.getAttribute('data-compte')) || '') + ':' + location.pathname + ':' + ta.id;
    // B4 (30/11/2026) : le brouillon garde la valeur que le serveur avait donnée (base). Si elle a changé depuis
    // (personne suivie ou sujet ajouté depuis l'agenda), le brouillon est abandonné : il masquerait l'ajout et l'effacerait à l'enregistrement.
    var valeurServeur = ta.value;
    var brouillon = null;
    try {
      var lu = lireStock(cleBrouillon);
      if (lu && Array.isArray(lu.valeurs) && lu.base === valeurServeur) brouillon = lu.valeurs;
      else if (lu) oublierStock(cleBrouillon);
    } catch (e) {}
    // B4 (30/11/2026) : rien n'est écrit dans le brouillon avant une vraie saisie (ajout ou retrait d'une étiquette).
    var saisi = Array.isArray(brouillon);
    // Un domaine peut contenir une virgule (« Ethnologie, anthropologie ») : une ligne par valeur.
    var texteInitial = Array.isArray(brouillon) ? brouillon.join('\n') : ta.value;
    texteInitial.split(genre === 'domaines' ? /\n+/ : /[\n,;]+/).forEach(function (s) {
      s = s.trim().replace(/\s+/g, ' ');
      if (s.length >= 2 && s.length <= 80 && !vus[norm(s)]) { vus[norm(s)] = 1; valeurs.push(s); }
    });
    var comptes = {};
    // AFF-R1 (21/12/2026) : dans les réglages, les nombres et les suggestions sont déjà calculés par la page (data-initial) ;
    // ils sont peints dès la construction des pastilles. Avant, « calcul… » puis « 19 à venir » et le bloc « Pour t'inspirer »
    // arrivaient après le chargement et faisaient descendre toute la suite (CLS 0,03 à 0,10).
    var initial = null;
    try { initial = JSON.parse(div.getAttribute('data-initial') || 'null'); } catch (e) {}
    if (initial && Array.isArray(initial.comptes)) initial.comptes.forEach(function (c) { comptes[norm(c.mot || c.nom)] = c; });

    var ul = el('ul', 'etiquettes'); ul.setAttribute('role', 'list'); ul.setAttribute('aria-label', label.textContent);
    var saisie = el('div', 'etq-saisie');
    var input = el('input'); input.type = 'text'; input.id = ta.id + '-saisie'; input.autocomplete = 'off'; input.maxLength = 80;
    input.setAttribute('enterkeyhint', 'enter'); input.setAttribute('aria-describedby', aide ? aide.id : '');
    if (genre === 'noms') input.setAttribute('autocapitalize', 'words');
    var bouton = el('button', 'bouton discret', T.ajouter); bouton.type = 'button';
    bouton.setAttribute('aria-label', T.ajouter.replace(/^\+\s*/, '') + ' : ' + label.textContent.trim());
    saisie.appendChild(input); saisie.appendChild(bouton);
    var suggestions = el('div', 'etq-voisins etq-suggestions'); suggestions.hidden = true;
    var annonce = el('p', 'sr'); annonce.setAttribute('role', 'status'); annonce.setAttribute('aria-live', 'polite');
    // Sujets sans résultat : le conseil (sujets voisins) vient sous les pastilles, pas dedans.
    var aides = el('div', 'etq-aides');
    // C1 et C2 (11/12/2026) : sous les sujets, une phrase qui dit pourquoi en mêler plusieurs, larges et précis, puis des
    // suggestions tirées de l'agenda, chacune avec sa provenance (src/lib/suggestions.ts, champ « suggestions » de /api/compter).
    var conseil = null, inspi = null, refuses = [];
    if (genre === 'sujets' && T.inspi_conseil) { conseil = el('p', 'etq-conseil', T.inspi_conseil); }
    if (genre === 'sujets') { inspi = el('section', 'etq-inspi'); inspi.hidden = true; inspi.setAttribute('aria-label', T.inspi_titre || ''); }
    var apres = aide || label;
    apres.after.apply(apres, [ul, saisie, suggestions, aides].concat(conseil ? [conseil] : []).concat(inspi ? [inspi] : []).concat([annonce]));
    if (inspi) inspi.addEventListener('pointerdown', function (e) { if (e.target.closest('button')) e.preventDefault(); });
    label.htmlFor = input.id;
    // Garder le focus dans le champ quand on clique un bouton voisin (Safari ne donne pas le focus aux boutons).
    [bouton, suggestions].forEach(function (b) { b.addEventListener('pointerdown', function (e) { e.preventDefault(); }); });
    aides.addEventListener('pointerdown', function (e) { if (e.target.closest('button')) e.preventDefault(); });
    ta.tabIndex = -1; ta.setAttribute('aria-hidden', 'true');
    div.classList.add('actif');

    function dire(s) { annonce.textContent = ''; setTimeout(function () { annonce.textContent = s; }, 30); }
    var origines = {};
    var restaure = Array.isArray(brouillon) && brouillon.join('\n') !== ta.value;
    function sync() {
      ta.value = valeurs.join('\n');
      if (!saisi) return;
      ecrireStock(cleBrouillon, { base: valeurServeur, valeurs: valeurs });
    }

    function ligne(v, nouvelle) {
      var li = el('li', 'etq' + (nouvelle ? ' nouvelle' : '')); li.setAttribute('data-cle', norm(v)); li.title = v;
      // K17 (28/12/2026) : un sujet repris du domaine porte la marque « domaine », pour que le lien se voie sans lire.
      if (origines[norm(v)]) { li.classList.add('etq-de-domaine'); li.appendChild(el('span', 'etq-origine', T.dom_marque || '')); }
      li.appendChild(el('span', 'etq-texte', v));
      if (genre === 'sujets' || genre === 'noms') { var c = el('span', 'etq-compte', comptes[norm(v)] ? '' : (genre === 'sujets' ? T.calcul : '')); li.appendChild(c); }
      var x = el('button', 'etq-retirer', '×'); x.type = 'button'; x.setAttribute('aria-label', fmt(T.retirer, { x: v }));
      x.addEventListener('click', function () { retirer(v); });
      li.appendChild(x);
      if (comptes[norm(v)]) peindre(li, comptes[norm(v)]);
      return li;
    }
    // Après un retrait, les étiquettes voisines glissent à leur nouvelle place (420 ms) au lieu de sauter.
    function rendre(nouvelle) {
      var avant = {};
      ul.querySelectorAll('li.etq').forEach(function (li) { avant[li.getAttribute('data-cle')] = li.getBoundingClientRect().top; });
      ul.textContent = '';
      valeurs.forEach(function (v) { ul.appendChild(ligne(v, v === nouvelle)); });
      ul.querySelectorAll('li.etq').forEach(function (li) {
        var y = avant[li.getAttribute('data-cle')];
        if (y == null) return;
        var dy = y - li.getBoundingClientRect().top;
        if (Math.abs(dy) > 0.5) anim(li, [{ transform: 'translateY(' + dy + 'px)' }, { transform: 'none' }], { d: 420 });
      });
      majAides();
      sync();
    }
    // brut : une proposition choisie dans la liste garde ses virgules (« ethnologie, anthropologie »).
    function ajouter(texte, garderFocus, brut, garderListe) {
      var ajoutes = [];
      (brut ? [String(texte)] : String(texte).split(/[\n,;]+/)).forEach(function (s) {
        s = s.trim().replace(/\s+/g, ' ');
        if (s.length < 2) return;
        s = s.slice(0, 80);
        if (valeurs.some(function (v) { return norm(v) === norm(s); })) {
          dire(fmt(T.deja, { x: s }));
          // Doublon : l'étiquette déjà là se signale une fois (300 ms), sur place.
          var deja = ul.querySelector('li.etq[data-cle="' + norm(s) + '"]');
          if (deja) anim(deja, [{ opacity: .3 }, { opacity: 1 }], { d: 300 });
          return;
        }
        valeurs.push(s); ajoutes.push(s);
      });
      if (!ajoutes.length) return false;
      saisi = true;
      dernierAjout = ajoutes[ajoutes.length - 1];
      refuses = refuses.filter(function (r) { return ajoutes.every(function (a) { return norm(a) !== norm(r); }); });
      rendre(ajoutes[ajoutes.length - 1]);
      majNote();
      dire(fmt(T.ajoute, { x: ajoutes.join(', ') }));
      // Choisi dans la liste : les autres propositions restent là, pour un second domaine ou sujet (test T3).
      if (garderListe) {
        [].slice.call(suggestions.querySelectorAll('.etq-libre, .etq-libre-note')).forEach(function (x) { x.remove(); });
        propositions().forEach(function (b) { if (b.dataset.terme && valeurs.some(function (v) { return norm(v) === norm(b.dataset.terme); })) b.remove(); });
        suggestions.hidden = !propositions().length;
        dernierLex = ''; dernier = '';
      } else suggestions.hidden = true;
      quandChange();
      if (garderFocus) input.focus();
      return true;
    }
    function retirer(v) {
      var i = valeurs.indexOf(v);
      if (i < 0) return;
      valeurs.splice(i, 1);
      saisi = true;
      // Retiré pendant la saisie : jamais reproposé en suggestion (gardé pour la page, au plus 40).
      if (refuses.every(function (r) { return norm(r) !== norm(v); })) refuses = refuses.concat([v]).slice(-40);
      if (norm(dernierAjout) === norm(v)) dernierAjout = '';
      rendre();
      dire(fmt(T.retire, { x: v }));
      // Tests à l'aveugle du 01/12/2026 (T5) : le focus passait sur la croix de la pastille voisine, et la frappe qui
      // suivait (une espace) la retirait aussi, sans annulation. Il revient dans le champ de saisie.
      input.focus();
      quandChange();
    }
    // D9 (tests C1) : « sociologie urb » restait en pastille après Continuer (Y6). Le texte laissé dans le champ est complété
    // comme par Entrée quand une proposition le prolonge (« sociologie urbaine »), sinon gardé tel quel.
    function vider() {
      var v = input.value; if (genre === 'noms' && v.trim() && !estNomPersonne(v)) return false;
      var c = v.trim() && genre !== 'noms' ? completion(v) : null;
      input.value = ''; return c ? ajouter(c, false, true) : ajouter(v, false);
    }
    // P4-07 (passe 4, 02/12/2026) : un texte qui n'a pas la forme d'un nom n'est jamais suivi comme une personne ; on propose
    // de l'ajouter aux sujets (champ des sujets du même formulaire s'il existe, sinon /api/ajuster, comme l'agenda).
    function proposerSujet(q) {
      clearTimeout(tmNoms); suggestions.textContent = '';
      suggestions.appendChild(el('span', 'etq-libre-note', fmt(T.pas_un_nom || '', { x: q })));
      var b = el('button', 'etq-libre', '+ ' + fmt(T.vers_sujets || '{x}', { x: q })); b.type = 'button';
      b.addEventListener('click', function () {
        var mots = champsDe && champsDe().mots;
        var fini = function () { input.value = ''; fermerNoms(); dire(fmt(T.sujet_ajoute || '', { x: q })); input.focus(); };
        if (mots) { mots.ajouterDepuis(q); fini(); return; }
        var fd = new FormData(); fd.set('sujet', q); fd.set('retour', '/reglages');
        fetch('/api/ajuster', { method: 'POST', body: fd, credentials: 'same-origin', redirect: 'manual' }).then(fini, function () {});
      });
      suggestions.appendChild(b);
      suggestions.hidden = false;
    }
    // Entrée, virgule, « + Ajouter » et perte du focus passent tous par ici.
    function valider(v, garderFocus) {
      if (!String(v).trim()) return false;
      if (genre === 'noms' && !estNomPersonne(v)) { proposerSujet(String(v).trim()); return false; }
      input.value = '';
      return ajouter(v, garderFocus);
    }

    // K11 (28/12/2026, décision de Nathan, option A) : un mot à plusieurs sens les propose avant d'être gardé. Passe C4 :
    // « Coq » + Entrée gardé tel quel (0 événement) alors que la liste proposait « Coq (assistant de preuve) ». Un mot seul
    // est ambigu quand le lexique lui connaît un sens précisé entre parenthèses (« Coq (assistant de preuve) », « Python
    // (programming language) ») : Entrée ouvre alors le choix, les sens puis le mot seul, « tous sens confondus ». Une seconde
    // Entrée garde le mot tel quel. Une règle plus large (mot presque absent de l'agenda qui ne vit qu'en expressions) faisait
    // aussi demander « chômage » (chômage des jeunes, structurel…), contre P4-17 : retirée.
    var sensVu = '', dernierLex = '';
    function sensDe(q, termes) {
      var n = norm(q);
      if (!n || n.indexOf(' ') >= 0 || n.length < 2) return null;
      var precises = termes.filter(function (x) { return /\(/.test(x.t) && norm(x.t).indexOf(n + ' ') === 0; });
      return precises.length ? precises.slice(0, 6) : null;
    }
    function montrerSens(q, choix) {
      clearTimeout(tmLex); clearTimeout(tmAttente); dernierLex = q; sensVu = norm(q);
      suggestions.textContent = '';
      suggestions.appendChild(el('span', 'etq-connus etq-sens', fmt(T.sens_titre || '{x}', { x: q })));
      choix.forEach(function (x) {
        var b = el('button', x.n ? 'etq-dans' : '', '+ ' + x.t); b.type = 'button'; b.dataset.terme = x.t;
        if (x.n) b.appendChild(el('span', 'etq-n', T.dans_agenda));
        b.addEventListener('click', function () { input.value = ''; sensVu = ''; ajouter(x.t, true, true, false); dernierLex = ''; });
        suggestions.appendChild(b);
      });
      var b0 = el('button', 'etq-libre etq-sens-seul', '+ ' + fmt(T.sens_seul || '{x}', { x: q })); b0.type = 'button';
      b0.addEventListener('click', function () { input.value = ''; sensVu = ''; ajouter(q, true, true); suggestions.hidden = true; dernierLex = ''; });
      suggestions.appendChild(b0);
      suggestions.hidden = false;
      dire(fmt(T.sens_titre || '{x}', { x: q }));
    }
    function termesAffiches() {
      return propositions().filter(function (b) { return b.dataset.terme; }).map(function (b) { return { t: b.dataset.terme, n: Number(b.dataset.n || 0) }; });
    }
    input.addEventListener('keydown', function (e) {
      // K11 : seulement sur les propositions déjà affichées pour ce texte ; sinon Entrée garde le texte tapé, sans attendre (P4-17).
      if (e.key === 'Enter' && genre === 'sujets' && input.value.trim() && T.sens_titre && !suggestions.hidden) {
        var q0 = input.value.trim();
        if (norm(q0) === sensVu) sensVu = '';  // seconde Entrée : le mot est voulu tel quel
        else if (norm(dernierLex) === norm(q0)) {
          var choix = sensDe(q0, termesAffiches());
          if (choix) { e.preventDefault(); montrerSens(q0, choix); return; }
        }
      }
      if (e.key === 'Enter' && input.value.trim() && !suggestions.hidden) {
        var c = completion(input.value);
        if (c) { e.preventDefault(); input.value = ''; ajouter(c, true, true); return; }
      }
      // P4-17 (passe 4, 02/12/2026) : Entrée valide toujours le texte tapé en pastille, sans passer par une proposition.
      if (e.key === 'Enter' || e.key === ',' || e.key === ';') { e.preventDefault(); if (input.value.trim()) valider(input.value, true); }
      else if (e.key === 'Backspace' && !input.value && valeurs.length) { /* rien : on ne retire jamais sans le vouloir */ }
    });
    // Claviers de téléphone : la virgule n'envoie pas toujours de touche, on la lit dans le texte.
    input.addEventListener('input', function () {
      // Le texte change : la proposition « tel quel » de l'ancien texte disparaît aussitôt (jamais un ajout tronqué).
      [].slice.call(suggestions.querySelectorAll('.etq-libre, .etq-libre-note')).forEach(function (x) { x.remove(); });
      // P6-06 (passe 6, 02/12/2026) : en tapant vite, les propositions du mot précédent restaient affichées sous le nouveau
      // (« emploi agricole » touché au lieu de « chômage », P2 ; « urbain » sous « multisp », P9). À chaque frappe, seules
      // restent les propositions qui correspondent encore au texte tapé ; les autres disparaissent sans attendre la réponse.
      retirerPerimees();
      majNote();
      if (!suggestions.querySelector('button')) suggestions.hidden = true;
      if (/[,;\n]/.test(input.value)) valider(input.value, true);
      else if (genre === 'noms') chercherNoms();
      else if (genre === 'sujets' || genre === 'domaines') chercherLexique();
    });
    // Flèches : de la saisie aux propositions et entre elles ; Échap revient à la saisie.
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' && !suggestions.hidden) { var b = suggestions.querySelector('button'); if (b) { e.preventDefault(); b.focus(); } }
      else if (e.key === 'Escape' && !suggestions.hidden) { suggestions.hidden = true; }
    });
    suggestions.addEventListener('keydown', function (e) {
      var bs = [].slice.call(suggestions.querySelectorAll('button')), i = bs.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' && i >= 0) { e.preventDefault(); (bs[i + 1] || bs[i]).focus(); }
      else if (e.key === 'ArrowUp' && i >= 0) { e.preventDefault(); (i > 0 ? bs[i - 1] : input).focus(); }
      else if (e.key === 'Escape') { e.preventDefault(); suggestions.hidden = true; input.focus(); }
    });
    // Tests à l'aveugle du 01/12/2026 (T2, T4) : un clic à côté, ou sur une proposition remplacée pendant la frappe, ajoutait
    // le texte tronqué (« sociologie du trav »). Le texte en cours reste désormais dans le champ, sans rien perdre : il
    // devient une étiquette par Entrée, « + Ajouter », ou à l'envoi du formulaire.
    var pointeur = false, enAttente = null, appui = null, ignorerJusqua = 0;
    // P4-17 (passe 4, 02/12/2026) : le premier clic sur une proposition restait parfois sans effet (P2, P8) : la liste était
    // redessinée (réponse arrivée pendant l'appui) entre le relâchement et le « click », qui tombait sur un bouton disparu.
    // La proposition est désormais choisie au relâchement, si le doigt ou la souris n'a pas bougé et reste sur le même
    // bouton ; le « click » natif qui suit est ignoré (le clavier, lui, passe toujours par « click »).
    suggestions.addEventListener('pointerdown', function (e) {
      pointeur = true;
      var b = e.target.closest && e.target.closest('button');
      appui = b && e.button === 0 ? { b: b, x: e.clientX, y: e.clientY } : null;
    });
    document.addEventListener('pointerup', function (e) {
      if (!pointeur) return;
      var a = appui; appui = null;
      if (a && a.b.isConnected && Math.abs(e.clientX - a.x) < 12 && Math.abs(e.clientY - a.y) < 12) {
        var sous = document.elementFromPoint(e.clientX, e.clientY);
        if (sous && a.b.contains(sous)) { ignorerJusqua = Date.now() + 600; a.b.click(); }
      }
      setTimeout(function () { pointeur = false; if (enAttente) { var f = enAttente; enAttente = null; f(); } }, 0);
    }, true);
    document.addEventListener('pointercancel', function () { pointeur = false; appui = null; }, true);
    suggestions.addEventListener('click', function (e) {
      if (e.isTrusted && e.detail > 0 && Date.now() < ignorerJusqua) { e.stopPropagation(); e.preventDefault(); ignorerJusqua = 0; }
    }, true);
    // Les propositions ne changent jamais sous le doigt : un rendu demandé pendant un appui attend qu'il soit fini.
    function rendreSuggestions(f) { if (pointeur) enAttente = f; else f(); }
    function propositions() { return [].slice.call(suggestions.querySelectorAll('button:not(.etq-libre)')); }
    // Une proposition correspond au texte tapé si chaque mot tapé commence un de ses mots (« multisp » : « relations
    // multispécifiques » oui, « faune urbaine » non).
    function correspond(terme, q) {
      var mt = norm(terme).split(' '), mq = norm(q).split(' ').filter(Boolean);
      return mq.every(function (w) { return mt.some(function (x) { return x.indexOf(w) === 0; }); });
    }
    function retirerPerimees() {
      var q = input.value.trim();
      propositions().forEach(function (b) { if (b.dataset.terme && (q.length < 2 || !correspond(b.dataset.terme, q))) b.remove(); });
      // Un titre de groupe (« Dans l'agenda », « Annuaires ») sans proposition sous lui part aussi.
      [].slice.call(suggestions.querySelectorAll('.etq-connus')).forEach(function (h) {
        var n = h.nextElementSibling; if (!n || n.tagName !== 'BUTTON' || n.classList.contains('etq-libre')) h.remove();
      });
      if (!propositions().length) { [].slice.call(suggestions.querySelectorAll('.etq-cherche')).forEach(function (x) { x.remove(); }); }
    }
    // P6-06 (passe 6) : « droit de la chasse » perdu sans un mot (P10), « syndicalisme » et « Raphaëlle Branche » jamais
    // ajoutés (P1) : le texte restait dans le champ, et la frappe suivante l'écrasait. Tant qu'un texte tapé n'est pas
    // devenu une pastille et que le champ n'a plus le focus, une ligne le dit, sous le champ.
    var note = el('p', 'etq-pas-ajoute'); note.hidden = true; note.setAttribute('aria-live', 'polite');
    saisie.after(note);
    function majNote() {
      var v = input.value.trim();
      if (v.length >= 2 && document.activeElement !== input && T.pas_ajoute) { note.textContent = fmt(T.pas_ajoute, { x: v }); note.hidden = false; }
      else { note.hidden = true; note.textContent = ''; }
    }
    input.addEventListener('blur', function () { setTimeout(majNote, 150); });
    // P9-10 et P8-11 (passes 8 et 9) : les propositions d'un sujet restaient ouvertes sous le champ suivant (laboratoire,
    // poste) ; en y tapant, P6 a ajouté deux sujets non voulus. Le focus parti ailleurs que dans la liste, elle se ferme.
    input.addEventListener('blur', function () { setTimeout(function () { var a = document.activeElement; if (a !== input && !suggestions.contains(a)) suggestions.hidden = true; }, 250); });
    suggestions.addEventListener('focusout', function () { setTimeout(function () { var a = document.activeElement; if (a !== input && !suggestions.contains(a)) suggestions.hidden = true; }, 250); });
    input.addEventListener('focus', majNote);
    // Entrée sur un mot inachevé (« sociologie du trav ») complète par la première proposition qui le prolonge.
    function completion(q) {
      var mq = norm(q).split(' ');
      var termes = propositions().filter(function (x) { return x.dataset.terme; });
      var b = termes[0];
      if (!b) return null;
      // D9 (tests C1, 14/12/2026) : « Coq » + Entrée devenait « coque (structure) ». Un mot court tapé seul (moins de 5
      // lettres) n'est jamais complété, ni un mot qu'une proposition porte tel quel (« Coq (assistant de preuve) ») :
      // le mot est fini, c'est lui qui est voulu.
      var dernierMot = mq[mq.length - 1];
      if (mq.length === 1 && dernierMot.length < 5) return null;
      if (termes.some(function (x) { return norm(x.dataset.terme).split(' ')[mq.length - 1] === dernierMot; })) return null;
      var mt = norm(b.dataset.terme).split(' ');
      if (mt.length < mq.length) return null;
      for (var i = 0; i < mq.length - 1; i++) if (mq[i] !== mt[i]) return null;
      var d = mq[mq.length - 1], w = mt[mq.length - 1];
      return d && w !== d && w.indexOf(d) === 0 ? b.dataset.terme : null;
    }
    bouton.addEventListener('click', function () { valider(input.value, true); });
    // P4-17 (passe 4, 02/12/2026) : un texte tapé sans choisir de proposition se perdait au rechargement (P2). Entrée le
    // valide ; avant de quitter la page, il est gardé tel quel. La perte du focus ne valide rien : un clic à côté pendant
    // la frappe ajoutait une pastille tronquée (« histoire soc », test_accueil_bonus).
    window.addEventListener('pagehide', function () {
      var v = input.value.trim();
      if (v.length < 2 || (genre === 'noms' && !estNomPersonne(v))) return;
      input.value = ''; ajouter(v, false);
    });

    // P6-06 (passe 6) : « syndicalisme » et « Raphaëlle Branche » : aucune proposition, pas même « tel quel » (P1). Sur un
    // serveur chargé, la réponse tardait de plusieurs secondes et rien ne s'affichait entre-temps. Dès que la recherche part,
    // une ligne le dit ; si la réponse tarde plus de 1,2 s, le texte tapé est proposé tel quel (ou à suivre, pour un nom).
    var tmAttente;
    function attendre(q) {
      clearTimeout(tmAttente);
      if (propositions().length || !T.cherche) return;
      suggestions.textContent = ''; suggestions.appendChild(el('span', 'etq-libre-note etq-cherche', T.cherche)); suggestions.hidden = false;
      tmAttente = setTimeout(function () {
        if (input.value.trim() !== q || propositions().length || !suggestions.querySelector('.etq-cherche')) return;
        if (genre === 'noms' && !estNomPersonne(q)) return;
        var b0 = el('button', 'etq-libre', '+ ' + (genre === 'noms' ? fmt(T.suivre_libre || '{x}', { x: q }) : (T.tel_quel ? fmt(T.tel_quel, { x: q }) : q))); b0.type = 'button';
        b0.addEventListener('click', function () { input.value = ''; ajouter(q, true, true); if (genre === 'noms') fermerNoms(); else { suggestions.hidden = true; dernierLex = ''; } });
        suggestions.appendChild(b0);
      }, 1200);
    }

    // Noms connus (F10) : intervenants des événements publiés.
    var tmNoms, dernier = '';
    // Passe 3 (P3-22) : un nom choisi, les homonymes et l'en-tête des propositions disparaissent (ils restaient affichés).
    function fermerNoms() { clearTimeout(tmNoms); suggestions.textContent = ''; suggestions.hidden = true; dernier = ''; }
    function chercherNoms() {
      clearTimeout(tmNoms);
      tmNoms = setTimeout(function () {
        var q = input.value.trim();
        if (q.length < 2) { suggestions.hidden = true; return; }
        if (q === dernier) return; dernier = q;
        attendre(q);
        fetch('/api/noms?q=' + encodeURIComponent(q)).then(function (r) { return r.ok ? r.json() : { noms: [] }; }).then(function (j) { rendreSuggestions(function () {
          if (input.value.trim() !== q) return;
          clearTimeout(tmAttente);
          suggestions.textContent = '';
          var dejaLa = valeurs.map(norm);
          var noms = (j.noms || []).filter(function (n) { return dejaLa.indexOf(norm(n.nom)) < 0; });
          // N'importe quel nom se suit, même absent des programmes. Tests à l'aveugle du 01/12/2026 (T1) : le nom tapé,
          // tronqué (« Michelle Zanca »), venait en premier et se touchait par erreur ; il vient désormais en dernier.
          var libre = el('button', 'etq-libre', '+ ' + fmt(T.suivre_libre || '{x}', { x: q })); libre.type = 'button';
          libre.addEventListener('click', function () { input.value = ''; ajouter(q, true); fermerNoms(); });
          // P4-07 (passe 4, 02/12/2026) : « + Suivre « pigeons » ». Le texte tapé ne se propose à suivre que s'il a la forme
          // d'un nom de personne ; sinon, une phrase le dit et propose de l'ajouter aux sujets.
          var plausible = estNomPersonne(q);
          if (!noms.length) {
            // Aucun nom connu : la proposition du texte tapé n'apparaît qu'une fois la frappe arrêtée.
            setTimeout(function () {
              if (input.value.trim() !== q) return;
              if (!plausible) { proposerSujet(q); return; }
              suggestions.textContent = ''; suggestions.appendChild(libre); if (T.nom_libre) suggestions.appendChild(el('span', 'etq-libre-note', T.nom_libre)); suggestions.hidden = false;
            }, 600);
            return;
          }
          // Agenda d'abord (interventions), puis les annuaires de la recherche (theses.fr, OpenAlex), chacun sous son titre.
          var titre = '';
          noms.forEach(function (n) {
            var agenda = n.source === 'agenda' || !n.source, groupe = agenda ? T.noms_connus : T.noms_annuaires;
            if (groupe && groupe !== titre) { suggestions.appendChild(el('span', 'etq-connus', groupe)); titre = groupe; }
            var detail = agenda ? fmt(n.avenir ? T.nom_avenir : T.nom_passe, { n: n.avenir || n.total })
              : n.source === 'openalex' && n.total ? (n.total === 1 && T.nom_travail_1 ? T.nom_travail_1 : fmt(T.nom_travaux || '{n}', { n: n.total })) : '';
            var b = el('button', '', '+ ' + n.nom + (n.precision ? ', ' + n.precision : '') + (detail ? ' (' + detail + ')' : ''));
            b.type = 'button'; b.dataset.terme = n.nom;
            b.addEventListener('click', function () { input.value = ''; ajouter(n.nom, true, false, true); fermerNoms(); });
            suggestions.appendChild(b);
          });
          if (plausible && !noms.some(function (n) { return norm(n.nom) === norm(q); })) suggestions.appendChild(libre);
          suggestions.hidden = false;
        }); }).catch(function () {});
      }, 250);
    }

    // K11 (28/12/2026) : « ségrégation » tapé par une sociologue proposait « ségrégation des chromosomes » parmi les premiers.
    // Comme pour les ponts (P4-08, src/lib/ponts.ts), une expression des sciences du vivant ou de la matière passe en fin de
    // liste quand le domaine déclaré n'est pas de ce côté (rien n'est retiré).
    var VIVANT = /\b(chromosom|genet|genom|gene|genes|cellul|molecul|protein|proteine|enzym|adn|arn|dna|rna|neuron|bacteri|vir(al|us)|tumeur|cancer|mitochond|meiose|mitose|biochim|chimi|physiqu|quantiq|atom)/;
    function selonDomaine(termes) {
      if (genre !== 'sujets' || !champsDe) return termes;
      var ch = champsDe(), d = ch && ch.discipline ? ch.discipline.valeurs().map(norm).join(' ') : '';
      if (!d || VIVANT.test(d) || /biolog|medec|sante|pharma|agronom|ingenier|informat|mathem/.test(d)) return termes;
      var avant = [], apres = [];
      termes.forEach(function (x) { (VIVANT.test(norm(x.t)) ? apres : avant).push(x); });
      return avant.concat(apres);
    }
    // Lexique (domaines et sujets de toutes disciplines) : ce qui est déjà dans l'agenda passe devant, avec son nombre.
    var tmLex, dernierLex = '';
    function chercherLexique() {
      clearTimeout(tmLex);
      tmLex = setTimeout(function () {
        var q = input.value.trim();
        if (q.length < 2) { suggestions.hidden = true; dernierLex = ''; return; }
        if (q === dernierLex) return; dernierLex = q;
        attendre(q);
        fetch('/api/lexique?genre=' + genre + '&q=' + encodeURIComponent(q)).then(function (r) { return r.ok ? r.json() : { termes: [] }; }).then(function (j) { rendreSuggestions(function () {
          if (input.value.trim() !== q) return;
          clearTimeout(tmAttente);
          suggestions.textContent = '';
          var dejaLa = valeurs.map(norm);
          var termes = selonDomaine((j.termes || []).filter(function (x) { return dejaLa.indexOf(norm(x.t)) < 0; }));
          termes.forEach(function (x) {
            var b = el('button', x.n ? 'etq-dans' : '', '+ ' + x.t); b.type = 'button'; b.dataset.terme = x.t; b.dataset.n = x.n || 0;
            if (x.n) b.appendChild(el('span', 'etq-n', T.dans_agenda));
            // P6-06 (passe 6) : la liste restait ouverte après un choix, et l'on ajoutait sept « sociologies » une à une (P2,
            // P4). Un choix referme et vide la liste ; un second domaine se tape à nouveau.
            b.addEventListener('click', function () { input.value = ''; ajouter(x.t, true, true, false); dernierLex = ''; });
            suggestions.appendChild(b);
          });
          // Le texte tapé tel quel vient toujours en dernier, marqué « tel quel » (tests à l'aveugle du 01/12/2026, T2 et T4 :
          // seul ou en tête pendant le chargement, il était touché par réflexe et ajoutait un mot coupé). Sans autre
          // proposition, il n'apparaît qu'une fois la frappe arrêtée.
          var libre = function () {
            var b0 = el('button', 'etq-libre', '+ ' + (T.tel_quel ? fmt(T.tel_quel, { x: q }) : q)); b0.type = 'button';
            b0.addEventListener('click', function () { input.value = ''; ajouter(q, true, true); });
            return b0;
          };
          var exact = termes.some(function (x) { return norm(x.t) === norm(q); });
          if (termes.length) { if (!exact) suggestions.appendChild(libre()); suggestions.hidden = false; return; }
          suggestions.hidden = true;
          setTimeout(function () { if (input.value.trim() !== q || propositions().length) return; suggestions.textContent = ''; suggestions.appendChild(libre()); suggestions.hidden = false; }, 700);
        }); }).catch(function () {});
      }, 160);
    }

    // P8-20 (passe 8) : « ton mail du lundi » restait sous les personnes suivies après le passage au jeudi.
    document.addEventListener('aa-jour-mail', function () { majAides(); });
    function majAides() {
      aides.textContent = '';
      if (genre === 'noms') {
        // P4-10 (passe 4, 02/12/2026) : une personne suivie à 0 (Albane Geslin, Meredith Root-Bernstein) ne disait pas ce qui
        // est surveillé ni comment on est prévenu. Une phrase sous les personnes sans intervention connue, avec le jour du mail.
        var zeros = valeurs.filter(function (v) { var c = comptes[norm(v)]; return c && !c.vague && !c.liste && !c.avenir; });
        if (!zeros.length) return;
        var cle = (zeros.length === 1 ? 'veille_1' : 'veille_n') + (T.jour_mail ? '' : '_sans_mail');
        var p0 = el('p', 'etq-aide-texte'); p0.appendChild(el('strong', '', zeros.join(', ') + (T.deux_points || ' : ')));
        p0.appendChild(document.createTextNode(fmt(T[cle] || '', { jour: T.jour_mail || '' }))); aides.appendChild(p0);
        // P5-04 (passe 5) : la dernière intervention connue de chaque personne à 0, quand l'agenda en a une.
        zeros.forEach(function (v) { var c = comptes[norm(v)]; if (!c || !c.derniere || !T.nom_derniere) return; var pd = el('p', 'etq-aide-texte'); pd.appendChild(el('strong', '', v + (T.deux_points || ' : '))); pd.appendChild(document.createTextNode(fmt(T.nom_derniere, { x: c.derniere }))); aides.appendChild(pd); });
        return;
      }
      if (genre !== 'sujets') return;
      // Un paragraphe par sujet qui a des voisins à proposer ; une seule phrase pour tous ceux qui n'ont encore rien.
      var seuls = [], brouillon = false;
      var phrase = function (noms, texte) {
        var p = el('p', 'etq-aide-texte'); p.appendChild(el('strong', '', noms + (T.deux_points || ' : '))); p.appendChild(document.createTextNode(texte)); return p;
      };
      valeurs.forEach(function (v) {
        var c = comptes[norm(v)];
        // Un sujet sans rien dans la liste dit toujours pourquoi, en une ligne (tests à l'aveugle, T3).
        if (c && !c.liste && !c.loin && c.masques && T.masques_aide) { aides.appendChild(phrase(v, T.masques_aide + '.')); return; }
        if (!c || c.liste || c.loin || c.masques) return;
        if (!c.enregistre) brouillon = true;
        if (!c.voisins || !c.voisins.length) { seuls.push(v); return; }
        aides.appendChild(phrase(v, T.zero_court + '. ' + T.voisins));
        var box = el('div', 'etq-voisins');
        c.voisins.forEach(function (w) {
          var b = el('button', '', '+ ' + w.terme + ' (' + (w.liste || w.loin) + ')'); b.type = 'button';
          b.setAttribute('aria-label', fmt(T.ajouter_voisin, { terme: w.terme }));
          b.addEventListener('click', function () { ajouter(w.terme, true, true); });
          box.appendChild(b);
        });
        aides.appendChild(box);
      });
      if (seuls.length) aides.appendChild(phrase(seuls.join(', '), (brouillon ? T.zero_brouillon : T.zero) + '. ' + T.voisins_aucun));
    }

    // Une rangée par provenance : un titre court (« Souvent avec « droit de l'eau » »), puis les termes en boutons jaunes,
    // chacun avec son nombre d'événements à venir. Un clic l'ajoute ; le compteur repart et les suggestions suivent le
    // nouveau sujet. Un groupe vide n'est pas affiché ; sans aucune suggestion, le bloc disparaît.
    function inspirer(groupes) {
      if (!inspi) return;
      inspi.textContent = '';
      var gardes = (groupes || []).map(function (g) {
        return { g: g, items: (g.items || []).filter(function (x) { return valeurs.every(function (v) { return norm(v) !== norm(x.t); }); }) };
      }).filter(function (x) { return x.items.length; });
      inspi.hidden = !gardes.length;
      if (!gardes.length) return;
      inspi.appendChild(el('p', 'etq-inspi-titre', T.inspi_titre || ''));
      gardes.forEach(function (x) {
        var g = x.g, bloc = el('div', 'etq-inspi-groupe');
        var titre = T['inspi_' + g.cle] ? fmt(T['inspi_' + g.cle], { x: g.pour || '' }) : '';
        var id = 'inspi-' + ta.id + '-' + g.cle;
        var h = el('p', 'etq-inspi-src', titre); h.id = id;
        bloc.appendChild(h);
        var box = el('div', 'etq-voisins etq-inspi-termes'); box.setAttribute('role', 'group'); box.setAttribute('aria-labelledby', id);
        x.items.forEach(function (it) {
          var b = el('button', 'etq-inspi-terme'); b.type = 'button';
          // Un seul texte (terme, discipline d'un pont, nombre) : pas d'élément collé contre un autre dans le bouton. Le « + »
          // est dessiné par le CSS (.etq-inspi-terme::before, retouche du 14/12/2026).
          b.dataset.terme = it.t;
          b.textContent = it.t + (it.note && g.cle === 'pont' ? fmt(T.inspi_vers || ', {x}', { x: it.note }) : '') + ' (' + it.n + ')';
          b.setAttribute('aria-label', fmt(T.inspi_ajouter || '{terme}', { terme: it.t, n: it.n }));
          if (it.note && g.cle === 'plusieurs') b.title = it.note;
          b.addEventListener('click', function () { ajouter(it.t, true, true); });
          box.appendChild(b);
        });
        bloc.appendChild(box);
        inspi.appendChild(bloc);
      });
    }

    function peindre(li, c) {
      var span = li.querySelector('.etq-compte');
      if (!span) return;
      span.classList.remove('zero'); li.classList.remove('zero');
      if (genre === 'noms') {
        // P4-05 (passe 4, 02/12/2026) : « 1 à venir » ici, 0 dans la colonne de l'agenda (Raphaëlle Branche). Le premier nombre
        // est celui de la liste de l'agenda (champ « liste » de /api/compter, même calcul que la colonne), avec le libellé des
        // sujets ; le total à venir ne vient qu'en précision, quand il est plus grand.
        var enTout = c.avenir > (c.liste || 0) && T.nom_avenir_tout ? ' (' + fmt(T.nom_avenir_tout, { n: c.avenir }) + ')' : '';
        span.textContent = c.vague ? T.nom_vague
          : typeof c.liste === 'number' && !c.liste && c.avenir && T.nom_hors_trajet ? fmt(T.nom_hors_trajet, { n: c.avenir })
          : typeof c.liste === 'number' && (c.liste || c.avenir) ? (c.liste ? fmt(T.liste, { n: c.liste }) : T.zero_court) + enTout
          : c.avenir ? fmt(T.nom_avenir, { n: c.avenir }) : c.mentions && T.nom_cite ? fmt(T.nom_cite, { n: c.mentions }) : c.passes ? fmt(T.nom_passe, { n: c.passes }) : T.nom_inconnu;
        if (c.vague) { span.classList.add('zero'); li.classList.add('zero'); }
        return;
      }
      var parts = [];
      if (c.liste) parts.push(fmt(T.liste, { n: c.liste }));
      else if (c.loin) parts.push(fmt(T.loin, { n: c.loin }));
      // Test à l'aveugle T3 : « 0 pour l'instant » alors que des événements existaient, masqués par le trajet ou les réglages.
      else if (c.masques && T.masques_court) parts.push(fmt(T.masques_court, { n: c.masques }));
      if (parts.length) { span.textContent = parts.join(', '); return; }
      span.textContent = T.zero_court;
      span.classList.add('zero'); li.classList.add('zero');
    }

    rendre();
    if (initial) { majAides(); if (Array.isArray(initial.suggestions)) inspirer(initial.suggestions); }
    return {
      genre: genre,
      restaure: restaure,
      // AFF-R1 : vrai quand chaque valeur affichée a déjà son nombre venu de la page (aucun brouillon restauré).
      pret: function () { return !!initial && !restaure && valeurs.every(function (v) { return !!comptes[norm(v)]; }); },
      oublier: function () { oublierStock(cleBrouillon); },
      // Enregistré dans la base : la valeur du serveur est désormais celle-ci, le brouillon n'a plus lieu d'être.
      enregistre: function () { valeurServeur = valeurs.join(String.fromCharCode(10)); oublierStock(cleBrouillon); saisi = false; },
      valeurs: function () { return valeurs.slice(); },
      // P4-07 : un texte refusé comme personne, ajouté aux sujets depuis le champ des personnes.
      ajouterDepuis: function (q) { return ajouter(q, false, true); },
      // K17 : marque « domaine » sur les sujets repris du domaine (mise à jour sur place, sans animation).
      origine: function (cles) {
        var o = {}; cles.forEach(function (k) { o[k] = 1; });
        if (Object.keys(o).join('|') === Object.keys(origines).join('|')) return;
        origines = o;
        ul.querySelectorAll('li.etq').forEach(function (li) {
          var k = li.getAttribute('data-cle'), m = li.querySelector('.etq-origine');
          li.classList.toggle('etq-de-domaine', !!o[k]);
          if (o[k] && !m) li.insertBefore(el('span', 'etq-origine', T.dom_marque || ''), li.firstChild);
          else if (!o[k] && m) m.remove();
        });
      },
      // K17 : retrait sans bruit (déplacement d'une entrée du domaine vers les sujets).
      retirerDepuis: function (v) { var i = valeurs.map(norm).indexOf(norm(v)); if (i < 0) return; valeurs.splice(i, 1); saisi = true; rendre(); quandChange(); },
      inspirer: inspirer,
      refuses: function () { return refuses.slice(); },
      vider: vider,
      attente: function () { ul.querySelectorAll('.etq-compte').forEach(function (s) { if (!s.textContent) s.textContent = T.calcul; }); },
      // Passe 3 (P3-15, P9) : jamais de « calcul… » qui reste affiché ; sans réponse, la pastille redevient muette.
      finAttente: function () { ul.querySelectorAll('.etq-compte').forEach(function (s) { if (s.textContent === T.calcul) s.textContent = ''; }); },
      comptes: function (liste) {
        liste.forEach(function (c) { comptes[norm(c.mot || c.nom)] = c; });
        ul.querySelectorAll('li.etq').forEach(function (li) { var c = comptes[li.getAttribute('data-cle')]; if (c) peindre(li, c); });
        majAides();
      },
    };
  }

  document.querySelectorAll('form[data-profil]').forEach(function (form) {
    var T = {};
    try { T = JSON.parse(form.getAttribute('data-textes') || '{}'); } catch (e) {}
    window.AuxTextesProfil = T;   // P8-20 : le jour du mail suit le menu (fin du fichier)
    var etat = form.querySelector('[data-etat-envoi]');
    var champs = {};
    var modifie = false, envoi = false;
    var tmC, ctrl, coord = null;
    // Passe 3 (P3-03 et P3-18, 01/12/2026) : enregistrement automatique dans la base, 700 ms après chaque changement
    // (pastille ajoutée ou retirée, commune retenue, bouton coché), avec « Enregistré » à côté. Une commune tapée mais pas
    // encore retenue ne part pas. En cas d'échec, deux nouvelles tentatives, et la saisie reste gardée dans le navigateur.
    var auto = form.getAttribute('data-auto') === '1';
    if (auto) form.classList.add('auto');
    var departRetenu = false, tmS = null, enCours = null, encore = false, echecs = 0;
    // G2 (passe C4, 25/12/2026, Z7-11) : le trajet enregistré revenait à une valeur précédente. Chaque envoi dit désormais quels
    // champs la page a changés (_changes) et quand elle a été ouverte (_vu) : un champ resté tel que la page l'a reçu ne
    // réécrit jamais une valeur enregistrée depuis par une autre page, un autre onglet ou un envoi parti plus tôt.
    var vuLe = Date.now(), changes = {};
    function noterChange(nom) { if (nom) changes[nom] = 1; }
    function dater(fd) { fd.set('_seq', String(Math.max(Date.now(), vuLe))); fd.set('_vu', String(vuLe)); fd.set('_changes', Object.keys(changes).join(',')); }
    var etatAuto = form.querySelector('[data-etat-auto]') || etat;
    // P8-09 (passe 8, 02/12/2026) : trajet et jour du mail perdus en quittant la page dans les 5 à 8 s de l'enregistrement
    // (P7, P10). Un choix (case, bouton, liste, pastille) part tout de suite ; seule une frappe continue attend 700 ms.
    function sauverPlus(vite) { if (!auto || envoi) return; clearTimeout(tmS); tmS = setTimeout(function () { tmS = null; sauverAuto(); }, vite ? 0 : 700); }
    function sauverAuto() {
      if (envoi) return;
      if (enCours) { encore = true; return; }
      var fd = new FormData(form);
      fd.delete('section'); fd.delete('action');
      if (form.querySelector('[data-depart]') && !departRetenu) fd.delete('depart');
      if (form.hasAttribute('data-suivre-exception')) fd.set('suivre_exception', '1');
      dater(fd);
      if (etatAuto) etatAuto.textContent = T.auto_en_cours || '';
      // Une seule sauvegarde à la fois pour toute la page : deux rubriques enregistrées en même temps se réécrivaient
      // l'une l'autre (chaque enregistrement relit le profil puis l'écrit en entier).
      var file = window.__auxFileAuto || Promise.resolve();
      enCours = window.__auxFileAuto = file.catch(function () {}).then(function () { return fetch('/api/profil-auto', { method: 'POST', body: fd, credentials: 'same-origin' }); })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          if (!j || !j.ok) throw new Error('enregistrement');
          echecs = 0;
          if (!encore && form.__oublierAttente) form.__oublierAttente();
          Object.keys(champs).forEach(function (k) { champs[k].enregistre(); });
          if (form.__oublierDepart && departRetenu) form.__oublierDepart();
          form.__modifie = false; modifie = false;
          // P6-05 : « Enregistré » seulement quand plus rien n'attend ; sinon il annonçait l'enregistrement d'un choix ancien.
          if (etatAuto && !encore) { etatAuto.textContent = T.auto_ok || ''; anim(etatAuto, [{ opacity: .3 }, { opacity: 1 }], { d: 260 }); }
          // P4-23 (passe 4, 02/12/2026) : la langue s'enregistre seule comme le reste ; la page se recharge dans la langue
          // choisie une fois toutes les sauvegardes en file terminées (le serveur a posé le cookie de langue).
          var choixLangue = form.querySelector('select[name=langue]');
          if (choixLangue && choixLangue.value !== (document.documentElement.lang || '').slice(0, 2)) {
            if (etatAuto && T.langue_rechargement) etatAuto.textContent = T.langue_rechargement;
            (window.__auxFileAuto || Promise.resolve()).catch(function () {}).then(function () { setTimeout(function () { location.reload(); }, 400); });
          }
        })
        .catch(function () {
          echecs++;
          // P4-17 (passe 4, 02/12/2026) : « Pas encore enregistré, nouvel essai dans un instant » inquiétait dès un seul raté
          // (P4). Le premier échec se retente sans rien dire (« Enregistrement… » reste affiché) ; le message, plus calme,
          // ne vient qu'au deuxième échec de suite, et les essais continuent tant que la page est ouverte.
          if (etatAuto && echecs >= 2) etatAuto.textContent = T.auto_echec || '';
          if (echecs <= 6) setTimeout(sauverPlus, Math.min(3000 * echecs, 30000));
        })
        .then(function () { enCours = null; if (encore) { encore = false; sauverPlus(true); } });
    }

    // P7-10 (passe 7, 02/12/2026) : le jour du mail changé juste après le trajet revenait à lundi après rechargement :
    // l'enregistrement attendait encore (700 ms, ou la fin du précédent) quand la page a été quittée. Une modification qui
    // n'est pas encore partie part à la sortie de la page, par sendBeacon (le navigateur la livre même page fermée).
    window.addEventListener('pagehide', function () {
      if (!auto || envoi || !(form.__modifie || encore || tmS)) return;
      clearTimeout(tmS); tmS = null;
      var fd = new FormData(form); fd.delete('section'); fd.delete('action');
      if (form.querySelector('[data-depart]') && !departRetenu) fd.delete('depart');
      if (form.hasAttribute('data-suivre-exception')) fd.set('suivre_exception', '1');
      dater(fd);
      try { navigator.sendBeacon('/api/profil-auto', fd); } catch (e) {}
      garderAttente();
    });
    // P9-08 (passe 9, 03/12/2026) : quatre testeurs ont quitté ou rechargé la page pendant « Enregistrement… » ; leur choix
    // partait bien (sendBeacon), mais la page suivante s'affichait avant qu'il soit écrit : jour du mail revenu à lundi,
    // ils l'ont cru perdu et l'ont refait. Les choix en attente (listes, boutons, cases) sont gardés dans l'onglet ; la page
    // rouverte dans la minute les remet à l'écran et les renvoie, puis les oublie une fois enregistrés.
    var cleAttente = 'aa-attente-' + (form.getAttribute('data-profil') || '') + '-' + (form.getAttribute('data-compte') || '');
    function controlesSimples() { return [].slice.call(form.querySelectorAll('select[name], input[type=radio][name], input[type=checkbox][name]')).filter(function (x) { return !x.closest('.etq-saisie') && !x.disabled; }); }
    function garderAttente() {
      try { sessionStorage.setItem(cleAttente, JSON.stringify({ t: Date.now(), v: controlesSimples().map(function (x) { return [x.name, x.type === 'select-one' ? x.value : x.value, x.type === 'select-one' ? null : x.checked]; }) })); } catch (e) {}
    }
    function oublierAttente() { try { sessionStorage.removeItem(cleAttente); } catch (e) {} }
    form.__oublierAttente = oublierAttente;
    function reprendreAttente() {
      var a = null; try { a = JSON.parse(sessionStorage.getItem(cleAttente) || 'null'); } catch (e) {}
      if (!a || !a.v || Date.now() - a.t > 60000) { oublierAttente(); return; }
      var change = false, ctl = controlesSimples();
      a.v.forEach(function (x) {
        ctl.forEach(function (c) {
          if (c.name !== x[0]) return;
          // Comparé à la valeur servie par la page (defaultSelected, defaultChecked), pas à l'affichage : au rechargement, le
          // navigateur remet lui-même le choix à l'écran alors que la base ne l'a pas encore.
          if (c.tagName === 'SELECT') {
            var servi = [].slice.call(c.options).find(function (o) { return o.defaultSelected; });
            if ((servi ? servi.value : c.options[0] && c.options[0].value) !== x[1]) { c.value = x[1]; change = true; }
          } else if (c.value === x[1] && c.defaultChecked !== x[2]) { c.checked = x[2]; change = true; }
        });
      });
      // G2 (passe C4) : les choix repris datent de leur saisie (a.t), pas de la réouverture : s'ils ont été remplacés depuis
      // (autre onglet, envoi plus récent), la base garde le plus récent.
      if (change) { vuLe = Math.min(vuLe, a.t); marquer(); sauverPlus(true); } else oublierAttente();
    }
    function marquer() { form.__modifie = true; if (!modifie && etat) { modifie = true; etat.textContent = T.non_enregistre; } }
    form.__preparer = function () { Object.keys(champs).forEach(function (k) { champs[k].vider(); champs[k].oublier(); }); };
    function changement() { if (majDomaines) majDomaines(); marquer(); majCompteurVide(); planifier(); sauverPlus(true); }
    var majDomaines = null;
    form.querySelectorAll('.champ-etiquettes').forEach(function (div) { var nom = div.getAttribute('data-champ'); champs[nom] = etiquettes(div, T, function () { noterChange(nom); changement(); }, function () { return champs; }); });
    // 15/12/2026 : domaine repris comme sujet. Des inscrits avaient rempli leur domaine (« Economic history », « Droit ») et
    // aucun sujet : agenda vide, puisqu'il se remplit par les sujets. Tant que la personne n'a saisi aucun sujet elle-même,
    // chaque domaine précis est ajouté aux sujets (pastille retirable d'un clic) avec une phrase qui dit pourquoi ; un
    // domaine trop large (src/lib/discipline-large.ts, liste dans T.dom_larges) est seulement proposé, avec une invite à
    // le préciser. Un domaine retiré des sujets n'y est jamais remis d'office.
    if (champs.discipline && champs.mots && T.dom_pourquoi) (function () {
      var D = champs.discipline, M = champs.mots, LARGES = T.dom_larges || [];
      var large = function (v) { return LARGES.indexOf(norm(v)) >= 0; };
      // 18/12/2026 : un statut tapé dans le domaine (« Doctorante en droit », « MCF ») n'est jamais repris en sujet :
      // il est retiré en tête (src/lib/discipline-large.ts, sansStatut) ; un statut seul ne donne aucun domaine.
      var STATUT = null; try { STATUT = T.dom_statut ? new RegExp(T.dom_statut, 'iu') : null; } catch (e) { STATUT = null; }
      var sansStatut = function (v) { return STATUT ? String(v || '').replace(STATUT, '').trim() : String(v || '').trim(); };
      var repris = {}, ecartes = {}, occupe = false;
      var bloc = el('div', 'prop-domaines'); bloc.hidden = true; bloc.setAttribute('data-prop-domaines', '');
      // Juste sous les pastilles des sujets qu'il commente (placé après le champ, il tombait sous les suggestions, loin des pastilles).
      var divMots = form.querySelector('.champ-etiquettes[data-champ=mots]');
      var ulMots = divMots.querySelector('ul.etiquettes');
      if (ulMots) ulMots.after(bloc); else divMots.after(bloc);
      var reprendre = function (d) { repris[norm(d)] = d; delete ecartes[norm(d)]; if (!M.ajouterDepuis(d)) delete repris[norm(d)]; };
      // G7 (passe C4, 25/12/2026, Z1, Z2, Z4, Z5) : la phrase qui explique le domaine repris disparaissait dès le premier sujet
      // tapé, et la pastille restait seule, lue comme un doublon ; un domaine ajouté ensuite n'était ni repris ni proposé
      // (« Droit public recopié, Droit de l'environnement non »). La phrase reste tant qu'un domaine figure dans les sujets, et
      // un domaine qui n'y est pas est toujours proposé d'un clic (sauf s'il en a été retiré).
      function rendreBloc(ds, propres) {
        bloc.textContent = '';
        var cles = M.valeurs().map(norm);
        if (ds.some(function (d) { return cles.indexOf(norm(d)) >= 0; })) bloc.appendChild(el('p', 'prop-domaines-texte', T.dom_pourquoi));
        var aProposer = ds.filter(function (d) { return cles.indexOf(norm(d)) < 0 && !(propres && ecartes[norm(d)]); });
        aProposer.forEach(function (d) { if (large(d)) bloc.appendChild(el('p', 'prop-domaines-texte', fmt(T.dom_large, { x: d }))); });
        if (aProposer.length) {
          if (propres && T.dom_reprendre && !aProposer.some(large)) bloc.appendChild(el('p', 'prop-domaines-texte', T.dom_reprendre));
          var box = el('div', 'etq-voisins prop-domaines-choix'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', T.dom_reprendre || '');
          aProposer.forEach(function (d) {
            var b = el('button', '', '+ ' + d); b.type = 'button'; b.setAttribute('data-domaine', d);
            b.setAttribute('aria-label', fmt(T.dom_ajouter, { x: d }));
            b.addEventListener('click', function () { reprendre(d); var s = document.getElementById('mots-saisie'); if (s) s.focus(); });
            box.appendChild(b);
          });
          bloc.appendChild(box);
        }
        bloc.hidden = !bloc.childNodes.length;
      }
      // K17 (28/12/2026) : 7 vrais inscrits sur 11 avaient mis dans le domaine une liste de 2 à 5 entrées, souvent des sujets
      // (cadrage/k16-classement/vrais-inscrits.md, H7). À partir de 3 entrées, une ligne sous le domaine dit ce qu'il attend
      // et propose d'un clic de garder la première comme domaine et de passer les autres dans les sujets.
      var blocListe = el('div', 'prop-domaines prop-domaines-liste'); blocListe.hidden = true; blocListe.setAttribute('data-dom-liste', '');
      var divDom = form.querySelector('.champ-etiquettes[data-champ=discipline]');
      var ulDom = divDom && divDom.querySelector('ul.etiquettes');
      if (ulDom) ulDom.after(blocListe); else if (divDom) divDom.appendChild(blocListe);
      function rendreListe(ds) {
        blocListe.textContent = '';
        if (ds.length < 3 || !T.dom_liste) { blocListe.hidden = true; return; }
        blocListe.appendChild(el('p', 'prop-domaines-texte', T.dom_liste));
        var bt = el('button', 'bouton discret', fmt(T.dom_deplacer, { x: ds[0] })); bt.type = 'button';
        bt.addEventListener('click', function () {
          var bruts = D.valeurs();
          bruts.slice(1).forEach(function (v) { var x = sansStatut(v); if (x) M.ajouterDepuis(x); D.retirerDepuis(v); });
          var s0 = document.getElementById('mots-saisie'); if (s0) s0.focus();
        });
        blocListe.appendChild(bt);
        blocListe.hidden = false;
      }
      majDomaines = function () {
        if (occupe) return;
        occupe = true;
        try {
          var ds = D.valeurs().map(sansStatut).filter(Boolean), cles = M.valeurs().map(norm), cleDs = ds.map(norm);
          Object.keys(repris).forEach(function (k) { if (cles.indexOf(k) < 0) { ecartes[k] = 1; delete repris[k]; } });
          // K17 (aveugle A2, 28/12/2026) : un domaine retiré laissait son sujet repris d'office ; il part avec lui.
          Object.keys(repris).forEach(function (k) { if (cleDs.indexOf(k) < 0 && D.valeurs().map(sansStatut).map(norm).indexOf(k) < 0) { var v = repris[k]; delete repris[k]; if (M.retirerDepuis) M.retirerDepuis(v); } });
          cles = M.valeurs().map(norm);
          // Un sujet identique à un domaine (repris avant un rechargement de la page) ne compte pas comme un sujet à soi.
          var propres = M.valeurs().filter(function (v) { return !repris[norm(v)] && cleDs.indexOf(norm(v)) < 0; });
          if (!ds.length) { bloc.hidden = true; bloc.textContent = ''; return; }
          if (!propres.length) ds.forEach(function (d) { var k = norm(d); if (!large(d) && !ecartes[k] && !repris[k] && cles.indexOf(k) < 0) reprendre(d); });
          rendreBloc(ds, propres.length > 0);
          M.origine && M.origine(M.valeurs().map(norm).filter(function (k) { return cleDs.indexOf(k) >= 0; }));
          rendreListe(ds);
        } finally { occupe = false; }
      };
      setTimeout(majDomaines, 0);
    })();
    // Une saisie retrouvée (rechargement, retour arrière) compte comme une modification non enregistrée.
    if (Object.keys(champs).some(function (k) { return champs[k].restaure; })) setTimeout(function () { Object.keys(champs).forEach(function (k) { if (champs[k].restaure) noterChange(k); }); changement(); }, 0);
    form.addEventListener('change', function (e) { if (!e.target.closest('.etq-saisie')) { noterChange(e.target.name); changement(); } });
    if (auto) reprendreAttente();
    form.addEventListener('input', function (e) { if (!e.target.closest('.etq-saisie') && e.target.type === 'text') marquer(); });

    // Point de départ : la commune retenue est confirmée tout de suite (F14).
    var depart = form.querySelector('[data-depart]');
    var etatDepart = form.querySelector('[data-etat-depart]');
    if (depart && etatDepart) {
      var dernierLieu = depart.value.trim(), tmL, ctrlLieu = null, choixLieu = null, envoyerApres = false, enRecherche = false;
      var viderChoix = function () { if (choixLieu) { choixLieu.remove(); choixLieu = null; } };
      // Nom de la commune sans son département (« Lyon (Rhône) » → « Lyon »), comparé sans accents ni majuscules.
      var memeNom = function (tape, libelle) { return norm(tape) === norm(String(libelle).replace(/\s*\([^)]*\)\s*$/, '')) || norm(tape) === norm(libelle); };
      // La commune retenue en dernier (texte du champ à ce moment) : la première lettre tapée ensuite la remplace (P6-04).
      var nomRetenu = depart.value.trim() && depart.value === (depart.defaultValue || '') && etatDepart.textContent.trim() ? depart.value : '';
      // Communes à toucher sous le champ ; rien n'est retenu sans un choix.
      var proposerLieux = function (liste) {
        etatDepart.textContent = T.lieu_choix || '';
        choixLieu = el('div', 'etq-voisins choix-lieu'); choixLieu.setAttribute('role', 'group'); choixLieu.setAttribute('aria-label', T.lieu_choix || '');
        liste.forEach(function (x) {
          var b = el('button', '', x.libelle); b.type = 'button';
          // Le doigt qui touche une commune ne fait pas perdre le focus du champ (sinon la perte du focus relance une recherche).
          b.addEventListener('pointerdown', function (e) { e.preventDefault(); });
          b.addEventListener('click', function () {
            depart.value = x.libelle; dernierLieu = x.libelle; nomRetenu = x.libelle; coord = { lat: x.lat, lon: x.lon, libelle: x.libelle }; ecrireStock(cleDepart, { base: baseDepart, v: x.libelle }); departRetenu = true; sauverPlus();
            viderChoix(); etatDepart.classList.remove('erreur'); etatDepart.textContent = fmt(T.lieu_retenu, { lieu: x.libelle }); planifier(); marquer();
            anim(etatDepart, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { d: 320 });
          });
          choixLieu.appendChild(b);
        });
        etatDepart.after(choixLieu);
      };
      var chercher = function () {
        var q = depart.value.trim();
        if (q.length < 2 || q === dernierLieu) return;
        dernierLieu = q; enRecherche = true;
        etatDepart.textContent = T.lieu_cherche;
        // R39 : la recherche précédente est abandonnée quand une nouvelle part.
        if (ctrlLieu) ctrlLieu.abort();
        ctrlLieu = 'AbortController' in window ? new AbortController() : null;
        fetch('/api/lieu?q=' + encodeURIComponent(q), ctrlLieu ? { signal: ctrlLieu.signal } : {}).then(function (r) { return r.json(); }).then(function (j) {
          enRecherche = false;
          if (depart.value.trim() !== q) return;
          viderChoix();
          // Plusieurs communes possibles (« Clermont ») : la personne choisit, rien n'est retenu à sa place (test T4).
          if (j.choix && j.choix.length) { proposerLieux(j.choix); return; }
          // P6-04 (passe 6, 02/12/2026) : un texte abîmé (« Clermont-FerrandClerm… », « lermont-Ferrand ») était ramené tout
          // seul à la commune la plus proche et retenu sans choix. La commune n'est retenue d'office que si le texte tapé est
          // exactement son nom (accents et majuscules mis à part) ; sinon elle est proposée, à toucher.
          if (j.trouve && memeNom(q, j.trouve.libelle)) {
            coord = j.trouve; etatDepart.textContent = fmt(T.lieu_retenu, { lieu: j.trouve.libelle }); planifier(); departRetenu = true; nomRetenu = q; sauverPlus();
            // « Continuer » touché avant la fin de la recherche : l'envoi repart une fois la commune retenue.
            if (envoyerApres) { envoyerApres = false; setTimeout(function () { if (form.requestSubmit) form.requestSubmit(); else form.submit(); }, 0); }
            // MO3 : la commune retenue monte de 8 px et apparaît, sous le champ, sans rien pousser.
            anim(etatDepart, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { d: 320 });
          }
          else if (j.trouve) { envoyerApres = false; proposerLieux([j.trouve]); }
          // P9-10 (passe 9) : « Clermont-Fer » affichait « Ce lieu n'a pas été trouvé » en pleine frappe. Pendant la saisie, rien ;
          // l'échec n'est dit qu'une fois le champ quitté ou à l'envoi.
          else { var dire0 = envoyerApres || document.activeElement !== depart; envoyerApres = false; etatDepart.textContent = dire0 ? T.lieu_introuvable : ''; if (!dire0) dernierLieu = ''; }
        }).catch(function (e) { enRecherche = false; envoyerApres = false; if (!e || e.name !== 'AbortError') etatDepart.textContent = ''; });
      };
      // Tests à l'aveugle du 01/12/2026 (T2, T3) : un rechargement effaçait la commune tapée (les pastilles, elles, étaient
      // gardées). Même brouillon d'onglet que les pastilles, abandonné si la valeur enregistrée a changé entre-temps.
      var cleDepart = 'aux-aguets-saisie:' + (form.getAttribute('data-compte') || '') + ':' + location.pathname + ':depart', baseDepart = depart.value;
      try {
        var bd = lireStock(cleDepart);
        if (bd && bd.base === baseDepart && bd.v && bd.v !== depart.value) { depart.value = bd.v; dernierLieu = ''; setTimeout(function () { marquer(); chercher(); }, 0); }
        else if (bd) oublierStock(cleDepart);
      } catch (e) {}
      form.addEventListener('submit', function () { oublierStock(cleDepart); });
      form.__oublierDepart = function () { oublierStock(cleDepart); baseDepart = depart.value; };
      // Passe 3 (P3-03, P8) : « Continuer » acceptait un départ vide, et l'agenda se remplissait de « trajet non calculé ».
      // Sur l'écran du trajet de l'accueil, la commune est demandée (« Passer cet écran » reste possible, c'est un choix).
      if (form.getAttribute('data-depart-requis') === '1') form.addEventListener('submit', function (e) {
        if (depart.value.trim()) return;
        e.preventDefault(); e.stopImmediatePropagation();
        etatDepart.textContent = T.depart_requis || T.lieu_a_choisir || '';
        etatDepart.classList.add('erreur');
        depart.setAttribute('aria-invalid', 'true');
        depart.focus();
      }, true);
      depart.addEventListener('input', function () { etatDepart.classList.remove('erreur'); depart.removeAttribute('aria-invalid'); });
      depart.addEventListener('input', function () { clearTimeout(tmL); coord = null; tmL = setTimeout(chercher, 500);
        // Le texte change : la commune annoncée « Retenu : … » et les communes proposées ne valent plus pour lui.
        if (departRetenu || choixLieu) { viderChoix(); etatDepart.textContent = ''; }
        departRetenu = false; nomRetenu = ''; ecrireStock(cleDepart, { base: baseDepart, v: depart.value }); });
      // Envoi pendant qu'un choix de commune attend : on ne retient rien à la place de la personne.
      form.addEventListener('submit', function (e) {
        if (!choixLieu) return;
        e.preventDefault(); e.stopImmediatePropagation();
        etatDepart.textContent = T.lieu_a_choisir || T.lieu_choix || '';
        var b = choixLieu.querySelector('button'); if (b) b.focus();
      }, true);
      depart.addEventListener('blur', function () { clearTimeout(tmL); chercher(); });
      // P6-04 (passe 6) : « Continuer » touché pendant la frappe envoyait le texte tel quel, et le serveur le ramenait à la
      // commune la plus proche (« ermont-Ferrand » devenait Ermont, Val-d'Oise). Un texte qui n'est pas une commune retenue
      // part d'abord en recherche : retenu d'office s'il est exactement un nom de commune (l'envoi suit), proposé sinon.
      form.addEventListener('submit', function (e) {
        var v = depart.value.trim();
        if (!v || departRetenu || choixLieu || v === String(baseDepart).trim()) return;
        e.preventDefault(); e.stopImmediatePropagation();
        clearTimeout(tmL);
        envoyerApres = true;
        if (v !== dernierLieu) { chercher(); return; }
        // Déjà cherché : réponse encore en route (l'envoi suivra), ou commune introuvable.
        if (!enRecherche) { envoyerApres = false; etatDepart.textContent = T.lieu_introuvable; depart.focus(); }
      }, true);
      // P5-11 (passe 5) : en revenant sur l'écran du trajet, la nouvelle saisie s'ajoutait à l'ancienne (« LyonLyon »). La
      // parade de la passe 5 sélectionnait tout le champ au focus, un instant APRÈS (setTimeout) : au téléphone, la première
      // lettre tapée arrivait avant la sélection, qui l'avalait (« lermont-Ferrand », P6-04) ; et toucher un champ déjà actif
      // ne sélectionnait rien (« Clermont-FerrandClermont-Ferrand », puis « lieu introuvable »). P6-04 (passe 6) : plus de
      // sélection à retardement. Tant que le champ contient la commune retenue, la première lettre tapée la remplace, au
      // moment même de la frappe (beforeinput), quel que soit l'endroit du curseur ; effacer ou corriger reste normal.
      depart.addEventListener('beforeinput', function (e) {
        if (!nomRetenu || depart.value !== nomRetenu) return;
        if (!/^insert(Text|ReplacementText|FromPaste|FromDrop|CompositionText)$/.test(e.inputType || '')) return;
        if (depart.selectionStart !== depart.selectionEnd) return;   // une sélection est déjà remplacée par le navigateur
        depart.setSelectionRange(0, depart.value.length);
      });
      depart.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter') return;
        e.preventDefault(); clearTimeout(tmL); chercher();
        var champs2 = [].slice.call(form.querySelectorAll('input:not([type=hidden]), select, button, textarea')).filter(function (x) { return !x.disabled && x.offsetParent !== null; });
        var suivant = champs2[champs2.indexOf(depart) + 1]; if (suivant) suivant.focus();
      });
    }

    // Compteurs en direct : même tri que la liste (F02).
    // A7 (accueil) : « 34 événements pour toi », recalculé à chaque sujet, personne ou trajet changé.
    var compteurEl = form.querySelector('[data-compteur]');
    // P4-17 (passe 4, 02/12/2026) : « Aucun pour l'instant : ajoute un domaine ou un sujet » restait affiché après l'ajout
    // d'un domaine (P8, P9) : le domaine ne comptait pas comme saisi, et le message attendait la réponse du serveur. Il est
    // recalculé tout de suite à chaque ajout ou retrait, le nombre suit à la réponse.
    function rempliDe() {
      return !!((champs.mots && champs.mots.valeurs().length) || (champs.suivies && champs.suivies.valeurs().length)
        || (champs.discipline && champs.discipline.valeurs().length) || (!champs.mots && !champs.suivies && !champs.discipline));
    }
    function majCompteurVide() {
      if (!compteurEl || !compteurEl.classList.contains('zero')) return;
      var d = compteurEl.dataset;
      compteurEl.textContent = rempliDe() && d.zeroAvec ? d.zeroAvec : d.zero;
    }
    // F5 (passe C3, 24/12/2026) : une réponse arrivée après un nouveau clic (pendant les 350 ms d'attente du suivant) prenait
    // la durée cochée à son arrivée : le nombre de 1 h s'affichait sous « 3 h », et l'écart suivant se calculait sur lui.
    // Chaque changement périme la requête en cours ; la durée de l'écart est celle de la requête.
    var seqC = 0;
    function planifier() { if (!champs.mots && !champs.suivies && !compteurEl) return; seqC++; clearTimeout(tmC); tmC = setTimeout(compter, 350); }
    function libDuree() {
      var duree = form.querySelector('input[name=temps_max]:checked');
      return duree ? String((duree.closest('label') || duree.parentNode).textContent || '').trim() : '';
    }
    function compter() {
      var monSeq = ++seqC, libDemande = libDuree();
      var fd = new FormData(form);
      // Un champ absent de l'écran n'est pas envoyé : le serveur prend alors ce qui est enregistré.
      var corps = {};
      if (champs.mots) corps.sujets = champs.mots.valeurs();
      // C1, C2 : suggestions de sujets, seulement là où le champ des sujets est à l'écran.
      if (champs.mots) { corps.inspirer = true; corps.dernier = dernierAjout; corps.refuses = champs.mots.refuses(); }
      if (champs.suivies) corps.suivies = champs.suivies.valeurs();
      if (champs.discipline) corps.disciplines = champs.discipline.valeurs();
      // LOG02 (revue du 14/12/2026) : les laboratoires saisis sur le même écran comptent aussi (rubrique « De ton laboratoire »).
      if (fd.has('labos_presents')) corps.labos = fd.getAll('labos_json').filter(function (x) { return x; });
      ['transport', 'temps_max', 'temps_exception', 'format'].forEach(function (k) { if (fd.has(k)) corps[k] = fd.get(k); });
      // D2 (22/12/2026) : la case « Sans TGV » change les temps de train, le compteur la suit.
      if (fd.has('sans_tgv_present')) corps.sans_tgv = fd.get('sans_tgv') === 'oui';
      if (corps.temps_max && corps.temps_exception && Number(corps.temps_exception) < Number(corps.temps_max)) corps.temps_exception = corps.temps_max;
      if (form.querySelector('[name=types_presents]')) corps.types = fd.getAll('types');
      if (coord) { corps.lat = coord.lat; corps.lon = coord.lon; }
      if (ctrl) ctrl.abort();
      ctrl = 'AbortController' in window ? new AbortController() : null;
      if (champs.mots) champs.mots.attente();
      var garde = setTimeout(function () { if (ctrl) ctrl.abort(); if (champs.mots) champs.mots.finAttente(); }, 15000);
      fetch('/api/compter', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps), signal: ctrl ? ctrl.signal : undefined })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          clearTimeout(garde);
          if (monSeq !== seqC) return;
          if (!j) { if (champs.mots) champs.mots.finAttente(); return; }
          if (champs.mots) champs.mots.comptes(j.sujets || []);
          if (champs.mots) champs.mots.inspirer(j.suggestions || []);
          if (champs.suivies) champs.suivies.comptes(j.noms || []);
          if (compteurEl && typeof j.pour_toi === 'number') {
            var n = j.pour_toi, d = compteurEl.dataset;
            var avant = compteurEl.textContent;
            var rempli = rempliDe();
            var partout = j.avec_trajet === false && d.nPartout;
            compteurEl.textContent = n === 0 ? (rempli && d.zeroAvec ? d.zeroAvec : d.zero) : n === 1 ? (partout ? d.unPartout : d.un) : fmt(partout ? d.nPartout : d.n, { n: n });
            compteurEl.classList.toggle('zero', n === 0);
            // D14 (tests C1) : dans les réglages du trajet, l'écart avec la durée d'avant, et la raison quand il n'y en a pas.
            if ('trajetEffet' in d) {
              var lib = libDemande;
              if (typeof compteurEl.__n === 'number' && compteurEl.__duree && lib && compteurEl.__duree !== lib) {
                var ecart = n - compteurEl.__n;
                compteurEl.textContent += ' ' + fmt(ecart > 0 ? d.plus : ecart < 0 ? d.moins : d.pareil, { n: Math.abs(ecart), avant: compteurEl.__duree });
              }
              compteurEl.__n = n; compteurEl.__duree = lib;
            }
            if (avant && avant !== compteurEl.textContent) anim(compteurEl, [{ opacity: .4, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { d: 260 });
          }
          // Les compteurs allongent la section : la confirmation d'enregistrement reste sous les yeux.
          var conf = form.querySelector('#enregistre');
          if (conf && !conf.dataset.vu && location.hash === '#enregistre') { conf.dataset.vu = '1'; conf.scrollIntoView({ block: 'center' }); }
        }).catch(function (e) { clearTimeout(garde); if (champs.mots && !(e && e.name === 'AbortError' && ctrl && !ctrl.signal.aborted)) champs.mots.finAttente(); });
    }
    // P6-12 (repris le 21/12/2026) : depuis D14, la phrase du trajet s'allonge au premier changement de durée (« … Autant
    // qu'avec 2 h : … ») et passait de 1 à 3 lignes au téléphone : les durées du trajet exceptionnel, juste dessous,
    // descendaient de 21 à 42 px sous le doigt. La phrase garde d'avance la hauteur de sa forme la plus longue, mesurée à la
    // largeur réelle (rien n'est réservé quand tout tient sur une ligne, sur ordinateur).
    function reserverTrajet() {
      if (!compteurEl || !('trajetEffet' in compteurEl.dataset)) return;
      var d = compteurEl.dataset, t = compteurEl.textContent;
      compteurEl.style.minHeight = '';
      var h0 = compteurEl.getBoundingClientRect().height, h = 0;
      [d.zero, d.zeroAvec, d.n && fmt(d.n, { n: 9999 })].forEach(function (base) {
        if (!base) return;
        [d.plus, d.moins, d.pareil].forEach(function (s) {
          if (!s) return;
          compteurEl.textContent = base + ' ' + fmt(s, { n: 9999, avant: '30 min' });
          h = Math.max(h, compteurEl.getBoundingClientRect().height);
        });
      });
      compteurEl.textContent = t;
      if (h > h0 + 1) compteurEl.style.minHeight = Math.ceil(h) + 'px';
    }
    reserverTrajet();
    var tmR = null, largeurR = window.innerWidth;
    window.addEventListener('resize', function () { if (window.innerWidth === largeurR) return; largeurR = window.innerWidth; clearTimeout(tmR); tmR = setTimeout(reserverTrajet, 200); });
    // D16 (tests C1) : le nombre du trajet est déjà dans la page (réglages) : pas de second calcul à l'ouverture, il ne
    // repart qu'au premier changement.
    var dejaCompte = compteurEl && compteurEl.dataset.initial != null && compteurEl.dataset.initial !== '' && !champs.mots && !champs.suivies;
    if (dejaCompte) {
      compteurEl.__n = Number(compteurEl.dataset.initial);
      compteurEl.__duree = libDuree();
    } else if (!compteurEl && (champs.mots || champs.suivies) && Object.keys(champs).every(function (k) {
      // AFF-R1 (21/12/2026) : sujets et personnes déjà comptés par la page : même règle que D16, pas de second calcul à
      // l'ouverture, il repart au premier changement.
      var c = champs[k]; return (c.genre !== 'sujets' && c.genre !== 'noms') || (c.pret && c.pret());
    })) { /* déjà peint */ } else if (champs.mots || champs.suivies || compteurEl) compter();
    // Une requête en cours est annulée avant de quitter la page (sinon Safari la signale comme une erreur).
    window.addEventListener('pagehide', function () { clearTimeout(tmC); if (ctrl) ctrl.abort(); });

    // P7-10 : l'envoi du formulaire porte l'heure de la saisie (039), il passe devant tout enregistrement plus ancien.
    function poserSeq() { var s = form.querySelector('input[name=_seq]'); if (!s) { s = document.createElement('input'); s.type = 'hidden'; s.name = '_seq'; form.appendChild(s); } s.value = String(Date.now()); }
    form.addEventListener('submit', function (e) {
      if (envoi) { e.preventDefault(); return; }
      poserSeq();
      // Tests à l'aveugle du 01/12/2026 (T1 à T5) : dans les réglages, un bouton par rubrique, et une rubrique modifiée
      // mais pas enregistrée était perdue sans un mot en en enregistrant une autre. Les autres rubriques modifiées
      // partent d'abord (dans l'ordre de la page), puis celle-ci, comme avant.
      var autres = [].slice.call(document.querySelectorAll('form[data-profil]')).filter(function (f) { return f !== form && f.__modifie; });
      if (autres.length && !e.defaultPrevented) {
        e.preventDefault();
        var b0 = form.querySelector('button[type=submit]');
        if (b0) { b0.style.minInlineSize = b0.offsetWidth + 'px'; b0.setAttribute('aria-busy', 'true'); b0.textContent = T.enregistrement; }
        envoi = true;
        autres.reduce(function (p, f) {
          return p.then(function () {
            if (f.__preparer) f.__preparer();
            return fetch(f.getAttribute('action') || location.pathname, { method: 'POST', body: new FormData(f), credentials: 'same-origin' })
              .then(function () { f.__modifie = false; });
          });
        }, Promise.resolve()).catch(function () {}).then(function () {
          envoi = false; form.__preparer();
          HTMLFormElement.prototype.submit.call(form);
        });
        return;
      }
      // P6-05 (passe 6, 02/12/2026) : 3 h et « Voiture » choisis à l'accueil, puis 2 h et Train dans l'agenda (P2, P5). Un
      // enregistrement automatique parti AVANT le choix (commune retenue : il emportait encore 2 h) était toujours en route
      // quand « Continuer » partait ; le serveur, chargé, finissait le plus ancien en dernier et réécrivait 2 h par-dessus 3 h.
      // « Continuer » attend désormais la fin de l'enregistrement en cours (8 s au plus) ; l'envoi du formulaire, qui porte
      // tous les choix affichés, passe donc toujours en dernier. Une sauvegarde encore en attente n'a plus à partir.
      if (auto && enCours && !e.defaultPrevented) {
        e.preventDefault();
        clearTimeout(tmS); encore = false; envoi = true;
        var b1 = form.querySelector('button[type=submit]');
        if (b1) { b1.style.minInlineSize = b1.offsetWidth + 'px'; b1.setAttribute('aria-busy', 'true'); b1.textContent = T.enregistrement; }
        Promise.race([enCours.catch(function () {}), new Promise(function (r) { setTimeout(r, 3000); })]).then(function () {
          form.__modifie = false;
          Object.keys(champs).forEach(function (k) { champs[k].vider(); champs[k].oublier(); });
          HTMLFormElement.prototype.submit.call(form);
        });
        return;
      }
      form.__modifie = false;
      Object.keys(champs).forEach(function (k) { champs[k].vider(); champs[k].oublier(); });
      clearTimeout(tmC); clearTimeout(tmS); if (ctrl) ctrl.abort();
      envoi = true;
      var b = form.querySelector('button[type=submit]');
      if (b) { b.style.minInlineSize = b.offsetWidth + 'px'; b.setAttribute('aria-busy', 'true'); b.textContent = T.enregistrement; }
      if (etat) etat.textContent = T.enregistrement;
    });
    // P8-09 : un enregistrement en route quand on quitte la page part quand même (envoi de sortie, plus récent que lui grâce à
    // _seq) ; seul un enregistrement qui vient d'échouer fait demander confirmation avant de quitter.
    if (auto) window.addEventListener('beforeunload', function (e) { if (envoi) return; if (echecs > 0) { e.preventDefault(); e.returnValue = ''; } });
    // Quitter les réglages avec une rubrique modifiée et pas enregistrée : le navigateur demande confirmation.
    if (document.documentElement.dataset.page === '/reglages' && !window.__gardeReglages) {
      window.__gardeReglages = true;
      window.addEventListener('beforeunload', function (e) {
        var sale = [].slice.call(document.querySelectorAll('form[data-profil]')).some(function (f) { return f.__modifie; });
        if (sale) { e.preventDefault(); e.returnValue = ''; }
      });
    }
    // Retour arrière du navigateur (page restaurée depuis le cache) : le bouton redevient utilisable.
    window.addEventListener('pageshow', function (e) { if (e.persisted) location.reload(); });
  });

  // P4-23 (passe 4, 02/12/2026) : « Enregistrer mes ponts » au milieu de réglages enregistrés seuls (P4, P6, P7, P8). Chaque
  // case cochée ou décochée part 500 ms plus tard (/api/ponts répond en JSON), avec « Enregistré » à côté, et le nombre de
  // ponts cochés du groupe se met à jour. Sans JavaScript, le bouton reste.
  document.querySelectorAll('form[data-ponts-auto]').forEach(function (form) {
    form.classList.add('auto');
    var d = form.dataset, etat = form.querySelector('[data-etat-envoi]'), tm = null, enCours = false, encore = false, echecs = 0;
    function compter() {
      form.querySelectorAll('details.pont-groupe').forEach(function (g) {
        var n = g.querySelector('[data-ponts-compte]');
        if (!n || !n.dataset.modele) return;
        var cases = g.querySelectorAll('input[name=pont]');
        var coches = [].filter.call(cases, function (c) { return c.checked; }).length;
        n.textContent = fmt(n.dataset.modele, { n: coches, total: cases.length });
      });
    }
    function envoyer() {
      if (enCours) { encore = true; return; }
      enCours = true;
      if (etat) etat.textContent = d.enCours || '';
      fetch(form.getAttribute('action'), { method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' }, credentials: 'same-origin' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          if (!j || !j.ok) throw new Error('ponts');
          echecs = 0;
          if (etat) { etat.textContent = d.ok || ''; anim(etat, [{ opacity: .3 }, { opacity: 1 }], { d: 260 }); }
        })
        .catch(function () {
          echecs++;
          if (etat && echecs >= 2) etat.textContent = d.echec || '';
          if (echecs <= 6) setTimeout(envoyer, Math.min(3000 * echecs, 30000));
        })
        .then(function () { enCours = false; if (encore) { encore = false; envoyer(); } });
    }
    form.addEventListener('change', function (e) {
      if (!e.target.matches || !e.target.matches('input[name=pont]')) return;
      compter();
      clearTimeout(tm); tm = setTimeout(envoyer, 500);
    });
    form.addEventListener('submit', function (e) { e.preventDefault(); clearTimeout(tm); envoyer(); });
  });
})();

// P5-13 (passe 5, 02/12/2026) : après le passage du trajet habituel à 3 h ou 5 h, le trajet exceptionnel restait à 2 h ou 3 h,
// donc plus court, sans avertissement (5 testeurs). Il suit tout de suite : jamais moins que le trajet habituel.
// D14 (tests C1, 14/12/2026) : il suivait à la hausse mais pas à la baisse, sans le dire (Y5), et la phrase « passe aussi à
// 5 h » restait affichée après d'autres choix (Y2). Le choix de la personne est retenu : le trajet exceptionnel vaut ce choix,
// ou le trajet habituel s'il est plus long ; la phrase dit chaque fois ce qui est retenu, et s'efface quand on le choisit soi-même.
document.addEventListener('change', function (e) {
  var t = e.target;
  if (!t || !t.form) return;
  var ex = t.form.elements.namedItem('temps_exception');
  if (!ex || !('value' in ex)) return;
  var dit = t.form.querySelector('[data-exception-suit]');
  if (t.name === 'temps_exception') {
    if (t.form.dataset.excAuto === '1') return;
    t.form.dataset.excChoix = String(ex.value || t.value);
    if (dit) dit.textContent = '';
    return;
  }
  if (t.name !== 'temps_max') return;
  var f = t.form;
  if (!f.dataset.excChoix) f.dataset.excChoix = String(ex.value);
  var avantMax = Number(f.dataset.tempsMaxAvant || f.dataset.tempsMaxInitial || 0);
  t.form.dataset.tempsMaxAvant = t.value;
  // Liste déroulante (réglages) ou boutons radio (variante de l'accueil).
  var choix = ex.options ? Array.prototype.slice.call(ex.options) : Array.prototype.slice.call(ex);
  var voulu = Math.max(Number(f.dataset.excChoix), Number(t.value));
  var opt = choix.filter(function (o) { return Number(o.value) >= voulu; }).sort(function (a, b) { return a.value - b.value; })[0];
  if (!opt) return;
  var lib = function (o) { return String(ex.options ? o.textContent : ((o.closest('label') || o.parentNode).textContent || '')).trim(); };
  var modele = '';
  if (String(opt.value) !== String(ex.value)) {
    if (ex.options) ex.value = opt.value; else opt.checked = true;
    f.dataset.excAuto = '1';
    (ex.options ? ex : opt).dispatchEvent(new Event('change', { bubbles: true }));
    f.dataset.excAuto = '';
    modele = Number(opt.value) > Number(f.dataset.excChoix) ? 'data-modele' : 'data-modele-revient';
  } else if (Number(t.value) < avantMax) modele = 'data-modele-reste';
  if (dit) dit.textContent = modele ? String(dit.getAttribute(modele) || '').replace('{duree}', lib(opt)) : '';
});
// P8-20 (passe 8, 03/12/2026) : le jour du mail change dans la même page : les phrases qui le citent suivent aussitôt.
document.addEventListener('change', function (ev) {
  var c = ev.target; if (!c || (c.name !== 'jour_mail' && c.name !== 'recevoir_mail')) return;
  var f = c.form || document; var sel = f.querySelector('select[name=jour_mail]'), non = f.querySelector('input[name=recevoir_mail][value=non]');
  var T = window.AuxTextesProfil; if (!T || !sel) return;
  T.jour_mail = non && non.checked ? '' : (sel.options[sel.selectedIndex] || {}).textContent || T.jour_mail;
  document.dispatchEvent(new Event('aa-jour-mail'));
});
