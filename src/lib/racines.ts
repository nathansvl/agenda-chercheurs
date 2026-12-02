// Racines des mots pour la recherche libre (P7-06, 02/12/2026).
//
// Choix du 02/12/2026 : la recherche tourne en mémoire dans le serveur sur l'agenda chargé (pas de SQL, donc pas
// d'unaccent ni de plein texte français de Postgres). L'équivalent JavaScript retenu est l'algorithme Snowball français
// (Porter, licence BSD), recopié ici en TypeScript plutôt qu'ajouté par npm : environ 150 lignes, aucune dépendance, rien
// à installer dans le node_modules partagé, et le build Vercel n'en dépend pas. Candidats écartés :
//  - snowball-stemmers (ISC, toutes langues, mais non maintenu depuis 2017) et @orama/stemmers (3,5 Mo pour 30 langues) :
//    une dépendance de plus pour un seul algorithme ;
//  - un dictionnaire de formes (Lefff, Morphalou) : plusieurs Mo, et seulement le français ;
//  - une simple liste de suffixes : ne sait pas que « chevaux » est le pluriel de « cheval » ni que « causalité » a pour
//    racine « causal ».
// Pour l'anglais, des règles légères suffisent (pluriels, -ity, -ies, -ism, -ist) : « causality » et « causalité » ont
// alors la même racine, « causal ». Chaque mot reçoit les deux racines (on ne sait pas toujours sa langue) ; deux mots se
// répondent si l'une de leurs racines est commune. Les racines sont calculées sur le mot accentué puis privées de leurs
// accents, comme le reste de la recherche.

const VOYELLES = 'aeiouyâàëéêèïîôûù';
const voy = (c: string | undefined) => !!c && VOYELLES.includes(c);
const sansAccents = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '');

/** Racine Snowball française d'un mot en minuscules (accents compris). */
export function racineFr(mot: string): string {
  let w = mot.toLowerCase();
  if (w.length < 3) return w;
  // Marquage : u et i entre deux voyelles, y à côté d'une voyelle, u après q passent en capitales (non-voyelles).
  const a = [...w];
  for (let i = 0; i < a.length; i++) {
    const c = a[i];
    if ((c === 'u' || c === 'i') && voy(a[i - 1]) && voy(a[i + 1])) a[i] = c.toUpperCase();
    else if (c === 'y' && (voy(a[i - 1]) || voy(a[i + 1]))) a[i] = 'Y';
    else if (c === 'u' && a[i - 1] === 'q') a[i] = 'U';
  }
  w = a.join('');
  // Régions RV, R1, R2.
  let rv = w.length;
  if (/^(par|col|tap)/.test(w)) rv = 3;
  else if (voy(w[0]) && voy(w[1])) rv = 3;
  else { for (let i = 1; i < w.length; i++) if (voy(w[i])) { rv = i + 1; break; } }
  const region = (debut: number) => { for (let i = debut + 1; i < w.length; i++) if (!voy(w[i]) && voy(w[i - 1])) return i + 1; return w.length; };
  const r1 = region(0);
  let r2 = w.length; for (let i = r1 + 1; i < w.length; i++) if (!voy(w[i]) && voy(w[i - 1])) { r2 = i + 1; break; }
  const finit = (s: string) => w.endsWith(s);
  const dans = (s: string, r: number) => w.length - s.length >= r;
  const longest = (liste: string[]) => liste.filter(finit).sort((x, y) => y.length - x.length)[0];
  const ote = (s: string) => { w = w.slice(0, w.length - s.length); };

  let modifie = false, etape2a = false;
  // Étape 1 : suffixes courants.
  const s1 = longest(['ance', 'iqUe', 'isme', 'able', 'iste', 'eux', 'ances', 'iqUes', 'ismes', 'ables', 'istes', 'atrice', 'ateur', 'ation',
    'atrices', 'ateurs', 'ations', 'logie', 'logies', 'usion', 'ution', 'usions', 'utions', 'ence', 'ences', 'ement', 'ements', 'ité', 'ités',
    'if', 'ive', 'ifs', 'ives', 'eaux', 'aux', 'euse', 'euses', 'issement', 'issements', 'amment', 'emment', 'ment', 'ments']);
  let finMent = false;
  if (s1) {
    const avant = w;
    if (['ance', 'iqUe', 'isme', 'able', 'iste', 'eux', 'ances', 'iqUes', 'ismes', 'ables', 'istes'].includes(s1)) { if (dans(s1, r2)) ote(s1); }
    else if (['atrice', 'ateur', 'ation', 'atrices', 'ateurs', 'ations'].includes(s1)) {
      if (dans(s1, r2)) { ote(s1); if (finit('ic')) { if (dans('ic', r2)) ote('ic'); else w = w.slice(0, -2) + 'iqU'; } }
    } else if (s1 === 'logie' || s1 === 'logies') { if (dans(s1, r2)) { ote(s1); w += 'log'; } }
    else if (['usion', 'ution', 'usions', 'utions'].includes(s1)) { if (dans(s1, r2)) { ote(s1); w += 'u'; } }
    else if (s1 === 'ence' || s1 === 'ences') { if (dans(s1, r2)) { ote(s1); w += 'ent'; } }
    else if (s1 === 'ement' || s1 === 'ements') {
      if (dans(s1, rv)) {
        ote(s1);
        if (finit('iv') && dans('iv', r2)) { ote('iv'); if (finit('at') && dans('at', r2)) ote('at'); }
        else if (finit('eus')) { if (dans('eus', r2)) ote('eus'); else if (dans('eus', r1)) w = w.slice(0, -3) + 'eux'; }
        else if ((finit('abl') && dans('abl', r2)) || (finit('iqU') && dans('iqU', r2))) w = w.slice(0, -3);
        else if ((finit('ièr') || finit('Ièr')) && dans('ièr', rv)) w = w.slice(0, -3) + 'i';
      }
    } else if (s1 === 'ité' || s1 === 'ités') {
      if (dans(s1, r2)) {
        ote(s1);
        if (finit('abil')) { if (dans('abil', r2)) ote('abil'); else w = w.slice(0, -4) + 'abl'; }
        else if (finit('ic')) { if (dans('ic', r2)) ote('ic'); else w = w.slice(0, -2) + 'iqU'; }
        else if (finit('iv') && dans('iv', r2)) ote('iv');
      }
    } else if (['if', 'ive', 'ifs', 'ives'].includes(s1)) {
      if (dans(s1, r2)) { ote(s1); if (finit('at') && dans('at', r2)) { ote('at'); if (finit('ic')) { if (dans('ic', r2)) ote('ic'); else w = w.slice(0, -2) + 'iqU'; } } }
    } else if (s1 === 'eaux') { w = w.slice(0, -1); }
    else if (s1 === 'aux') { if (dans(s1, r1)) w = w.slice(0, -3) + 'al'; }
    else if (s1 === 'euse' || s1 === 'euses') { if (dans(s1, r2)) ote(s1); else if (dans(s1, r1)) w = w.slice(0, -s1.length) + 'eux'; }
    else if (s1 === 'issement' || s1 === 'issements') { if (dans(s1, r1) && !voy(w[w.length - s1.length - 1])) ote(s1); }
    else if (s1 === 'amment') { if (dans(s1, rv)) w = w.slice(0, -6) + 'ant'; finMent = true; }
    else if (s1 === 'emment') { if (dans(s1, rv)) w = w.slice(0, -6) + 'ent'; finMent = true; }
    else if (s1 === 'ment' || s1 === 'ments') { if (dans(s1, rv) && voy(w[w.length - s1.length - 1]) && w.length - s1.length - 1 >= rv) ote(s1); finMent = true; }
    modifie = w !== avant;
  }
  // Étapes 2a et 2b : terminaisons verbales, dans RV.
  if (!modifie || finMent) {
    etape2a = true;
    const avant = w;
    const s2 = longest(['îmes', 'ît', 'îtes', 'i', 'ie', 'ies', 'ir', 'ira', 'irai', 'iraIent', 'irais', 'irait', 'iras', 'irent', 'irez', 'iriez',
      'irions', 'irons', 'iront', 'is', 'issaIent', 'issais', 'issait', 'issant', 'issante', 'issantes', 'issants', 'isse', 'issent', 'isses',
      'issez', 'issiez', 'issions', 'issons', 'it']);
    if (s2 && dans(s2, rv) && w.length - s2.length - 1 >= rv && !voy(w[w.length - s2.length - 1])) ote(s2);
    if (w !== avant) modifie = true;
    else {
      const s3 = longest(['ions', 'é', 'ée', 'ées', 'és', 'èrent', 'er', 'era', 'erai', 'eraIent', 'erais', 'erait', 'eras', 'erez', 'eriez',
        'erions', 'erons', 'eront', 'ez', 'iez', 'âmes', 'ât', 'âtes', 'a', 'ai', 'aIent', 'ais', 'ait', 'ant', 'ante', 'antes', 'ants', 'as',
        'asse', 'assent', 'asses', 'assiez', 'assions']);
      if (s3 && dans(s3, rv)) {
        if (s3 === 'ions') { if (dans(s3, r2)) ote(s3); }
        else if (['âmes', 'ât', 'âtes', 'a', 'ai', 'aIent', 'ais', 'ait', 'ant', 'ante', 'antes', 'ants', 'as', 'asse', 'assent', 'asses', 'assiez', 'assions'].includes(s3)) {
          ote(s3); if (finit('e') && dans('e', rv)) ote('e');
        } else ote(s3);
      }
      if (w !== avant) modifie = true;
    }
  }
  void etape2a;
  if (modifie) {
    // Étape 3.
    if (finit('Y')) w = w.slice(0, -1) + 'i';
    else if (finit('ç')) w = w.slice(0, -1) + 'c';
  } else {
    // Étape 4 : suffixes résiduels.
    if (finit('s') && !'aiouès'.includes(w[w.length - 2] ?? '')) w = w.slice(0, -1);
    const s4 = longest(['ion', 'ier', 'ière', 'Ier', 'Ière', 'e', 'ë']);
    if (s4 && dans(s4, rv)) {
      if (s4 === 'ion') { if (dans(s4, r2) && /[st]$/.test(w.slice(0, -3))) ote(s4); }
      else if (['ier', 'ière', 'Ier', 'Ière'].includes(s4)) w = w.slice(0, -s4.length) + 'i';
      else if (s4 === 'e') ote(s4);
      else if (s4 === 'ë' && finit('guë')) ote(s4);
    }
  }
  // Étape 5 : consonne doublée.
  if (/(enn|onn|ett|ell|eill)$/.test(w)) w = w.slice(0, -1);
  // Étape 6 : é ou è devant des consonnes finales.
  const m = w.match(/[éè]([^aeiouyâàëéêèïîôûù]+)$/);
  if (m) w = w.slice(0, w.length - m[0].length) + 'e' + m[1];
  return w.toLowerCase();
}

/** Racine anglaise légère : pluriels et quelques suffixes de dérivation sûrs. */
export function racineEn(mot: string): string {
  let w = sansAccents(mot.toLowerCase());
  if (w.length <= 3) return w;
  if (w.endsWith('ities')) w = w.slice(0, -3) + 'y';
  else if (w.endsWith('ies') && w.length > 4) w = w.slice(0, -3) + 'y';
  else if (w.endsWith('sses')) w = w.slice(0, -2);
  else if (w.endsWith('xes') || w.endsWith('ches') || w.endsWith('shes')) w = w.slice(0, -2);
  else if (w.endsWith('s') && !/(ss|us|is)$/.test(w) && w.length > 4) w = w.slice(0, -1);
  if (w.endsWith('ity') && w.length > 6) w = w.slice(0, -3);   // causality -> causal, university -> univers
  else if (w.endsWith('ies')) w = w.slice(0, -3) + 'y';
  if (w.endsWith('y') && w.length > 4) w = w.slice(0, -1) + 'i';   // history et histories, sans toucher aux mots courts
  if (w.endsWith('e') && w.length > 4) w = w.slice(0, -1);         // platforme, une finale muette
  return w;
}

/** Racine large : la racine française privée d'un suffixe de dérivation en -iste ou -isme (« grévistes » -> « grev »). Elle
 *  ne sert que dans un sens : un mot tapé trouve ses dérivés (« grève » trouve « grévistes »), jamais l'inverse
 *  (« socialisme » ne doit pas trouver tout ce qui est « social »). */
export function racineLarge(racine: string): string | null {
  const m = racine.match(/^(.{4,}?)(ist|ism)$/);
  return m ? m[1] : null;
}

/** Racines d'un mot (sans accents), française et anglaise, plus la forme entière sans accents. */
export function racinesDe(mot: string): string[] {
  const fr = sansAccents(racineFr(mot)), en = racineEn(mot), n = sansAccents(mot.toLowerCase());
  return [...new Set([fr, en, n])].filter(x => x.length > 1);
}
