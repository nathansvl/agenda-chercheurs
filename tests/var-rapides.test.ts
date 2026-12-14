// Défauts rapides de la passe 3 à l'aveugle du Var (14/12/2026) : un contrôle par défaut corrigé, sans réseau ni base.
// C2 titre et coup de cœur sans vraie correspondance ; C3 sans enfants, âges, étiquette « avec les enfants » le soir ;
// C6 créneaux (journée qui finit tard, soirée en semaine seulement) ; C8 trajet d'une sortie sans coordonnées.
// Lancer : ESSAI_JOUR=2026-12-11 npx tsx tests/var-rapides.test.ts   (code de sortie 1 au moindre écart)
import { scoreSortie, classer, auRangDuBas } from '../src/lib/var-pertinence';
import { nettoyer, momentsDuJour } from '../src/lib/var-profil';
import { trajetParVille, departDeCommune, communeDuNom } from '../src/lib/var-trajets';
import { sortiesVar, faitsDit } from '../src/lib/var-sorties';
import { contenuSemaine } from '../src/lib/var-mail-semaine';
import { selectionVar } from '../src/lib/var-selection';

let echecs = 0;
const ok = (cond: unknown, quoi: string) => { if (!cond) echecs++; console.log((cond ? 'ok    ' : 'ÉCHEC ') + quoi); };
const S = (x: Partial<Parameters<typeof scoreSortie>[0]>) => ({ titre: 'Sortie', resume: '', type: 'fete', themes: [], public: 'tout', ages: null, trajet: 20, ...x });

// C3 : sans enfants, une sortie « avec les enfants » (famille) descend au rang du bas, sauf si elle touche un intérêt.
const sansEnf = { interets: ['musique.jazz'], passions: [], enfants: false };
const animations = S({ titre: 'Journée d\'animations, maquillage et jeux', enfants: true, trajet: 5 });
const concert = S({ titre: 'Concert de jazz', themes: ['musique.jazz'], type: 'concert', trajet: 25 });
const loto = S({ titre: 'Loto', trajet: 10 });
ok(auRangDuBas(animations, sansEnf), 'C3 : sans enfants, une sortie familles va au rang du bas');
ok(classer([animations, loto, concert], sansEnf).map(s => s.titre).indexOf(animations.titre) === 2, 'C3 : la journée familles passe après le loto et le concert');
ok(!auRangDuBas(S({ titre: 'Jazz en famille', themes: ['musique.jazz'], enfants: true }), sansEnf, true), 'C3 : une sortie familles qui touche un intérêt reste à sa place');
// C3 : parent d'une enfant de 3 ans, « dès 6 ans » au rang du bas.
const parent3 = { interets: [], passions: [], enfants: true, ages: ['0-3'] };
ok(auRangDuBas(S({ titre: 'Les Pitchouns', public: 'enfants', ages: [6, null] }), parent3), 'C3 : « dès 6 ans » au rang du bas pour une enfant de 3 ans');
ok(!auRangDuBas(S({ titre: 'Éveil musical', public: 'enfants', ages: [1, 4] }), parent3), 'C3 : « de 1 à 4 ans » reste');

// C6 : journée seule, ce qui commence l'après-midi et finit tard descend ; un marché de 10 h à 20 h reste.
const journee = { interets: [], passions: [], enfants: null, moments: ['journee'] };
ok(auRangDuBas(S({ titre: 'YA DEGUN', heure: '17 h', h1: '23:30' }), journee), 'C6 : 17 h à 23 h 30 au rang du bas pour « en journée »');
ok(!auRangDuBas(S({ titre: 'Marché', heure: '10 h', h1: '20:00' }), journee), 'C6 : marché de 10 h à 20 h gardé');
const soir = { interets: [], passions: [], enfants: null, moments: ['soir'] };
ok(auRangDuBas(S({ titre: 'Marché du lundi', heure: '8 h', h1: '13:00' }), soir), 'C6 : marché du matin au rang du bas pour « en soirée »');
ok(!auRangDuBas(S({ titre: 'Concert', heure: '20 h' }), soir), 'C6 : concert de 20 h gardé pour « en soirée »');
// C6 : moments séparés semaine et week-end ; ancien cookie « soir » seul ne vaut pas le week-end.
const vieux = nettoyer({ moments: ['soir'], fait: true });
ok(vieux.momentsWe.length === 0 && momentsDuJour(vieux, 6).length === 0 && momentsDuJour(vieux, 2)[0] === 'soir', 'C6 : ancien profil « en soirée » : semaine seulement');
ok(momentsDuJour(nettoyer({ moments: ['journee'] }), 0)[0] === 'journee', 'C6 : ancien profil « en journée » : vaut aussi le dimanche');
ok(momentsDuJour(nettoyer({ moments: ['soir'], momentsWe: ['journee'] }), 6)[0] === 'journee', 'C6 : le samedi suit les moments du week-end');

// C8 : trajet d'une sortie sans coordonnées, estimé depuis sa commune.
const drag = departDeCommune(communeDuNom('Draguignan')!);
const t = trajetParVille(drag, 'Saint-Mandrier-sur-Mer');
ok(t && t.estime && t.min > 45, `C8 : Saint-Mandrier depuis Draguignan estimé (${t?.min} min), au-delà de 45`);
ok(trajetParVille(drag, 'Nulle-part-sur-Lune') === null, 'C8 : commune inconnue, pas de trajet inventé');
// LOG18 (revue du 14/12/2026) : sans sortie dans l'instantané local, les contrôles « aucun défaut » ci-dessous passaient à
// vide (une liste vide n'a aucun défaut). Ils exigent maintenant une liste non vide, sinon ils sont sautés et le disent.
const r = sortiesVar(21, drag);
if (!r.liste.length) console.log("saut  aucune sortie dans l'instantané local du Var (absent, ou ESSAI_JOUR après ses sorties) : C8, C3, C2, C6 sur données réelles non testés");
else {
  ok(r.liste.length > 50, `instantané local : ${r.liste.length} sorties${r.source === 'perime' ? ' (instantané périmé, gardé avec sa date)' : ''}`);
  const sansCoord = r.liste.filter(s => s.trajet == null);
  ok(sansCoord.length <= 1, `C8 : sorties sans trajet depuis Draguignan : ${sansCoord.length}`);
  const corps = r.liste.find(s => /Corps Sonore/.test(s.titre));
  if (corps) ok(corps.trajet != null && corps.trajetEstime, `C8 : la chorale de La Seyne a un trajet estimé (${corps.trajet} min)`);
  ok(faitsDit({ ...r.liste[0], trajet: null } as any, { commune: 'Draguignan' }).includes('temps de route inconnu'), 'C8 : un trajet inconnu se dit');

  // C3 : plus d'étiquette « avec les enfants » sur une sortie qui commence à 20 h sans âge annoncé.
  const tard = r.liste.filter(s => s.enfants && s.h0 >= '20:00' && !s.ages);
  ok(tard.length === 0, `C3 : sorties « avec les enfants » à 20 h ou après sans âges : ${tard.length}`);

  // C2 : mail, pas de coup de cœur sans correspondance ; avec, un coup de cœur qui touche les goûts.
  const base = { fait: true, depart: drag, commune: drag.code };
  // Profil de Lucas (X7) : jeux vidéo et e-sport, presque rien ce week-end dans le Var.
  const rare = nettoyer({ ...base, interets: ['jeux.video'], passions: ['e-sport'] });
  const c = contenuSemaine(rare);
  ok(c.peuPourVous ? c.phare === null : c.pourVous, `C2 : profil rare (${c.peuPourVous ? 'peu pour vous dit' : 'correspondance réelle'}) : pas de coup de cœur trompeur`);
  const jazzP = nettoyer({ ...base, interets: ['musique'] });
  const cj = contenuSemaine(jazzP);
  ok(!cj.phare || cj.pourVous || !cj.trie, 'C2 : un coup de cœur à qui a des goûts touche toujours ces goûts');

  // C3 et C6 dans le mail : rien du rang du bas parmi « En semaine ».
  const sansE = nettoyer({ ...base, interets: ['musique'], enfants: false, moments: ['soir'] });
  const cs = contenuSemaine(sansE);
  ok(cs.enSemaine.every((s: any) => !s.score.bas), 'C6 : « En semaine » ne propose rien du rang du bas');

  // Sélection de la page : le samedi d'un profil « soir en semaine » n'a pas de rang du bas lié au moment.
  const sel = selectionVar(nettoyer({ ...base, moments: ['soir'], momentsWe: [] }));
  ok(sel.we.samL.length > 0 && sel.we.samL.every(s => !s.score.bas), 'C6 : samedi sans relégation pour un profil « en soirée » en semaine seulement');
}

console.log(echecs ? `${echecs} échec(s)` : 'tout est bon');
process.exit(echecs ? 1 : 0);
