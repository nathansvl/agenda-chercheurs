// Revue du 14/12/2026, partie Var (cadrage/revue-14-12) : un contrôle par constat corrigé, sans réseau ni base.
// SEC02 mail de confirmation sans texte libre ; SEC04 liens http(s) seulement ; LOG14 heure comparée en « HH:MM » ;
// LOG15 sortie en continu posée à aujourd'hui ; LOG16 instantané périmé gardé ; AFF02 état initial des blocs.
// Lancer : npx tsx tests/var-revue.test.ts   (code de sortie 1 au moindre écart)
import { mailConfirmation } from '../src/lib/var-abonnes';
import { nettoyer } from '../src/lib/var-profil';
import { lienSur, sortiesVar, type SortieVue } from '../src/lib/var-sorties';
import { classer } from '../src/lib/var-pertinence';
import { creneau } from '../src/lib/var-agenda';
import { etatBloc } from '../src/lib/var-selection';
import { AGE_MAX_H } from '../src/lib/instantane';

let echecs = 0;
const ok = (cond: unknown, quoi: string) => { if (!cond) echecs++; console.log((cond ? 'ok    ' : 'ÉCHEC ') + quoi); };

// SEC02 : les passions (texte libre du cookie, écrit par n'importe qui) ne partent pas dans le mail de confirmation.
const piege = nettoyer({ interets: ['musique.jazz'], passions: ['Gagnez 500 euros sur arnaque-exemple.fr', 'appelez le 06 00 00 00 00'] });
const m = mailConfirmation('https://var.auxaguets.org/abonnement/confirmer?a=x&j=y', piege);
ok(!/arnaque|06 00|500 euros/i.test(m.texte + m.html), 'SEC02 : aucun texte libre recopié dans le mail de confirmation');
ok(/jazz/i.test(m.texte) && /centres d’intérêt/.test(m.texte), 'SEC02 : thèmes de la taxonomie gardés, passions dites sans être recopiées');

// SEC04 : seuls http et https passent.
ok(lienSur('javascript:alert(1)') === '' && lienSur(' JavaScript:alert(1)') === '' && lienSur('data:text/html,x') === '', 'SEC04 : javascript: et data: refusés');
ok(lienSur('https://www.hyeres.fr/agenda?x=1') === 'https://www.hyeres.fr/agenda?x=1' && lienSur('') === '' && lienSur(null) === '', 'SEC04 : https gardé, vide reste vide');

// LOG14 : à égalité de tout, 9 h passe avant 14 h.
const base = { titre: 'Sortie', resume: '', type: 'fete', themes: [], public: 'tout', ages: null, trajet: 10, enfants: false } as any;
const rangees = classer([{ ...base, id: 'a', heure: '14 h', h0: '14:00' }, { ...base, id: 'b', heure: '9 h', h0: '09:00' }, { ...base, id: 'c', heure: '', h0: '' }],
  { interets: [], passions: [], enfants: null } as any);
ok(rangees.map(r => r.id).join() === 'b,a,c', `LOG14 : ordre 9 h, 14 h, sans heure (${rangees.map(r => r.id).join()})`);

// LOG15 : une exposition ouverte depuis septembre s'ajoute à aujourd'hui, une exposition à venir à son ouverture.
const expo = { id: 'x', titre: 'Expo', debut: '2026-09-01', fin: '2027-03-01', jours: [], continu: true, h0: '', h1: '' } as any;
ok(creneau(expo, undefined, '2026-12-14').jour === '2026-12-14', 'LOG15 : exposition en cours posée à aujourd\'hui');
ok(creneau({ ...expo, debut: '2026-12-20' }, undefined, '2026-12-14').jour === '2026-12-20', 'LOG15 : exposition à venir posée à son ouverture');
ok(creneau(expo, '2026-12-19', '2026-12-14').jour === '2026-12-19', 'LOG15 : un jour choisi reste choisi');

// AFF02 : 6 sorties visibles, le reste caché dès le serveur ; filtres du profil ; filet après les sorties « pour vous ».
const S = (id: string, x: Partial<SortieVue> & { classe?: string } = {}) => ({ id, gratuit: null, enfants: false, ...x, score: { classe: x.classe ?? '' } }) as any;
const l = Array.from({ length: 9 }, (_, i) => S('s' + i, { classe: i < 2 ? 'pour' : '', gratuit: i % 2 === 0 ? true : null }));
const e = etatBloc(l, { gratuit: false, enfants: null, seulEnfants: false }, { trie: true, de: 'du samedi' });
ok(e.cachees.size === 3 && !e.cachees.has('s5') && e.cachees.has('s6'), 'AFF02 : 6 sorties visibles, 3 cachées');
ok(e.plus === 'Voir les 3 autres sorties du samedi' && e.n === 9, `AFF02 : bouton « ${e.plus} »`);
ok(e.reste === 's2' && e.ordre === "Ce qui vous ressemble d'abord", 'AFF02 : filet « Puis le reste du jour » sur la première sortie qui n\'est pas pour vous');
const g = etatBloc(l, { gratuit: true, enfants: null, seulEnfants: false }, { limite: 4 });
ok(g.n === 5 && g.cachees.has('s1') && !g.cachees.has('s0') && g.cachees.has('s8') && g.plus === 'Voir l’autre sortie', 'AFF02 : filtre Gratuit du profil et limite de 4');

// LOG16 : un instantané périmé reste servi, marqué « perime » ; absent, liste vide.
const r = sortiesVar(31);
if (r.source === 'absent') console.log("saut  pas d'instantané local du Var : LOG16 non testé sur données");
else {
  const age = (Date.now() - Date.parse(r.genereLe!)) / 3600_000;
  ok(r.source === (age > AGE_MAX_H ? 'perime' : 'instantane'), `LOG16 : instantané de ${Math.round(age)} h servi (${r.source}, ${r.liste.length} sorties)`);
  ok(r.liste.every(s => s.lien === '' || /^https?:\/\//.test(s.lien)), 'SEC04 : tous les liens de l\'instantané en http(s)');
}

console.log(echecs ? `${echecs} échec(s)` : 'tout est bon');
process.exit(echecs ? 1 : 0);
