// F3 (passe à l'aveugle C3, 24/12/2026) : inscription et visio dites « non indiquées » alors que la page de l'organisateur
// les donne. Cas réels des testeurs (Z7-07 GTMFS, Z6-07 JE mal-logement, Z1-08 La responsabilité climatique), puis leurs
// voisins dans les cinq langues, et les cas qui ne doivent rien donner.
// Lancer : npx tsx tests/faits-c3.test.ts
import { lireFaits, retirerGabarit, pagesGeneriques, type Source } from '../src/lib/faits-pratiques';

let echecs = 0;
const ok = (cond: unknown, quoi: string, vu?: unknown) => { if (!cond) echecs++; console.log((cond ? 'ok    ' : 'ÉCHEC ') + quoi + (cond || vu === undefined ? '' : ' => ' + JSON.stringify(vu))); };
const ev = (x: Partial<Source>): Source => ({ titre: 'Colloque', type: 'colloque', date_debut: '2027-03-08', texte_source: '', ...x });

// ---------------------------------------------------------------- Z7-07 : GTMFS 2027 (sciencesconf, page d'accueil du colloque)
const gtmfs = `Important Dates
Submission deadline: January 8th, 2027
Author notification: January 22nd, 2027
Registration open: December, 2026
End of registrations: February 8th, 2027
Seminar: March 8-12, 2027`;
let f = lireFaits(ev({ titre: 'GTMFS 2027', texte_source: gtmfs, lien: 'https://gtmfs2027.sciencesconf.org' }));
ok(f.inscription === 'conseillee', 'Z7-07 GTMFS : « Registration open / End of registrations » demande une inscription', f);
ok(f.inscription_avant === '2027-02-08', 'Z7-07 GTMFS : clôture des inscriptions le 8 février 2027', f);
// ---------------------------------------------------------------- Z6-07 : JE « Catégorisations du mal-logement » (liste, sans texte)
f = lireFaits(ev({ titre: 'JE Catégorisations du mal-logement', date_debut: '2027-01-19', texte_source: '', lien: 'https://framaforms.org/inscription-categories-et-mal-logement-je-du-19-janvier-1796540452' }));
ok(f.inscription === 'conseillee' && f.inscription_lien?.startsWith('https://framaforms.org/'), 'Z6-07 : le lien de la fiche est le formulaire d’inscription', f);
// ---------------------------------------------------------------- Z1-08 : La responsabilité climatique (univ-droit, page relue)
const climat = `Informations pratiques
Amphithéâtre 19000, domaine universitaire de Jacob-Bellecombette
Possibilité de suivre la conférence en visio (lien sur demande)
contacts : gestionnaire-cerdaf@univ-smb.fr mailto:gestionnaire-cerdaf@univ-smb.fr - claire.portier@univ-smb.fr`;
f = lireFaits(ev({ titre: 'La responsabilité climatique', type: 'conference', date_debut: '2027-01-18', texte_source: climat, visio: true, lien: 'https://univ-droit.fr/x' }));
ok(f.visio_demande === 'demande', 'Z1-08 : « visio (lien sur demande) » est un lien sur demande', f);
ok(f.visio_contact === 'mailto:gestionnaire-cerdaf@univ-smb.fr', 'Z1-08 : l’adresse à qui le demander suit', f);
ok(!f.visio_lien, 'Z1-08 : aucun lien de salle inventé', f);

// ---------------------------------------------------------------- voisins
const insc = (t: string, x: Partial<Source> = {}) => lireFaits(ev({ texte_source: t, ...x }));
ok(insc('Clôture des inscriptions le 15 janvier 2027.').inscription === 'conseillee', '« Clôture des inscriptions le 15 janvier 2027 »');
ok(insc('Clôture des inscriptions le 15 janvier 2027.').inscription_avant === '2027-01-15', 'clôture lue : 15 janvier 2027');
ok(insc('Date limite d’inscription : 3 mars 2027').inscription_avant === '2027-03-03', '« Date limite d’inscription : 3 mars 2027 »');
ok(insc('Registration deadline: 1 February 2027').inscription_avant === '2027-02-01', '« Registration deadline: 1 February 2027 »');
ok(insc('Anmeldeschluss: 12.02.2027').inscription_avant === '2027-02-12', '« Anmeldeschluss: 12.02.2027 »');
ok(insc('Inscriptions ouvertes jusqu’au 20 février 2027').inscription === 'conseillee', '« Inscriptions ouvertes jusqu’au… »');
ok(insc('Inscription obligatoire. Clôture des inscriptions le 10 mars 2027.').inscription === 'obligatoire', 'obligatoire l’emporte sur la clôture');
ok(insc('Entrée libre, sans inscription.').inscription === 'libre' && !insc('Entrée libre, sans inscription.').inscription_avant, 'sans inscription : aucune date');
ok(insc('', { lien: 'https://docs.google.com/forms/d/e/1FAIpQ/viewform' }).inscription_lien?.includes('docs.google.com/forms'), 'lien de fiche Google Forms');
ok(insc('', { lien: 'https://www.weezevent.com/colloque-x' }).inscription === 'conseillee', 'lien de fiche Weezevent');
ok(insc('', { lien: 'https://www.univ.fr/registration/colloque-x' }).inscription === 'conseillee', 'lien de fiche « /registration/ »');
ok(!insc('', { lien: 'https://www.univ.fr/actualites/inscriptions-ouvertes-au-master' }).inscription, 'une page d’actualité qui parle d’inscriptions n’est pas un formulaire');
ok(!insc('', { lien: 'https://lab.fr/agenda/seminaire-x' }).inscription, 'lien ordinaire : rien');
ok(!insc('', { lien: 'https://framaforms.org/abonnement-newsletter-123' }).inscription_lien, 'formulaire d’abonnement à la lettre : pas une inscription');
ok(insc('Sans inscription.', { lien: 'https://framaforms.org/sondage-123' }).inscription === 'libre' && !insc('Sans inscription.', { lien: 'https://framaforms.org/sondage-123' }).inscription_lien, '« sans inscription » l’emporte sur un formulaire');
const vd = (t: string) => lireFaits(ev({ texte_source: t, visio: true }));
ok(vd('Hybrid event. The Zoom link will be sent to registered participants.').visio_demande === 'inscription', 'lien Zoom envoyé aux inscrits');
ok(vd('Le lien de connexion sera communiqué aux inscrits la veille.').visio_demande === 'inscription', 'lien communiqué aux inscrits');
ok(vd('Online participation possible, link on request: jane.doe@uni.edu').visio_contact === 'mailto:jane.doe@uni.edu', 'link on request, avec l’adresse');
ok(vd('Teilnahme auch online möglich, Zugangslink auf Anfrage.').visio_demande === 'demande', 'auf Anfrage');
ok(!vd('Rejoindre : https://zoom.us/j/123456789').visio_demande, 'un vrai lien Zoom reste un lien');
ok(lireFaits(ev({ texte_source: 'Rejoindre : https://zoom.us/j/123456789', visio: true })).visio_lien === 'https://zoom.us/j/123456789', 'lien Zoom gardé');
ok(!vd('Programme sur demande auprès du secrétariat.').visio_demande, '« programme sur demande » ne parle pas de visio');
ok(!vd('Le séminaire se tient en salle 3.').visio_demande, 'rien sur la visio : rien');
ok(!lireFaits(ev({ type: 'appel', texte_source: 'Lien sur demande', date_limite: '2027-01-01' })).visio_demande, 'un appel ne reçoit pas de visio sur demande');
// Gabarit : la même adresse de contact sur la moitié des pages d'un site est retirée, la mention « sur demande » reste.
const lignes = Array.from({ length: 6 }, (_, i) => ({ hote: 'x.fr', f: { visio_demande: 'demande', visio_contact: 'mailto:secretariat@x.fr' } as Record<string, unknown> }));
retirerGabarit(lignes);
ok(lignes.every(l => !l.f.visio_contact && l.f.visio_demande === 'demande'), 'gabarit : l’adresse répétée est retirée, pas la mention');

const stanford = lireFaits(ev({ titre: 'Food Sense', source: 'localist', lien: 'https://events.stanford.edu/event/food-sense', texte_source: 'This is a live webinar. Sessions will be recorded and a one-week link to the recording will be shared with all registered participants.' }));
ok(stanford.visio_demande === undefined, 'Stanford : le lien de l’enregistrement envoyé aux inscrits n’est pas celui de la visio', stanford);
const zoomInscrits = lireFaits(ev({ titre: 'Webinar', texte_source: 'The Zoom link will be sent to registered participants the day before.' }));
ok(zoomInscrits.visio_demande === 'inscription', 'le lien Zoom envoyé aux inscrits reste reconnu', zoomInscrits);
// Pause de Noël d'H-Soz-Kult (24/12/2026) : le même message sur toutes les pages ; l'IRIF : une adresse pour plusieurs séances.
const noel = 'Clio-online · Frohe Weihnachten 2026. Wir sind in der Weihnachtspause und am 4. Januar 2027 wieder für Sie da.';
const pg = [1, 2, 3].map(i => ({ statut: 'ok', texte: noel, url: `https://www.hsozkult.de/event/id/event-16563${i}` }));
const irif = [1, 2, 3].map(() => ({ statut: 'ok', texte: 'Séminaire Picube, programme', url: 'https://www.irif.fr/seminaires/picube/index' }));
const vraie = { statut: 'ok', texte: 'Anmeldung bis 10. Januar an huhn@hfbk-dresden.de', url: 'https://www.hsozkult.de/event/id/event-165639' };
const g = pagesGeneriques([...pg, ...irif, vraie]);
ok(pg.every(p => g.has(p)), 'H-Soz-Kult en pause : les pages de vacances sont ignorées');
ok(!g.has(vraie) && irif.every(p => !g.has(p)), 'une vraie page et une adresse partagée par des séances restent lues');
console.log(echecs ? `\n${echecs} échec(s)` : '\nTous les cas passent.');
process.exit(echecs ? 1 : 0);
