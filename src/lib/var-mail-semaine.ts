// Mail de la semaine du Var retenu (09/12/2026, choix de Nathan) : le coup de cœur en tête (repris de M3), puis le programme
// du week-end (repris de M2), puis une courte rubrique « En semaine ». Trié avec le profil de la personne : commune de
// départ, temps de route, avec des enfants, gratuit, envies.
// Envoi prévu le jeudi matin. AUCUN envoi n'est branché : /var/mail rend seulement le HTML pour relecture.
// Le coup de cœur ne suppose rien. Il suit les filtres choisis ; sans filtre, c'est la sortie décrite la plus proche du
// week-end, pour des enfants ou non.
import type { ProfilVar } from './var-profil';
import { communeDe } from './var-trajets';
import { type SortieVue, sortiesVar, duJour, weekEnd, ajouter, nomJour, dateLongue, dateCourte, quandDit, sourceDit, trajetLong, h } from './var-sorties';
import { cadre, marques, C, SITE } from './var-mail';

/** Les sorties qui passent les filtres du profil (le jour se règle à part). */
export const passeProfil = (p: Pick<ProfilVar, 'enfants' | 'gratuit' | 'trajet' | 'familles'>) => (s: SortieVue) =>
  (!p.enfants || s.enfants) && (!p.gratuit || s.gratuit === true)
  && (s.trajet == null || s.trajet <= p.trajet) && (!p.familles.length || s.familles.some(f => p.familles.includes(f)));

export function contenuSemaine(p: ProfilVar) {
  const c = communeDe(p.commune);
  const r = sortiesVar(14, c.code);
  const [sam, dim] = weekEnd(r.jour);
  const passe = passeProfil(p);
  const unique = (l: SortieVue[]) => { const v = new Set<string>(); return l.filter(s => !v.has(s.titre) && !!v.add(s.titre)); };
  const parTrajet = (l: SortieVue[]) => [...l].sort((a, b) => (a.trajet ?? 99) - (b.trajet ?? 99) || (a.heure || '99').localeCompare(b.heure || '99'));
  const samL = unique(parTrajet(duJour(r.liste, sam).filter(passe)));
  const dimL = unique(parTrajet(duJour(r.liste, dim).filter(passe)));
  const tout = unique([...samL, ...dimL]);
  const phare = parTrajet(tout.filter(s => s.resume && s.trajet != null && s.trajet <= 30))[0] ?? tout.find(s => s.resume) ?? tout[0] ?? null;
  // En semaine : du lundi au vendredi qui suivent le week-end (les jours du profil s'il en a), deux sorties par jour au plus.
  const semaineJours = [1, 2, 3, 4, 5].map(k => ajouter(dim, k)).filter(j => !p.jours.length || p.jours.includes(new Date(j + 'T12:00:00Z').getUTCDay()));
  const enSemaine = unique(semaineJours.flatMap(j => parTrajet(duJour(r.liste, j).filter(passe)).slice(0, 2))).slice(0, 5);
  return { c, sam, dim, samL, dimL, tout, phare, semaineJours, enSemaine };
}

export function mailSemaine(p: ProfilVar) {
  const { c, sam, dim, samL, dimL, tout, phare, semaineJours, enSemaine } = contenuSemaine(p);
  const ou = (s: SortieVue) => { const t = trajetLong(s, c.code); return `${h(s.ville || s.lieu)}${t ? ` <span style="color:${C.mer};">${h(t)}</span>` : ''}`; };
  const jourDe = (s: SortieVue) => s.jours.includes(sam) ? sam : dim;
  const jourSemaineDe = (s: SortieVue) => semaineJours.find(j => s.jours.includes(j)) ?? s.jours[0];
  const MAX = 8;
  const jour = (j: string, l: SortieVue[]) => {
    const reste = l.filter(s => s !== phare);
    const u = reste.slice(0, MAX);
    if (!u.length) return '';
    return `<tr><td style="padding:40px 0 6px;font-size:24px;font-weight:700;border-bottom:4px solid ${C.soleil};">${h(dateLongue(j).replace(/^./, x => x.toUpperCase()))}</td></tr>
${u.map(s => `<tr><td style="padding:12px 0;border-bottom:1px solid ${C.filet};"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td width="72" valign="top" style="font-size:18px;font-weight:700;color:${C.corail};">${h(s.heure || '')}</td>
<td valign="top" style="font-size:18px;line-height:1.4;"><a href="${h(s.lien)}" style="color:${C.encre};font-weight:700;text-decoration:none;">${h(s.titre)}</a><br>
<span style="font-weight:600;">${ou(s)}</span>${s.enfants ? ` <span style="background:${C.soleilClair};padding:0 6px;font-size:16px;">avec les enfants</span>` : ''}${s.gratuit ? ` <span style="background:${C.pinClair};padding:0 6px;font-size:16px;">gratuit</span>` : ''}<br>
<span style="font-size:16px;color:${C.doux};">${h(sourceDit(s))}</span></td></tr></table></td></tr>`).join('')}
${reste.length > u.length ? `<tr><td style="padding:12px 0 0;font-size:18px;"><a href="${SITE}/" style="color:${C.mer};font-weight:700;">Les ${reste.length - u.length} autres sorties de ${h(nomJour(j))}</a></td></tr>` : ''}`;
  };
  const titre = `Le week-end du ${dateCourte(sam)}`;
  const route = p.trajet === 60 ? 'une heure' : `${p.trajet} min`;
  const corps = `
<tr><td style="padding:0 0 8px;font-size:16px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${C.mer};">Aux aguets Var</td></tr>
<tr><td style="padding:0 0 8px;font-size:32px;line-height:1.15;font-weight:700;">${h(titre)}</td></tr>
<tr><td style="padding:0 0 20px;font-size:18px;line-height:1.5;color:${C.doux};">${tout.length} sorties samedi et dimanche, à ${route} de route au plus de ${h(c.nom)}.</td></tr>
${phare ? `<tr><td style="padding:24px;background:${C.merClair};">
<p style="margin:0;font-size:16px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:${C.mer};">Notre coup de cœur</p>
<p style="margin:8px 0 0;font-size:24px;line-height:1.2;font-weight:700;"><a href="${h(phare.lien)}" style="color:${C.encre};text-decoration:none;">${h(phare.titre)}</a></p>
<p style="margin:8px 0 0;font-size:18px;font-weight:600;">${h(quandDit(phare, jourDe(phare)).replace(/^./, x => x.toUpperCase()))}, ${ou(phare)}</p>
${phare.resume ? `<p style="margin:8px 0 0;font-size:18px;line-height:1.5;">${h(phare.resume)}</p>` : ''}${marques(phare).replace('font-size:15px', 'font-size:16px')}
<p style="margin:6px 0 0;font-size:16px;color:${C.doux};">${h(sourceDit(phare))}</p></td></tr>` : ''}
${jour(sam, samL)}${jour(dim, dimL)}
${enSemaine.length ? `<tr><td style="padding:40px 0 6px;font-size:24px;font-weight:700;border-bottom:2px solid ${C.encre};">En semaine</td></tr>
${enSemaine.map(s => `<tr><td style="padding:10px 0;border-bottom:1px solid ${C.filet};font-size:18px;line-height:1.4;">
<span style="color:${C.corail};font-weight:700;">${h(quandDit(s, jourSemaineDe(s)).replace(/^./, x => x.toUpperCase()))}</span><br>
<a href="${h(s.lien)}" style="color:${C.encre};font-weight:700;text-decoration:none;">${h(s.titre)}</a>, ${ou(s)}<br>
<span style="font-size:16px;color:${C.doux};">${h(sourceDit(s))}</span></td></tr>`).join('')}` : ''}
<tr><td style="padding:40px 0;"><a href="${SITE}/" style="display:inline-block;background:${C.corail};color:#ffffff;font-size:18px;font-weight:700;text-decoration:none;padding:14px 24px;">Toutes les sorties</a></td></tr>`;
  return cadre(titre, phare ? `Notre coup de cœur : ${phare.titre}` : `${tout.length} sorties ce week-end`, corps)
    .replace("Aux aguets Var, les sorties à moins d'une heure d'Hyères, chaque jeudi.", `Aux aguets Var, les sorties autour de ${h(c.nom)}, chaque jeudi.`)
    .replace('font-size:14px;line-height:1.5', 'font-size:16px;line-height:1.5');
}
