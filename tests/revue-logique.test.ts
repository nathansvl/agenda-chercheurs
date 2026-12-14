// Constats de logique de la revue du 14/12/2026 (LOG01 à LOG13, hors Var) : contrôles sans base ni réseau.
// Usage : npx tsx tests/revue-logique.test.ts (code de sortie 1 en cas d'échec).
import { dansLaListe, marquerLaboHorsListe, rubriquesListe, ordreListe, nombrePourToi, aujourdhui, jourPlus, type Trie } from '../src/lib/tri';

const ok = (c: unknown, m: string, d?: unknown) => { console.log(`${c ? 'OK ' : 'ÉCHEC'} ${m}${!c && d !== undefined ? ' : ' + JSON.stringify(d) : ''}`); if (!c) process.exitCode = 1; };
const ajd = aujourdhui();
const ev = (id: string, x: Partial<Trie> = {}): Trie => ({
  id, titre: id, type: 'seminaire', date_debut: jourPlus(ajd, 3), date_fin: null, heure_debut: '', heure_fin: '', lieu: '', ville: 'Lyon', pays: 'FR',
  intervenants: '', resume: '', lien: 'https://exemple.org', source: 'essai', en_ligne: false, lat: 45.7, lon: 4.8, seances: [], date_limite: null,
  score: 1, raisons: [], minutes: 20, minutesMax: 20, zone: 'proche', exceptionnel: false, cercle: '', avis: null, prochaine: jourPlus(ajd, 3), ...x,
} as unknown as Trie);

// ---------- LOG01 : « De ton laboratoire » plafonné à 10, et les compteurs aussi ----------
{
  const labo = { genre: 'labo' as const, libelle: 'LARHRA' };
  const liste = marquerLaboHorsListe([
    ...Array.from({ length: 25 }, (_, i) => ev('labo' + i, { raisons: [labo], prochaine: jourPlus(ajd, 1 + i) })),
    ev('sujet', { raisons: [{ genre: 'mot', libelle: 'histoire sociale' }] }),
    ev('labo-loin-coeur', { raisons: [labo], zone: 'loin', coeur: true }),
  ], ajd, 8 * 60);
  const dans = liste.filter(dansLaListe);
  ok(dans.filter(e => e.id.startsWith('labo') && e.zone !== 'loin').length === 10, 'LOG01 : 10 événements de laboratoire dans la liste, pas 25', dans.length);
  const r = rubriquesListe(liste.filter(dansLaListe), 180, ajd, 8 * 60);
  ok(r.labo.length === 10 && r.labo[0].id === 'labo0', 'LOG01 : la rubrique en montre 10, les plus proches en date');
  ok(nombrePourToi(liste) === dans.filter(e => e.raisons.length).length && nombrePourToi(liste) === 12, 'LOG01 : « pour toi » compte 12 (10 labo + 1 sujet + 1 lointain au cœur)', nombrePourToi(liste));
  ok(ordreListe(liste.filter(dansLaListe), 180, ajd, 8 * 60).length === dans.length, 'LOG01 : tout ce qui est compté est rendu (ordre de la liste = dansLaListe)');
  ok(r.coeur.some(e => e.id === 'labo-loin-coeur'), 'LOG01 : un lointain de labo retenu au cœur va dans « Loin mais au cœur »');
}

// ---------- LOG03 : séminaire dont il ne reste qu'une séance ----------
{
  const { ics } = await import('../src/lib/agenda-ics');
  const passe1 = jourPlus(ajd, -40), passe2 = jourPlus(ajd, -20), futur = jourPlus(ajd, 7);
  const txt = ics([{ id: 'sem', titre: 'Séminaire', type: 'seminaire', date_debut: passe1, date_fin: futur, heure_debut: '14:00', heure_fin: '16:00',
    ville: 'Paris', pays: 'FR', lat: 48.85, lon: 2.35, seances: [passe1, passe2, futur], lien: 'https://exemple.org' }]);
  const evts = txt.split('BEGIN:VEVENT').slice(1).join('\n');
  const debuts = [...evts.matchAll(/DTSTART[^:]*:(\d{8})/g)].map(m => m[1]);
  const fins = [...evts.matchAll(/DTEND[^:]*:(\d{8})/g)].map(m => m[1]);
  ok(debuts.length === 1 && debuts[0] === futur.replace(/-/g, ''), 'LOG03 : une seule entrée, à la séance restante', debuts);
  ok(fins[0] === futur.replace(/-/g, ''), 'LOG03 : elle finit le même jour (plus de bloc de sept semaines)', fins);
}

// ---------- LOG05 et LOG06 : contenu du mail de la semaine ----------
{
  const { contenuMailSemaine } = await import('../envoi/contenu-semaine');
  const { profilVide } = await import('../src/lib/profil');
  const p = { ...profilVide('essai'), curiosite: 2 } as any;
  const donnees = { prep: [], avis: new Map<string, string>(), ponts: [], trains: null, jugements: new Map() } as any;
  const appelDemain = ev('appel-demain', { type: 'appel', date_limite: jourPlus(ajd, 1), raisons: [{ genre: 'mot', libelle: 'x' }] });
  const appelLoin = ev('appel-mois', { type: 'appel', date_limite: jourPlus(ajd, 30), raisons: [{ genre: 'mot', libelle: 'x' }] });
  const c1 = contenuMailSemaine([appelDemain, appelLoin], donnees, p, new Set(), ajd, 8 * 60);
  ok(!c1.aPreparer.some(e => e.id === 'appel-demain') && c1.aPreparer[0]?.id === 'appel-mois', 'LOG05 : un appel qui ferme demain (masqué sur le site) ne part pas dans « À préparer »', c1.aPreparer.map(e => e.id));
  const pont = ev('pont', { zone: 'ailleurs', raisons: [{ genre: 'pont', libelle: 'y' }] });
  const c2 = contenuMailSemaine([pont], donnees, p, new Set(), ajd, 8 * 60);
  ok(c2.part && c2.nouveaux.some(e => e.id === 'pont'), 'LOG06 : les ponts (« ailleurs ») sont dans le contenu partagé avec l\'aperçu');
  const garde = ev('garde', { raisons: [{ genre: 'mot', libelle: 'x' }], avis: 'interesse' });
  const d2 = { ...donnees, avis: new Map([['garde', 'interesse']]) };
  const c3 = contenuMailSemaine([garde], d2, p, new Set(), ajd, 8 * 60);
  ok(!c3.part, 'LOG06 : seulement des enregistrés : aucun mail ne part (l\'aperçu le dira)');
}

// ---------- AFF23 : données brutes nettoyées à l'import ----------
{
  const { nettoyerTitreBrut, fermerParentheses } = await import('../src/lib/nettoyage');
  const t = nettoyerTitreBrut('Histoire des institutions coloniales _ BLOC_COMMUN_Pr E. Gasparini _ 10h12h _ SALLE BRY');
  ok(t === 'Histoire des institutions coloniales - Pr E. Gasparini', 'AFF23 : titre d\'emploi du temps nettoyé', t);
  ok(nettoyerTitreBrut('Droit_public et société') === 'Droit_public et société', 'AFF23 : un titre sans séparateur « _ » est gardé');
  ok(fermerParentheses("Punaauia, Polynésie Française (98702 Faa'a ou en visio") === "Punaauia, Polynésie Française (98702 Faa'a ou en visio)", 'AFF23 : parenthèse du lieu refermée');
}
