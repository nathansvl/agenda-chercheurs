// Passe 3 (P3-03 et P3-18, 01/12/2026) : enregistrement au fil de la saisie, sans bouton.
// - Accueil : les dix testeurs avaient perdu leurs domaines, sujets, personnes ou ville en revenant sur un écran avant
//   « Continuer ». Chaque pastille, personne et commune retenue est désormais enregistrée dès qu'elle est ajoutée
//   (l'accueil n'est pas marqué fini pour autant).
// - Réglages : un bouton par rubrique faisait perdre une rubrique modifiée quand on en enregistrait une autre (P6).
// Reçoit les champs du formulaire (FormData) ; seuls les champs présents changent (fusionner, dans lib/profil).
import type { APIRoute } from 'astro';
import { programmerClassement } from '../../lib/classer-direct';
import { enregistrerProfil, profilDe } from '../../lib/profil';

const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const CHAMPS = new Set(['discipline', 'mots', 'suivies', 'eviter', 'evitees', 'depart', 'transport', 'sans_tgv', 'sans_tgv_present', 'temps_max', 'temps_exception', 'format',
  'types', 'types_presents', 'curiosite', 'recevoir_mail', 'jour_mail', 'langue',
  // P8-03 (passe 8) : laboratoire ou établissement, poste.
  'labos_json', 'labos_presents', 'postes', 'postes_presents',
  // 043 (07/12/2026) : case « Mesure d'usage » (opposition).
  'suivi', 'suivi_present',
  // P8-09 (passe 8, 02/12/2026) : l'heure de saisie (_seq, 039) était retirée ici, si bien qu'un enregistrement lent parti
  // avant un autre (ou avant l'envoi de sortie de page) le réécrivait en finissant après lui : trajet, jour du mail, poste
  // perdus. Elle passe désormais, et enregistrerProfil n'écrit que l'envoi le plus récent de chaque formulaire.
  '_seq',
  // G2 (passe C4, 25/12/2026) : heure d'ouverture de la page et champs qu'elle a changés (lib/profil, heuresChamps).
  '_vu', '_changes']);

export const POST: APIRoute = async ({ locals, request, cookies }) => {
  const user = locals.user;
  if (!user) return json({ ok: false, erreur: 'connexion' }, 401);
  let f0: FormData;
  try { f0 = await request.formData(); } catch { return json({ ok: false, erreur: 'format' }, 400); }
  // P6-05 (passe 6) : en développement seulement, un test peut ralentir cet enregistrement (en-tête x-test-lenteur, en ms)
  // pour rejouer le serveur chargé de la passe 6 (travail/test_p6_usage.py). Sans effet en production.
  const lenteur = import.meta.env.DEV ? Math.min(10000, Number(request.headers.get('x-test-lenteur')) || 0) : 0;
  if (lenteur) await new Promise(r => setTimeout(r, lenteur));
  const f = new FormData();
  for (const [k, v] of f0.entries()) if (CHAMPS.has(k)) f.append(k, v);
  // Comme sur l'écran du trajet de l'accueil : le temps exceptionnel n'est pas demandé, il suit le temps habituel.
  if (f0.get('suivre_exception') === '1' && f.has('temps_max')) {
    const { exceptionPour } = await import('../../lib/profil');
    f.set('temps_exception', String(exceptionPour(parseInt(String(f.get('temps_max')), 10) || 120)));
    // G2 : le temps exceptionnel qui suit le temps habituel change avec lui.
    if (f.has('_changes') && String(f.get('_changes')).split(',').includes('temps_max')) f.set('_changes', String(f.get('_changes')) + ',temps_exception');
  }
  // Accueil : le jour du mail tient en une liste (un jour, ou pas de mail), comme dans bienvenue.astro.
  if (f0.has('mail_jour')) {
    const j = String(f0.get('mail_jour'));
    if (j === 'non') f.set('recevoir_mail', 'non'); else { f.set('recevoir_mail', 'oui'); f.set('jour_mail', j); }
  }
  // Une commune vide n'efface jamais une commune enregistrée au fil de la saisie (le champ est en cours de frappe).
  if (f.has('depart') && !String(f.get('depart') ?? '').trim()) f.delete('depart');
  const actuel = await profilDe(user.id);
  // L'accueil reste « en cours » ; les réglages d'un accueil fini le restent.
  const r = await enregistrerProfil(user.id, f, { fini: actuel?.onboarding_fini ?? false });
  if (!r.ok) return json({ ok: false, erreur: 'lieu' }, 200);
  // P7-01 : un réglage d'un accueil fini relance le classement par profil, 20 s après (le temps d'une suite de réglages).
  if (actuel?.onboarding_fini) programmerClassement(user, 20_000);
  // P4-23 (passe 4, 02/12/2026) : la langue des réglages s'enregistre seule ; le cookie de langue suit, comme pour l'envoi du
  // formulaire de /reglages, pour que la page rechargée s'affiche dans la langue choisie.
  const langue = String(f.get('langue') ?? '');
  if (['fr', 'en', 'de', 'es', 'it'].includes(langue)) cookies.set('langue', langue, { path: '/', maxAge: 31536000, sameSite: 'lax' });
  return json({ ok: true, lieu: r.lieu ?? null });
};
