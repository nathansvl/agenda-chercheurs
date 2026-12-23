// D13 (22/12/2026) : lecture des prix (src/lib/faits-pratiques.ts). Chaque cas est un défaut relevé en production sur les
// 130 prix relevés le 21/12, ou son équivalent dans une des cinq langues des sources.
// Lancer : npx tsx tests/faits-prix.test.ts
import { lireFaits, retirerGabarit, type Source } from '../src/lib/faits-pratiques';

let echecs = 0;
const ok = (cond: unknown, quoi: string, vu?: unknown) => { if (!cond) echecs++; console.log((cond ? 'ok    ' : 'ÉCHEC ') + quoi + (cond || vu === undefined ? '' : ' => ' + JSON.stringify(vu))); };
const ev = (x: Partial<Source>): Source => ({ titre: 'Colloque', type: 'colloque', date_debut: '2027-05-13', texte_source: '', ...x });
const prix = (texte: string, x: Partial<Source> = {}) => { const f = lireFaits(ev({ texte_source: texte, ...x })); return { gratuit: f.gratuit, prix: f.prix }; };

// ------------------------------------------------------------------ les défauts relevés en production
// P5, calenda-1435176 (Shawinigan) : sens inversé.
let f = prix('Frais Les frais de déplacement peuvent être partiellement subventionnés, sous réserve de disponibilités budgétaires. Aucuns frais d’inscription ne sont demandés pour présenter une communication dans le cadre des Rencontres. Direction scientifique Marie Delisle');
ok(f.gratuit === true && f.prix?.startsWith('Aucuns frais d’inscription ne sont demandés'), 'P5 : « Aucuns frais d’inscription » est gratuit, cité depuis « Aucuns »', f);
// calenda-1443971
f = prix("Fermeture des inscriptions : 22 octobre 2027 Frais d'inscription Le colloque est gratuit, à l'exception du dîner de gala, dont les frais seront à régler à l'enregistrement, à Vérone, en espèces.");
ok(f.gratuit === true, '« Le colloque est gratuit » est gratuit', f);
// Culture C17 et C45 : « Tarif Gratuit », « Tarif : gratuit ».
f = prix('La carte de France de Cassini. Une encyclopédie du territoire Tarif Gratuit Chef d’œuvre cartographique du XVIIIe siècle');
ok(f.gratuit === true, '« Tarif Gratuit » est gratuit', f);
f = prix('Dates : du 19 novembre au 31 janvier Public : tout public, petits et grands Tarif : gratuit Visites guidées : des créneaux peuvent être réservés');
ok(f.gratuit === true, '« Tarif : gratuit » est gratuit', f);
// fabula-138673 : une phrase sans somme n'est pas un tarif.
f = prix('C’est pourtant la situation ordinaire de nombreux travaux académiques sur le neuvième art, faute d’autorisation ou en raison de tarifs que les budgets de recherche ne permettent pas d’assumer.');
ok(f.gratuit === undefined && f.prix === undefined, '« des tarifs que les budgets… » n’est pas un tarif', f);
f = prix('l’association Hergé Genootschap ne versera pas les 35 000 euros que lui réclamaient les ayants droit du dessinateur.');
ok(f.prix === undefined, 'une somme réclamée en justice n’est pas un tarif', f);
// recherche-web, calenda-1448771 : pas de somme.
f = prix('Inscription ; tarifs non communiqués sur la page lue.');
ok(f.prix === undefined && f.gratuit === undefined, '« tarifs non communiqués » n’est pas un tarif', f);
f = prix('Date limite de paiement des frais d’inscription : 20 mars 2027 Colloque : 23 et 24 mars');
ok(f.prix === undefined, 'une date limite de paiement n’est pas un tarif', f);
// culture C03 : un livre en vente.
f = prix("L'album Midnight Shift (éd. Tanibis, 2026) est également en vente à l'accueil du cinéma, au tarif de 16 €.");
ok(f.prix === undefined, 'le prix d’un livre en vente n’est pas un tarif', f);
// calenda-1446591 : la citation part du calendrier.
f = prix('31 mars 2027 : date limite pour s’inscrire au tarif préférentiel 15 avril 2027 : publication du programme final 15 juillet 2027 : date limite de soumission Frais d’inscription (tarifs préférentiels) Enseignants-chercheurs : 200 $ US Étudiants : 100 $ US');
ok(f.gratuit === false && f.prix?.startsWith('Frais d’inscription (tarifs préférentiels) Enseignants-chercheurs : 200 $'), 'la citation commence aux frais, pas au calendrier', f);
// fabula-137833 : la citation commençait au milieu d'une parenthèse.
f = prix('il est nécessaire de s’acquitter d’une cotisation (jusqu’à 35 $) ainsi que de frais de participation à la conférence (jusqu’à 85 $). Ces montants sont modulables');
ok(f.prix === 'cotisation (jusqu’à 35 $) ainsi que de frais de participation à la conférence (jusqu’à 85 $)', 'citation entière, parenthèses fermées', f);
// fabula-138664 : la somme est dans la phrase suivante.
f = prix('ainsi que du coût d’inscription à la conférence. Celui-ci s’élève à 50 euros ; pour les étudiants, il est de 35 euros.');
ok(f.gratuit === false && /50 euros/.test(f.prix ?? ''), 'le coût annoncé puis chiffré dans la phrase suivante', f);
// calenda-1452724 : la citation partait de la date de la conférence.
f = prix('Registration deadline: 10 February 2027 Conference dates: 4–5 March 2027 Registration fees Regular fee: €335 Doctoral student fee: €225');
ok(f.prix === 'Registration fees Regular fee: €335 Doctoral student fee: €225', 'citation depuis « Registration fees »', f);
// hnet : un remboursement de voyage n'est pas un prix.
f = prix('Each invitee will have transport and accommodation costs reimbursed up to $800 dollars.');
ok(f.prix === undefined, 'un remboursement de voyage n’est pas un tarif', f);
f = prix('La Cnaf propose un soutien financier à des projets de recherche (10 000 € ou 25 000 €).');
ok(f.prix === undefined, 'un soutien financier n’est pas un tarif', f);
// Le prix d'entrée gardé quand l'hébergement est pris en charge dans la phrase d'avant (fabula-137236).
f = prix('Les frais d’hébergement, les déjeuners, et le repas de gala seront pris en charge par l’Université de Lille. Frais d’inscription : 50 euros (40 euros pour un doctorant)');
ok(f.gratuit === false && f.prix === 'Frais d’inscription : 50 euros (40 euros pour un doctorant)', 'hébergement pris en charge, inscription payante', f);
// Payant dit sans somme.
f = prix('Inscription payante à partir du 16 février 2027 (tarifs selon la date et la catégorie, doctorants à tarif réduit).');
ok(f.gratuit === false && f.prix?.startsWith('Inscription payante'), '« Inscription payante » sans somme', f);
// Pas de frais de voyage : ne dit rien du prix d'entrée.
f = prix('Il n’y a pas de frais de déplacement remboursés.');
ok(f.gratuit === undefined, '« pas de frais de déplacement » n’est pas une gratuité', f);

// ------------------------------------------------------------------ la négation dans les cinq langues
f = prix('En accès libre, sans inscription ni frais, en présentiel exclusivement.');
ok(f.gratuit === true, 'fr : sans inscription ni frais', f);
f = prix('Il n’y a pas de frais d’inscription.');
ok(f.gratuit === true && f.prix?.startsWith('Il n’y a pas de frais'), 'fr : il n’y a pas de frais d’inscription (citation depuis la négation)', f);
f = prix('There is no registration fee for this workshop.');
ok(f.gratuit === true && f.prix?.startsWith('no registration fee'), 'en : no registration fee', f);
f = prix('Es wird keine Teilnahmegebühr erhoben.');
ok(f.gratuit === true && f.prix?.startsWith('keine Teilnahmegebühr'), 'de : keine Teilnahmegebühr', f);
f = prix('La participación no tiene ningún coste para los asistentes.');
ok(f.gratuit === true, 'es : ningún coste', f);
f = prix('Non è prevista nessuna quota di iscrizione.');
ok(f.gratuit === true && f.prix?.startsWith('nessuna quota'), 'it : nessuna quota', f);
f = prix('KOSTEN? Mitglieder 40 €, Nichtmitglieder 75 €, ermäßigt ab 15 €; Tageskarten möglich');
ok(f.gratuit === false && f.prix?.startsWith('KOSTEN? Mitglieder 40 €'), 'de : Kosten chiffrés', f);

// hnet-20173748 : la citation commençait à la somme.
f = prix('All presenters must be CSJS members in good standing for 2027. An annual membership (beginning January 1) is CAN $36 for university faculty members, or $18 for graduate students.');
ok(f.gratuit === false && f.prix?.startsWith('membership'), 'citation depuis « membership »', f);

// D8 : bandeau de dons de H-Soz-Kult, présent sur toutes ses pages (« Was für alle kostenfrei zugänglich ist, ist nicht
// kostenlos zu betreiben »), lu comme une gratuité sur 189 fiches relues.
f = prix('Auch nach 30 Jahren gilt allerdings: Was für alle kostenfrei zugänglich ist, ist nicht kostenlos zu betreiben.');
ok(f.gratuit === undefined, 'bandeau de dons H-Soz-Kult : pas une gratuité', f);
f = prix('Die Teilnahme ist kostenfrei.');
ok(f.gratuit === true, 'de : Teilnahme ist kostenfrei', f);
f = prix('Fahrtkosten können nach Vorlage der Fahrkarten in Höhe von maximal 110 € erstattet werden.');
ok(f.prix === undefined, 'remboursement des billets de train : pas un tarif', f);
f = lireFaits(ev({ texte_source: 'Colloque. S’abonner à nos listes de diffusion https://www.efa.gr/inscription-a-la-newsletter/' }));
ok(f.inscription_lien === undefined, 'lien de lettre d’information : pas une inscription', f);

{
  // Gabarit : même Meet sur 6 pages sur 6 du site, retiré ; lien propre à une page, gardé.
  const g = Array.from({ length: 6 }, (_, i) => ({ hote: 'idhes.cnrs.fr', f: { visio_lien: 'https://meet.google.com/obh', ...(i === 0 ? { inscription_lien: 'https://x.fr/form' } : {}) } as Record<string, unknown> }));
  const r = retirerGabarit(g);
  ok(r.retires === 6 && g.every(x => x.f.visio_lien === undefined) && g[0].f.inscription_lien === 'https://x.fr/form', 'gabarit retiré, fait propre gardé', g);
}

console.log(echecs ? `\n${echecs} échec(s)` : '\nTout est bon.');
process.exit(echecs ? 1 : 0);
