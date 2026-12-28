// K16 C (28/12/2026, cadrage/k16-classement/mesure-et-ordre.md) : rang des gestes des inscrits, semaine par semaine.
// Lit les lignes d'app.usage déjà chargées par le rapport d'usage (rapport-usage.ts) : aucun accès de plus à la base.
// Sources : public/suivi.js (clic sur une fiche avec rg, rb, o ; « profondeur » : fiche la plus basse affichée d'une visite)
// et le journal du serveur (clic_mail avec p.r, rang de l'événement dans le mail de la semaine).

/** Gestes comptés sur une fiche, par nom de bouton du journal. */
export function gesteDe(cible: string): string | null {
  if (cible === 'deplier' || cible === 'deplier:fiche') return 'déplier';
  if (cible === 'sortie:bouton-page') return 'page';
  if (/^lien:\/api\/evenement-ics\//.test(cible) || /^sortie:(calendar\.google\.com|outlook\.)/.test(cible)) return 'calendrier';
  if (cible === 'valeur=interesse') return 'enregistrer';
  if (cible === 'valeur=pas_pour_moi') return 'masquer';
  if (cible === 'partager') return 'partager';
  if (cible === 'sens=plus' || cible === 'sens=moins') return 'goût';
  return null;
}

export type SemaineRangs = {
  /** Lundi de la semaine (heure de Paris), AAAA-MM-JJ. */
  semaine: string;
  gestes: number; mediane: number | null; au_dela_10: number; au_dela_30: number; au_dela_50: number;
  /** Gestes pris dans « À côté de tes sujets ». */
  cote: number;
  /** Fiches vues : somme, sur les visites, de la fiche la plus basse affichée. */
  vues: number; visites: number; profondeur_mediane: number | null;
  mail: { clics: number; mediane: number | null };
  par_type: Record<string, number>;
};

const JOUR = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
function lundi(d: Date | string) {
  const j = JOUR.format(new Date(d));
  const x = new Date(j + 'T12:00:00Z');
  x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
  return x.toISOString().slice(0, 10);
}
const mediane = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

type Ligne = { le: Date | string; user_id: string | null; type: string; cible: string; valeur: any };

/** Relevé hebdomadaire ; garder : comptes retenus (vrais inscrits, par défaut dans le rapport). */
export function rangsParSemaine(usage: Ligne[], garder: (userId: string) => boolean): SemaineRangs[] {
  const parSemaine = new Map<string, { rangs: number[]; cote: number; types: Record<string, number>; prof: Map<string, number>; mail: number[] }>();
  const de = (s: string) => {
    let x = parSemaine.get(s);
    if (!x) parSemaine.set(s, x = { rangs: [], cote: 0, types: {}, prof: new Map(), mail: [] });
    return x;
  };
  for (const u of usage) {
    if (!u.user_id || !garder(u.user_id)) continue;
    const v = u.valeur ?? {};
    if (u.type === 'clic') {
      const g = gesteDe(u.cible), rg = Number(v.rg);
      if (!g || !Number.isFinite(rg) || rg < 1) continue;
      const x = de(lundi(u.le));
      x.rangs.push(rg);
      x.types[g] = (x.types[g] ?? 0) + 1;
      if (String(v.rb ?? '').startsWith('cote')) x.cote++;
    } else if (u.type === 'profondeur') {
      const rg = Number(v.rg);
      if (!Number.isFinite(rg) || rg < 1) continue;
      const x = de(lundi(u.le)), k = u.user_id + '|' + String(v.pv ?? '');
      x.prof.set(k, Math.max(x.prof.get(k) ?? 0, rg));
    } else if (u.type === 'clic_mail') {
      const r = Number(v.p?.r);
      if (v.p?.e && Number.isFinite(r) && r >= 1) de(lundi(u.le)).mail.push(r);
    }
  }
  return [...parSemaine.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([semaine, x]) => {
    const prof = [...x.prof.values()];
    return {
      semaine, gestes: x.rangs.length, mediane: mediane(x.rangs),
      au_dela_10: x.rangs.filter(r => r > 10).length, au_dela_30: x.rangs.filter(r => r > 30).length, au_dela_50: x.rangs.filter(r => r > 50).length,
      cote: x.cote, vues: prof.reduce((a, b) => a + b, 0), visites: prof.length, profondeur_mediane: mediane(prof),
      mail: { clics: x.mail.length, mediane: mediane(x.mail) }, par_type: x.types,
    };
  });
}

const pct = (n: number, d: number) => d ? `${Math.round((100 * n) / d)} %` : '0 %';
const nb = (x: number | null) => x == null ? 'aucun' : String(Math.round(x * 10) / 10).replace('.', ',');
const jourClair = (j: string) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', day: 'numeric', month: 'long' }).format(new Date(j + 'T00:00:00Z'));

/** Une ligne par semaine, en clair. */
export function lignesRangs(s: SemaineRangs[]): string[] {
  return s.map(x => {
    const morceaux = [`Semaine du ${jourClair(x.semaine)}`];
    if (x.gestes) {
      morceaux.push(`${x.gestes} geste${x.gestes > 1 ? 's' : ''} sur une fiche (${Object.entries(x.par_type).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}), rang médian ${nb(x.mediane)}`);
      morceaux.push(`au-delà du rang 10 : ${pct(x.au_dela_10, x.gestes)}, du rang 30 : ${pct(x.au_dela_30, x.gestes)}, du rang 50 : ${pct(x.au_dela_50, x.gestes)}`);
      if (x.cote) morceaux.push(`${x.cote} dans « À côté »`);
    } else morceaux.push('aucun geste sur une fiche');
    if (x.visites) morceaux.push(`${x.vues} fiches vues en ${x.visites} visite${x.visites > 1 ? 's' : ''} (profondeur médiane ${nb(x.profondeur_mediane)}), soit ${x.vues ? nb((10 * x.gestes) / x.vues) : 'aucun'} geste${x.vues && (10 * x.gestes) / x.vues >= 2 ? 's' : ''} pour 10 fiches vues`);
    if (x.mail.clics) morceaux.push(`${x.mail.clics} clic${x.mail.clics > 1 ? 's' : ''} depuis le mail, rang médian dans le mail ${nb(x.mail.mediane)}`);
    return morceaux.join(' ; ') + '.';
  });
}
