// « Ajouter à mon agenda », itinéraire, sélection commune page et mail, règles d'affichage des fiches (10/12/2026, tests W1
// à W7, P3, P4, P8, P9). Sans base ni serveur : fonctions pures, puis l'instantané du Var s'il est là.
// Usage : ESPACE=var npx tsx tests/var-agenda.test.ts   (code 1 au moindre écart)
import { parisVersUtc, creneau, lienGoogle, lienOutlook, icsSortie, itineraire } from '../src/lib/var-agenda';
import { heureBrute, estComplet, typeCorrige, lieuPrecis, horaireDit, sortiesVar } from '../src/lib/var-sorties';
import { epreuveAdulte } from '../src/lib/var-themes';
import { chercherInterets } from '../src/lib/var-lexique';
import { selectionVar, passeProfil } from '../src/lib/var-selection';
import { contenuSemaine } from '../src/lib/var-mail-semaine';
import { DEFAUT } from '../src/lib/var-profil';

let echecs = 0;
const ok = (c: unknown, m: string) => { console.log((c ? 'ok    ' : 'ÉCHEC ') + m); if (!c) echecs++; };

// 1. Heures et fuseau
ok(parisVersUtc('2026-12-12', '14:00') === '2026-12-12T13:00:00Z', 'Paris en hiver : UTC+1');
ok(parisVersUtc('2027-07-14', '21:30') === '2027-07-14T19:30:00Z', 'Paris en été : UTC+2');
ok(heureBrute('00:00') === '' && heureBrute('9:05') === '09:05', 'minuit n\'est pas une heure (« 0 h » au Fort Balaguier)');
ok(horaireDit({ heure: '14 h', heureFin: '17 h' }) === '14 h à 17 h' && horaireDit({ heure: '14 h', heureFin: '' }) === '14 h', 'horaire avec fin');

const s = { id: 'x1', titre: 'Concert, orgue; et voix', debut: '2026-12-12', fin: '2026-12-12', jours: ['2026-12-12'], continu: false, h0: '20:30', h1: '',
  lieuPrecis: 'Église Saint-Louis', ville: 'Hyères', lieu: 'Église Saint-Louis, Hyères', adresse: '', lien: 'https://exemple.org/c', phrase: 'Un concert.', lat: 43.12, lon: 6.13 };
const c = creneau(s);
ok(c.jour === '2026-12-12' && c.debut === '20:30' && c.fin === '22:30', 'sans fin : deux heures');
ok(creneau({ ...s, h0: '' }).journee, 'sans heure : la journée');
ok(creneau({ ...s, continu: true, jours: ['2026-12-10', '2026-12-11', '2026-12-12'] }, '2026-12-11').jour === '2026-12-11', 'exposition : le jour choisi');
const g = new URL(lienGoogle(s));
ok(g.hostname === 'calendar.google.com' && g.searchParams.get('dates') === '20261212T203000/20261212T223000' && g.searchParams.get('ctz') === 'Europe/Paris', 'lien Google Agenda');
const o = new URL(lienOutlook(s));
ok(o.searchParams.get('startdt') === '2026-12-12T19:30:00Z' && o.searchParams.get('subject') === s.titre, 'lien Outlook en UTC');
const ics = icsSortie(s, undefined, new Date('2026-12-10T10:00:00Z'));
ok(ics.includes('DTSTART;TZID=Europe/Paris:20261212T203000') && ics.includes('SUMMARY:Concert\\, orgue\\; et voix') && ics.includes('\r\nEND:VCALENDAR\r\n'), '.ics : heure de Paris, texte échappé, fins de ligne CRLF');
ok(ics.split('\r\n').every(l => Buffer.byteLength(l) <= 75), '.ics : lignes pliées à 75 octets');
const it = new URL(itineraire(s, { code: '83069', nom: 'Hyères', commune: 'Hyères', lat: 43.1, lon: 6.1, genre: 'c' }, 'transit'));
ok(it.searchParams.get('travelmode') === 'transit' && it.searchParams.get('destination') === '43.12,6.13' && it.searchParams.get('origin') === '43.1,6.1', 'itinéraire en transports depuis le départ');

// 2. Fiches
ok(estComplet('Visite guidée - Spéciale 13 desserts - COMPLET') && !estComplet('Les Hivernales - Programme complet des animations'), 'COMPLET masqué, « programme complet » gardé');
ok(typeCorrige('exposition', 'Winter Climbing Days', 'Compétition de bloc', ['sport.escalade']) === 'sport', 'escalade rangée exposition : sport');
ok(typeCorrige('exposition', 'Exposition de photos de montagne', '', ['sport.escalade']) === 'exposition', 'vraie exposition gardée');
ok(epreuveAdulte({ titre: '26e Trail de Noël', resume: '3 parcours : 16 km, 27 km et 33 km. Défi du Père Noël.', type: 'sport' }), 'trail de 16 à 33 km : épreuve d\'adulte');
ok(!epreuveAdulte({ titre: 'Trail des enfants', resume: '2 km', type: 'sport' }), 'trail des enfants : pour les enfants');
ok(lieuPrecis('Place Lurçat, Place Lurçat, La Seyne-sur-Mer, 83500, France', 'La Seyne-sur-Mer') === 'Place Lurçat', 'adresse sans doublon ni pays');
ok(lieuPrecis('Fort Balaguier, 924, Corniche Bonaparte, La Seyne-sur-Mer, 83500, France', 'La Seyne-sur-Mer') === 'Fort Balaguier, 924 Corniche Bonaparte', 'numéro recollé à sa rue');

// 3. Centres d'intérêt
const premier = (q: string) => chercherInterets(q, 10).noeuds[0]?.code;
ok(premier('apnée') === 'mer.plongee' && !chercherInterets('apnée').termes.some(t => /sommeil/i.test(t.t)), 'apnée : plongée, pas apnée du sommeil');
ok(premier('vin') === 'terroir.vin' && !chercherInterets('vin').termes.some(t => /vinaigrette/i.test(t.t)), 'vin : œnologie, pas vinaigrette');
ok(premier('lieux secrets') === 'patrimoine.visites.insolite', 'lieux secrets : visites insolites');
ok(premier('phare') === 'patrimoine.monuments.phares' && !chercherInterets('phare').termes.some(t => /gardien/i.test(t.t)), 'phare : Phares d\'abord, pas de métier');
for (const [q, code] of [['aquagym', 'sport.nautique'], ['afterwork', 'fetes.soirees'], ['thé dansant', 'fetes.village.bal'], ['rencontrer du monde', 'fetes.soirees'],
  ['bébé', 'famille.tout-petits'], ['randonnée en groupe', 'nature.randonnee'], ['ouvertures exceptionnelles', 'patrimoine.visites.insolite']] as const)
  ok(premier(q) === code, `« ${q} » : ${code}`);
ok(!chercherInterets('plong').termes.some(t => /vaisselle|moniteur/i.test(t.t)), 'plong : aucun métier');

// 4. Sélection commune à la page et au mail
const inst = sortiesVar(21);
if (inst.liste.length) {
  ok(inst.liste.every(x => !estComplet(x.titre)), 'aucune sortie COMPLET');
  ok(inst.liste.every(x => !(x.enfants && epreuveAdulte(x))), 'aucune épreuve d\'adulte « avec les enfants »');
  for (const p of [{ ...DEFAUT, fait: true }, { ...DEFAUT, fait: true, interets: ['musique'], gratuit: true }, { ...DEFAUT, fait: true, enfants: true, seulEnfants: true }]) {
    const sel = selectionVar(p), m = contenuSemaine(p), pas = passeProfil(p);
    ok(JSON.stringify(sel.we.samL.filter(pas).map(x => x.id)) === JSON.stringify(m.samL.map(x => x.id))
      && JSON.stringify(sel.we.dimL.filter(pas).map(x => x.id)) === JSON.stringify(m.dimL.map(x => x.id)),
      `mail = page, mêmes sorties dans le même ordre (${m.samL.length} samedi, ${m.dimL.length} dimanche${p.gratuit ? ', gratuit' : ''}${p.seulEnfants ? ', enfants' : ''})`);
  }
  const sel = selectionVar({ ...DEFAUT, fait: true });
  ok(sel.suivant.sam > sel.we.sam && sel.suivant.dim > sel.suivant.sam, 'week-end suivant : samedi et dimanche d\'après');
  ok(sel.parJour.filter(x => x.we).every(x => x.l.length === 0), 'les jours des deux week-ends ne sont pas répétés dans la bande');
} else console.log('—     instantané du Var absent : partie 4 sautée');

console.log(echecs ? `\n${echecs} ÉCHEC(S)` : '\nTout est bon.');
process.exit(echecs ? 1 : 0);
