// 14/12/2026 : non-régression du défaut signalé par une utilisatrice (une soutenance annoncée par une liste Sympa, sans lieu,
// ville, résumé ni intervenants, et dont le lien menait à la page de la liste, aux archives réservées aux abonnés).
// Trois courriels réels rendus anonymes (tests/fixtures/listes) passent par la même chaîne que la collecte, sans base ni IA.
//   node tests/listes-annonces.test.mjs
import fs from 'node:fs';
import { lireCourriel } from '../collecte/listes/mime.mjs';
import { nettoyer, decouper, parRegles, controler, formater, annonceDe, pageFermee, sansContacts, lienUtile } from '../collecte/listes/extraire.mjs';
import { ressemblance } from '../collecte/listes/public.mjs';

const CONF = JSON.parse(fs.readFileSync(new URL('../collecte/listes.json', import.meta.url), 'utf8')).listes;
const AJD = '2026-12-14', AN = '2027-12-14';
let echecs = 0, cas = 0;
const ok = (cond, quoi) => { cas++; if (!cond) { echecs++; console.log('ÉCHEC ' + quoi); } };

function extraire(fichier) {
  const c = lireCourriel(fs.readFileSync(new URL('./fixtures/listes/' + fichier, import.meta.url)));
  const liste = CONF.find(l => l.list_id && l.list_id.split('.')[0] === c.listId.split('.')[0]) ?? null;
  c.annonce = annonceDe(liste, c.listId);
  const texte = nettoyer(c.texte);
  const blocs = decouper(texte, c.date ?? new Date());
  const r = blocs.map(b => parRegles(b, c, { seul: blocs.length === 1, aujourdhui: AJD }));
  const bon = r.find(x => x.evenement);
  if (!bon) return { motif: r.map(x => x.motif).join(', ') };
  const pb = controler(bon.evenement, c, c.sujet + '\n' + texte, { aujourdhui: AJD, dansUnAn: AN });
  return pb ? { motif: pb } : formater(bon.evenement, c, liste, { aujourdhui: AJD, par: 'regles' });
}
const sansContact = (e) => !/@|\b0\d([ .]?\d{2}){4}\b|\+33/.test(JSON.stringify([e.lieu, e.intervenants, e.resume, e.texte_source]));

// 1. Soutenance annoncée sur une liste Sympa, sans aucun lien public dans le message.
const s = extraire('soutenance-sympa.eml');
ok(!s.motif, `soutenance : retenue (${s.motif})`);
ok(s.lien === '', `soutenance : aucun lien (pas la page de la liste) : « ${s.lien} »`);
ok(s.date === '2026-12-16' && s.heure === '09:00' && s.fin === '13:00', `soutenance : date et heures (${s.date} ${s.heure}-${s.fin})`);
ok(/54 boulevard Raspail/.test(s.lieu) && /A07_37/.test(s.lieu) && /Ehess/i.test(s.lieu), `soutenance : lieu, adresse et salle (« ${s.lieu} »)`);
ok(s.ville === 'Paris', `soutenance : ville (« ${s.ville} »)`);
ok(/Personne Une \(EHESS, Directeur de thèse\)/.test(s.intervenants) && /Personne Quatre/.test(s.intervenants), `soutenance : jury (« ${s.intervenants} »)`);
ok(/^Cette thèse suit/.test(s.resume) && s.resume.length <= 500, `soutenance : résumé recopié et court (« ${s.resume.slice(0, 60)}… »)`);
ok(s.annonce_par === 'ASES' && s.annonce_genre === 'liste' && s.annonce_inscription === 'https://groupes.renater.fr/sympa/subscribe/ases', `soutenance : annonce et inscription (${s.annonce_par}, ${s.annonce_inscription})`);
ok(s.visio === true, 'soutenance : suivie aussi à distance');
ok(sansContact(s), 'soutenance : ni adresse mail ni téléphone');

// 2. Séminaire avec une ligne « Lieu : » et un lien public : le lien est gardé, l'annonce aussi (bouton secondaire).
const p = extraire('seminaire-lieu-lien.eml');
ok(!p.motif, `séminaire : retenu (${p.motif})`);
ok(p.lien === 'https://www.exemple-labo.fr/seminaires/historiographie', `séminaire : lien public gardé (« ${p.lien} »)`);
ok(/salle Cavaillès/.test(p.lieu) && p.ville === 'Paris', `séminaire : lieu et ville (« ${p.lieu} », ${p.ville})`);
ok(/Personne Six/.test(p.intervenants), `séminaire : intervenant (« ${p.intervenants} »)`);
ok(/historiens de la philosophie/.test(p.resume), `séminaire : résumé (« ${p.resume.slice(0, 60)} »)`);
ok(p.annonce_inscription.endsWith('/sympa/subscribe/philosophieantique'), 'séminaire : inscription à la liste');
ok(sansContact(p), 'séminaire : ni adresse mail ni téléphone');

// 3. Journée d'étude sans ligne « Lieu : » ni lien : lieu lu dans la phrase, liste Sympa du CNRS (wws).
const j = extraire('seminaire-sans-lien.eml');
ok(!j.motif, `journée : retenue (${j.motif})`);
ok(j.lien === '', 'journée : aucun lien');
ok(/8 place Paul Ricoeur/.test(j.lieu) && /salle 533/.test(j.lieu) && j.ville === 'Paris', `journée : lieu et ville (« ${j.lieu} », ${j.ville})`);
ok(j.heure === '09:30' && j.fin === '16:00', `journée : heures (${j.heure}-${j.fin})`);
ok(/alternances de diathèse/.test(j.resume), 'journée : résumé');
ok(j.annonce_inscription === 'https://listes.services.cnrs.fr/wws/subscribe/parislinguists', `journée : inscription (${j.annonce_inscription})`);

// 4. Pages fermées et pages publiques ; contacts retirés ; titres theses.fr comparés.
for (const u of ['https://groupes.renater.fr/sympa/info/ases', 'https://listes.services.cnrs.fr/wws/info/parislinguists', 'https://listes.ens-lyon.fr/sympa/arc/x', 'https://mail.python.org/mailman/listinfo/x'])
  ok(pageFermee(u), 'page fermée : ' + u);
for (const u of ['https://theses.fr/s308599', 'https://groups.google.com/g/sts_sverige/c/b5BbwDhGQCE', 'https://listserv.linguistlist.org/pipermail/linguist/2026-May/123728.html', 'https://www.ehess.fr/fr/soutenance'])
  ok(!pageFermee(u), 'page publique : ' + u);
for (const u of ['https://visio.numerique.gouv.fr/abc-defg-hij', 'https://univ.zoom.us/j/123456789', 'https://meet.google.com/abc-defg-hij'])
  ok(!lienUtile(u), 'salle de visio, pas une page : ' + u);
ok(lienUtile('https://esrea.org/'), 'page publique gardée');
ok(sansContacts('Écrire à x.y@exemple.org ou au 06 12 34 56 78, +33 1 23 45 67 89.') === 'Écrire à ou au,.' || !/@|\d{2} \d{2}/.test(sansContacts('Écrire à x.y@exemple.org ou au 06 12 34 56 78, +33 1 23 45 67 89.')), 'contacts retirés');
ok(ressemblance('Soutenance de thèse - Sociohistoire des philosophies environnementales francophones',
  'Des philosophies dans la nature : contribution à une sociohistoire des philosophies environnementales francophones (1992-2026)') >= 0.8, 'theses.fr : même thèse reconnue');
ok(ressemblance('Soutenance de thèse - Sociohistoire des philosophies environnementales francophones', 'Philosophie de la nature chez Spinoza') < 0.8, 'theses.fr : autre thèse écartée');

console.log(echecs ? `${echecs} échec(s) sur ${cas}` : `ok : ${cas} cas`);
process.exit(echecs ? 1 : 0);
