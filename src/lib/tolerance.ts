// Tolérance aux fautes de frappe des autocomplétions (sujets, domaines, noms), 14/12/2026 (tests C1, D10).
// « gentrifiction » ne proposait rien, « sylvie tisot » écartait Sylvie Tissot que theses.fr renvoyait pourtant.
// Règle : un mot tapé assez long (seuil donné par l'appelant : 7 lettres pour les sujets, 5 pour les noms) peut différer
// d'une seule opération (lettre en trop, en moins, remplacée, ou deux lettres voisines inversées) du DÉBUT d'un mot du
// terme. Les mots courts restent exacts : « coq », « droit », « genre » ne doivent rien attirer d'autre.

/** Distance d'édition entre a et le début de b le plus proche (Damerau restreinte), plafonnée à max + 1. */
export function distanceDebut(a: string, b: string, max = 1): number {
  const n = a.length;
  if (b.startsWith(a)) return 0;
  if (Math.abs(Math.min(b.length, n + max) - n) > max && b.length < n - max) return max + 1;
  let meilleur = max + 1;
  // Le mot tapé est comparé aux débuts de b de longueur n - max à n + max.
  for (let l = Math.max(1, n - max); l <= Math.min(b.length, n + max); l++) {
    const d = damerau(a, b.slice(0, l), max);
    if (d < meilleur) meilleur = d;
    if (meilleur === 0) break;
  }
  return meilleur;
}

function damerau(a: string, b: string, max: number): number {
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > max) return max + 1;
  let p2: number[] = [], p1 = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const c = [i];
    let minLigne = i;
    for (let j = 1; j <= n; j++) {
      const cout = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(p1[j] + 1, c[j - 1] + 1, p1[j - 1] + cout);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, p2[j - 2] + 1);
      c.push(v);
      if (v < minLigne) minLigne = v;
    }
    if (minLigne > max) return max + 1;
    p2 = p1; p1 = c;
  }
  return p1[n];
}

/** Le mot tapé w commence-t-il le mot x, à une faute près si w a au moins `seuil` lettres ? */
export function commencePresque(x: string, w: string, seuil: number): boolean {
  if (x.startsWith(w)) return true;
  return w.length >= seuil && distanceDebut(w, x, 1) <= 1;
}

/** Deux morceaux du mot dont l'un au moins survit intact à une seule faute : filtre rapide avant le calcul de distance. */
export function morceaux(w: string): [string, string] {
  const h = Math.floor(w.length / 2);
  return [w.slice(0, h), w.slice(h + 1)];
}
