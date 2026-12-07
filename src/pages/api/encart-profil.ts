// Encart « complète ton profil » (07/12/2026) : fermer (plus jamais affiché, sur aucun appareil) ou enregistrer le
// laboratoire, le poste et le point de départ saisis dans l'encart. Seuls ces champs passent ; une case vide n'efface rien.
// L'enregistrement relance le classement par profil, comme un changement de réglages.
import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';
import { enregistrerProfil } from '../../lib/profil';
import { programmerClassement } from '../../lib/classer-direct';
import { noter } from '../../lib/usage';

export const prerender = false;

export const POST: APIRoute = async ({ locals, request, redirect }) => {
  const user = locals.user;
  const json = (request.headers.get('accept') ?? '').includes('application/json');
  if (!user) return json ? new Response(null, { status: 401 }) : redirect('/');
  let f0: FormData;
  try { f0 = await request.formData(); } catch { return new Response(null, { status: 400 }); }
  const action = String(f0.get('action') ?? '');

  if (action === 'fermer') {
    await commeUtilisateur(user.id, c => c.query(`update profils set encart_profil = 'ferme', encart_profil_le = now() where user_id = $1 and encart_profil is null`, [user.id]));
    noter(user.id, { type: 'encart_profil', cible: 'ferme', page: '/agenda' });
    return json ? new Response(null, { status: 204 }) : redirect('/agenda', 303);
  }

  const f = new FormData();
  const labos = f0.getAll('labos_json').map(String).filter(x => x.trim());
  const postes = f0.getAll('postes').map(String).filter(x => x.trim());
  const depart = String(f0.get('depart') ?? '').trim();
  if (labos.length) { f.set('labos_presents', '1'); labos.forEach(x => f.append('labos_json', x)); }
  if (postes.length) { f.set('postes_presents', '1'); postes.forEach(x => f.append('postes', x)); }
  if (depart) f.set('depart', depart);
  const champs = [labos.length && 'labo', postes.length && 'poste', depart && 'depart'].filter(Boolean) as string[];
  if (!champs.length) return redirect('/agenda?complet=vide#encart-profil', 303);
  f.set('_seq', String(Date.now()));
  const r = await enregistrerProfil(user.id, f, { fini: true });
  if (!r.ok) return redirect('/agenda?complet=lieu#encart-profil', 303);
  await commeUtilisateur(user.id, c => c.query(`update profils set encart_profil = 'rempli', encart_profil_le = now() where user_id = $1`, [user.id]));
  noter(user.id, { type: 'encart_profil', cible: 'rempli', page: '/agenda', valeur: { champs } });
  programmerClassement(user, 0);
  return redirect('/agenda?complet=ok#encart-profil', 303);
};
