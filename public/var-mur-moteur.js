// Moteur du mur d'intérêts du Var (14/12/2026 ; repris de cadrage/var-accueil-precis/moteur.js, maquettes O1 à O6).
// Fonctions pures sur les données embarquées dans la page (src/lib/var-accueil.ts, donneesMur) : mur de départ, portes des
// domaines, refus doux, suggestions avec leur provenance, ponts entre deux choix, « Un pont avec… », aperçu des sorties.
// Aucun appel réseau : chaque toucher répond dans la page. Testé sans navigateur par tests/var-mur.test.mjs.
(function (racine) {
  const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’'`]/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

  function creer(D) {
    const N = D.n;
    const nom = (c) => (N[c] ? N[c][0] : c);
    const emoji = (c) => (N[c] ? N[c][1] : '');
    const k = (c) => (N[c] ? N[c][2] : 0);
    const niveau = (c) => c.split('.').length;
    const domaineDe = (c) => c.split('.')[0];
    const l2 = (c) => c.split('.').slice(0, 2).join('.');
    const sousDe = (a, b) => a === b || a.startsWith(b + '.');
    const enfants = {};
    Object.keys(N).forEach((c) => { const p = c.split('.'); if (p.length > 1) (enfants[p.slice(0, -1).join('.')] = enfants[p.slice(0, -1).join('.')] || []).push(c); });
    const fils = (c) => enfants[c] || [];
    const MIN = D.min || 5;

    // Un choix compte s'il est précis : tout sauf un des 24 domaines. Règle unique, partagée avec le serveur
    // (src/lib/var-precis.js, embarqué dans la page avant ce moteur).
    if (!racine.VarPrecis) throw new Error('var-precis.js manquant : la règle du comptage est absente');
    const compte = racine.VarPrecis.compte;
    const nombre = (choix) => choix.filter(compte).length;

    /** Terme trop général (« Musique », « sport ») : code du domaine, sinon null. */
    const general = (q) => { const n = norm(q); return n ? (D.general[n] || null) : null; };

    /** Thèmes précis les plus riches d'un domaine (porte ouverte, refus doux) : thèmes d'abord, puis sous-thèmes. */
    function precisDe(dom, max = 10) {
      const t = fils(dom).filter((c) => k(c) > 0).sort((a, b) => k(b) - k(a));
      const sous = t.flatMap((c) => fils(c).filter((s) => k(s) > 0)).sort((a, b) => k(b) - k(a));
      return [...t.slice(0, Math.ceil(max * 0.6)), ...sous].filter((c, i, a) => a.indexOf(c) === i).slice(0, max);
    }
    /** Mur de départ : un domaine après l'autre, les thèmes les plus riches (jamais deux voisins du même domaine). */
    function murDe(dom, max = 26) {
      if (dom) return precisDe(dom, 18);
      const files = D.dom.map((c) => precisDe(c, 3)).filter((f) => f.length);
      const out = []; for (let i = 0; i < 3; i++) files.forEach((f) => { if (f[i]) out.push(f[i]); });
      return out.slice(0, max);
    }

    // Sorties : texte normalisé (titre et lieu) pour les noms et les textes libres.
    const SO = D.so.map((s, i) => ({ i, t: s[0], ville: s[1], jour: s[2], th: s[3], lieu: s[4], txt: ' ' + norm(s[0] + ' ' + s[4]) + ' ' }));
    const motDans = (txt, t) => { const m = norm(t); return m.length >= 3 && txt.includes(' ' + m + ' ') || (m.length >= 5 && txt.includes(' ' + m)); };
    /** Une sortie répond-elle à un choix ? Thème posé (ou sous-thème) ; passion : ses codes du catalogue, sinon ses mots. */
    function repond(s, ch) {
      if (ch.code) return s.th.some((c) => sousDe(c, ch.code));
      if (ch.codes && ch.codes.length && s.th.some((c) => ch.codes.some((x) => sousDe(c, x)))) return true;
      return motDans(s.txt, ch.t);
    }
    /** Réponse « par le sens » : la sortie porte un thème voisin par le sens du choix (calculé hors ligne, e5). */
    const repondSens = (s, ch) => !!ch.code && (D.sens[ch.code] || []).some((v) => s.th.some((c) => sousDe(c, v)));
    const sortiesDe = (ch) => SO.filter((s) => repond(s, ch));

    /** Sorties réelles qui relient deux choix (deux pertinences à la fois), puis un choix et le voisin par le sens d'un autre. */
    function ponts(choix, max = 4) {
      const pris = choix.filter(compte);
      const out = [];
      for (const s of SO) {
        const fort = pris.filter((ch) => repond(s, ch));
        if (fort.length >= 2) { out.push({ s, qui: fort, n: 2 }); continue; }
        if (fort.length === 1) { const b = pris.find((ch) => ch !== fort[0] && repondSens(s, ch)); if (b) out.push({ s, qui: [fort[0], b], n: 1, sens: true }); }
      }
      return out.sort((a, b) => b.n - a.n || b.qui.length - a.qui.length || (a.s.jour || '9').localeCompare(b.s.jour || '9')).slice(0, max);
    }

    // Noms réels (artistes, lieux) : ce qu'on peut suivre ; le premier nom d'une sortie suffit.
    const NOMS = (D.noms || []).map(([t, g, ix]) => ({ t, g, ix }));
    const bon = (c, pris) => N[c] && niveau(c) > 1 && k(c) > 0 && k(c) <= 60 && !c.startsWith('fetes.noel') && !pris.has(c);

    /** Suggestions qui inspirent, avec leur provenance : chacune dit pourquoi elle est là. */
    function inspirer(choix) {
      const codes = choix.filter((c) => c.code && compte(c)).map((c) => c.code);
      // C9 (14/12/2026) : un thème pris sous son nom par le champ (« Vie marine » en texte) compte comme choisi : il n'est
      // plus reproposé en tête des suggestions (Julien se voyait reproposer Vie marine déjà choisie).
      const textes = new Set(choix.filter((c) => !c.code).map((c) => norm(c.t)));
      const pris = new Set([...codes, ...choix.filter((c) => c.code).map((c) => c.code), ...Object.keys(N).filter((c) => textes.has(norm(nom(c))))]); const vus = new Set();
      const voisins = (c) => [...(D.co[l2(c)] || []), ...(D.sens[c] || [])];
      const prend = (l, n) => l.filter((c) => bon(c, pris) && !vus.has(c)).slice(0, n).map((c) => { vus.add(c); return c; });
      const G = [];
      if (codes.length >= 2) {
        const qui = {};
        choix.filter((c) => c.code && compte(c)).forEach((ch) => voisins(ch.code).forEach((c) => { (qui[c] = qui[c] || new Set()).add(ch.t); }));
        const deux = prend(Object.keys(qui).filter((c) => qui[c].size >= 2).sort((a, b) => qui[b].size - qui[a].size || k(b) - k(a)), 3);
        if (deux.length) G.push({ src: 'plusieurs', items: deux.map((c) => ({ code: c, note: 'va avec ' + [...qui[c]].slice(0, 2).join(' et ') })) });
      }
      const dern = [...choix].reverse().find((c) => c.code && compte(c));
      if (dern) {
        const co = prend(D.co[l2(dern.code)] || [], 3);
        if (co.length) G.push({ src: 'co', items: co.map((c) => ({ code: c, note: 'mêmes sorties que ' + dern.t })) });
        const se = prend(D.sens[dern.code] || [], 3);
        if (se.length) G.push({ src: 'sens', items: se.map((c) => ({ code: c, note: 'proche de ' + dern.t })) });
        const p = dern.code.split('.');
        const lp = [...fils(dern.code).filter((c) => k(c) > 0 && !pris.has(c)).slice(0, 2), ...(p.length > 2 && !pris.has(l2(dern.code)) ? [l2(dern.code)] : [])].filter((c) => !vus.has(c));
        lp.forEach((c) => vus.add(c));
        if (lp.length) G.push({ src: 'taxo', items: lp.map((c) => ({ code: c, note: p.length > 2 && c === l2(dern.code) ? 'plus large' : 'plus précis' })) });
      }
      const ix = new Set(); choix.filter(compte).forEach((ch) => sortiesDe(ch).forEach((s) => ix.add(s.i)));
      const noms = NOMS.filter((o) => o.ix.some((i) => ix.has(i)) && !choix.some((c) => norm(c.t) === norm(o.t)))
        .sort((a, b) => (a.g === 'lieu') - (b.g === 'lieu')).slice(0, 3);
      if (noms.length) G.push({ src: 'noms', items: noms.map((o) => ({ nom: o.t, g: o.g, note: o.g === 'lieu' ? 'lieu à l\'affiche' : 'à l\'affiche' })) });
      return G;
    }

    /** « Un pont avec… » : une sortie d'un choix qui porte aussi un thème d'une autre sphère, pas encore choisi. */
    function ouverture(choix) {
      const pris = choix.filter((c) => c.code).map((c) => c.code);
      const tous = [...choix].reverse().filter((c) => c.code && compte(c));
      for (const ch of tous) {
        for (const s of sortiesDe(ch)) {
          const autre = s.th.find((c) => domaineDe(c) !== domaineDe(ch.code) && niveau(c) > 1 && !c.startsWith('fetes.noel') && N[c] && !pris.some((x) => sousDe(c, x)));
          if (autre) return { s, ch, autre };
        }
      }
      return null;
    }

    /** Aperçu de l'agenda : d'abord les sorties qui relient deux choix, puis une par choix ; total des sorties concernées. */
    function apercu(choix, max = 5) {
      const pris = choix.filter(compte);
      const p = ponts(pris, 3);
      const vus = new Set(p.map((x) => x.s.i));
      const lignes = p.map((x) => ({ s: x.s, relie: x.qui, sens: x.sens }));
      for (const ch of pris) { const s = sortiesDe(ch).find((x) => !vus.has(x.i)); if (s) { vus.add(s.i); lignes.push({ s, pour: ch }); } }
      const tous = new Set(); pris.forEach((ch) => sortiesDe(ch).forEach((s) => tous.add(s.i)));
      return { total: tous.size, ponts: p.length, lignes: lignes.slice(0, max) };
    }

    return { D, N, nom, emoji, k, niveau, domaineDe, fils, MIN, compte, nombre, general, precisDe, murDe, repond, sortiesDe, ponts, inspirer, ouverture, apercu, norm };
  }
  racine.VarMur = { creer, norm };
})(typeof window !== 'undefined' ? window : globalThis);
