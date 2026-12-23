// D8 (22/12/2026) : une liste aux droits réservés ne garde aucun texte en base, mais le texte du message passe à l'import
// (texte_faits) pour les faits pratiques ; une liste « libres » garde son texte (texte_source) comme avant.
// Lancer : node tests/faits-pages.test.mjs
import { formater } from '../collecte/listes/extraire.mjs';
import { lireFaits } from '../src/lib/faits-pratiques.ts';
let echecs = 0;
const ok = (c, q, v) => { if (!c) echecs++; console.log((c ? 'ok    ' : 'ÉCHEC ') + q + (c || v === undefined ? '' : ' => ' + JSON.stringify(v))); };
const e = { titre: 'Séminaire de droit public', date: '2027-02-03', texte_bloc: 'Séminaire de droit public, 3 février 2027 à 14 h. Entrée libre sur inscription obligatoire : https://framaforms.org/x' };
const r = formater({ ...e }, { annonce: {} }, { droits: 'reserves' }, { aujourdhui: '2026-12-22', par: 'regles' });
ok(r.texte_source === '' && r.texte_faits.includes('inscription obligatoire'), 'liste réservée : rien en base, texte pour les faits', r);
const l = formater({ ...e }, { annonce: {} }, { droits: 'libres' }, { aujourdhui: '2026-12-22', par: 'regles' });
ok(l.texte_source.includes('inscription obligatoire') && !l.texte_faits, 'liste libre : texte gardé comme avant', l);
const f = lireFaits({ titre: r.titre, type: 'seminaire', date_debut: r.date, texte_source: r.texte_faits });
ok(f.inscription === 'obligatoire' && f.inscription_lien === 'https://framaforms.org/x', 'faits tirés du texte transmis', f);
console.log(echecs ? `\n${echecs} échec(s)` : '\nTout est bon.');
process.exit(echecs ? 1 : 0);
