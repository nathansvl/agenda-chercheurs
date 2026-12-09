// Mail de la semaine du Var retenu (09/12/2026, choix de Nathan) : le coup de cœur en tête (repris de M3), puis le programme
// du week-end (repris de M2), puis une courte rubrique « En semaine ». Retours R2 (09/12/2026) : tout est rangé par
// pertinence pour la personne, puis par proximité (src/lib/var-pertinence.ts) ; le coup de cœur est la sortie la plus
// pertinente du week-end, avec une ligne « Pourquoi pour vous ». Sans aucun centre d'intérêt dit, c'est un programme
// général (le plus proche d'abord) et le coup de cœur est la sortie décrite la plus proche, sans « pourquoi ».
// Envoi le jeudi matin par envoi/var-jeudi.ts (09/12/2026), aux abonnés confirmés (migration 052) ; /var/mail rend le même
// HTML pour relecture, avec le profil du visiteur.
import type { ProfilVar } from './var-profil';
import { interetsDits } from './var-profil';
import { type SortieVue, sortiesVar, duJour, weekEnd, ajouter, nomJour, dateLongue, dateCourte, quandDit, sourceDit, trajetLong, h, pratique, lienPageDit } from './var-sorties';
import { classer, aDesInterets, type Score } from './var-pertinence';
import { cadre, marques, C, SITE } from './var-mail';

type Rangee = SortieVue & { score: Score };
/** Les sorties qui passent les filtres d'un toucher du profil (le jour se règle à part). Aucun filtre de trajet. */
export const passeProfil = (p: Pick<ProfilVar, 'seulEnfants' | 'gratuit'>) => (s: SortieVue) =>
  (!p.seulEnfants || s.enfants) && (!p.gratuit || s.gratuit === true);

export function contenuSemaine(p: ProfilVar) {
  const r = sortiesVar(14, p.depart);
  const [sam, dim] = weekEnd(r.jour);
  const passe = passeProfil(p);
  const trie = aDesInterets(p);
  const unique = (l: Rangee[]) => { const v = new Set<string>(); return l.filter(s => !v.has(s.titre) && !!v.add(s.titre)); };
  const range = (l: SortieVue[]) => classer(l.filter(passe), p);
  const samL = unique(range(duJour(r.liste, sam)));
  const dimL = unique(range(duJour(r.liste, dim)));
  const tout = unique(classer([...samL, ...dimL], p));
  // Coup de cœur : la plus pertinente du week-end (décrite de préférence) ; sans intérêt dit, la décrite la plus proche.
  // Jamais une sortie pour les enfants à qui a dit ne pas en avoir (rapport V1, 09/12/2026).
  const decrite = (s: Rangee) => !!s.resume;
  const candidats = p.enfants === false ? tout.filter(s => !s.enfants) : tout;
  const phare = (trie ? (candidats.find(s => s.score.p > 0 && decrite(s)) ?? candidats.find(s => s.score.p > 0)) : undefined)
    ?? candidats.find(s => decrite(s) && s.trajet != null && s.trajet <= 30) ?? candidats.find(decrite) ?? candidats[0] ?? null;
  // En semaine : du lundi au vendredi qui suivent le week-end (les jours du profil s'il en a), deux sorties par jour au plus.
  const semaineJours = [1, 2, 3, 4, 5].map(k => ajouter(dim, k)).filter(j => !p.jours.length || p.jours.includes(new Date(j + 'T12:00:00Z').getUTCDay()));
  // 09/12/2026 : une sortie déjà proposée pour le week-end (fête sur plusieurs jours) ne revient pas « en semaine ».
  const dejaWe = new Set(tout.map(s => s.titre));
  const enSemaine = unique(classer(semaineJours.flatMap(j => range(duJour(r.liste, j)).filter(s => !dejaWe.has(s.titre)).slice(0, 2)), p)).slice(0, 5);
  return { d: p.depart, sam, dim, samL, dimL, tout, phare, semaineJours, enSemaine, trie };
}

/** Options d'envoi : lien de gestion de l'abonné (pied et « Ne plus recevoir »), ligne en tête (mail de test). */
export type OptionsMail = { gerer?: string; enTete?: string };

export function mailSemaine(p: ProfilVar, o: OptionsMail = {}) {
  const { d, sam, dim, samL, dimL, tout, phare, semaineJours, enSemaine, trie } = contenuSemaine(p);
  const nomDepart = d.genre === 'l' ? `${d.nom} (${d.commune})` : d.nom;
  const ou = (s: SortieVue) => { const t = trajetLong(s, d); return `${h(s.ville || s.lieu)}${t ? ` <span style="color:${C.mer};">${h(t)}</span>` : ''}`; };
  const jourDe = (s: SortieVue) => s.jours.includes(sam) ? sam : dim;
  const jourSemaineDe = (s: SortieVue) => semaineJours.find(j => s.jours.includes(j)) ?? s.jours[0];
  const MAX = 8;
  // Ligne pratique (09/12/2026) : lieu précis, prix ou « Gratuit », réservation ; l'heure seulement si elle n'est pas déjà
  // affichée à côté. Ce qui manque renvoie à la page de l'événement.
  const prat = (s: SortieVue, heure = false) => {
    const p = pratique(s, { heure });
    const lien = lienPageDit(s);
    return `<br><span style="font-size:16px;line-height:1.5;">${p.map(h).join(' | ')}${lien !== 'Page de l\'événement' ? `${p.length ? ' | ' : ''}<a href="${h(s.lien)}" style="color:${C.mer};">${h(lien)}</a>` : ''}</span>`;
  };
  const pourquoi = (s: Rangee) => s.score.pourquoi.length ? `<br><span style="color:${C.pin};font-weight:700;">Pour vous : ${h(s.score.pourquoi.slice(0, 3).join(', '))}</span>` : '';
  const jour = (j: string, l: Rangee[]) => {
    // 09/12/2026 : comparaison par identifiant (classer rend des copies : le coup de cœur revenait dans la liste du jour).
    const reste = l.filter(s => s.id !== phare?.id);
    const u = reste.slice(0, MAX);
    if (!u.length) return '';
    return `<tr><td style="padding:40px 0 6px;font-size:24px;font-weight:700;border-bottom:4px solid ${C.soleil};">${h(dateLongue(j).replace(/^./, x => x.toUpperCase()))}</td></tr>
${u.map(s => `<tr><td style="padding:12px 0;border-bottom:1px solid ${C.filet};"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td width="72" valign="top" style="font-size:18px;font-weight:700;color:${C.corail};">${h(s.heure || '')}</td>
<td valign="top" style="font-size:18px;line-height:1.4;"><a href="${h(s.lien)}" style="color:${C.encre};font-weight:700;text-decoration:none;">${h(s.titre)}</a><br>
<span style="font-weight:600;">${ou(s)}</span>${prat(s)}${pourquoi(s)}${s.enfants ? ` <span style="background:${C.soleilClair};padding:0 6px;font-size:16px;">avec les enfants</span>` : ''}<br>
<span style="font-size:16px;color:${C.doux};">${h(sourceDit(s))}</span></td></tr></table></td></tr>`).join('')}
${reste.length > u.length ? `<tr><td style="padding:12px 0 0;font-size:18px;"><a href="${SITE}/" style="color:${C.mer};font-weight:700;">Les ${reste.length - u.length} autres sorties de ${h(nomJour(j))}</a></td></tr>` : ''}`;
  };
  const titre = `Le week-end du ${dateCourte(sam)}`;
  const corps = `${o.enTete ? `
<tr><td style="padding:12px 16px;margin:0 0 24px;background:${C.soleilClair};border-left:4px solid ${C.soleil};font-size:16px;line-height:1.5;">${h(o.enTete)}</td></tr>
<tr><td style="height:24px;line-height:24px;font-size:0;">&nbsp;</td></tr>` : ''}
<tr><td style="padding:0 0 8px;font-size:16px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${C.mer};">Aux aguets Var</td></tr>
<tr><td style="padding:0 0 8px;font-size:32px;line-height:1.15;font-weight:700;">${h(titre)}</td></tr>
<tr><td style="padding:0 0 20px;font-size:18px;line-height:1.5;color:${C.doux};">${tout.length} sorties samedi et dimanche autour de ${h(nomDepart)}, ${trie ? `rangées selon ce qui vous plaît (${h(interetsDits(p) || 'avec des enfants')}), puis du plus proche au plus loin` : `du plus proche au plus loin. Pour un programme à votre goût, dites ce qui vous plaît dans <a href="${SITE}/reglages#interets" style="color:${C.mer};font-weight:700;">vos réglages</a>`}.</td></tr>
${phare ? `<tr><td style="padding:24px;background:${C.merClair};">
<p style="margin:0;font-size:16px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:${C.mer};">${trie && phare.score.p > 0 ? 'Votre coup de cœur' : 'Notre coup de cœur'}</p>
<p style="margin:8px 0 0;font-size:24px;line-height:1.2;font-weight:700;"><a href="${h(phare.lien)}" style="color:${C.encre};text-decoration:none;">${h(phare.titre)}</a></p>
<p style="margin:8px 0 0;font-size:18px;font-weight:600;">${h(quandDit(phare, jourDe(phare)).replace(/^./, x => x.toUpperCase()))}, ${ou(phare)}${prat(phare)}</p>
${phare.score.pourquoi.length ? `<p style="margin:8px 0 0;font-size:18px;line-height:1.5;color:${C.pin};font-weight:700;">Pourquoi pour vous : ${h(phare.score.pourquoi.slice(0, 3).join(', '))}</p>` : ''}${phare.resume ? `<p style="margin:8px 0 0;font-size:18px;line-height:1.5;">${h(phare.resume)}</p>` : ''}${marques({ ...phare, prix: "", gratuit: null }).replace('font-size:15px', 'font-size:16px')}
<p style="margin:6px 0 0;font-size:16px;color:${C.doux};">${h(sourceDit(phare))}</p></td></tr>` : ''}
${jour(sam, samL)}${jour(dim, dimL)}
${enSemaine.length ? `<tr><td style="padding:40px 0 6px;font-size:24px;font-weight:700;border-bottom:2px solid ${C.encre};">En semaine</td></tr>
${enSemaine.map(s => `<tr><td style="padding:10px 0;border-bottom:1px solid ${C.filet};font-size:18px;line-height:1.4;">
<span style="color:${C.corail};font-weight:700;">${h(quandDit(s, jourSemaineDe(s)).replace(/^./, x => x.toUpperCase()))}</span><br>
<a href="${h(s.lien)}" style="color:${C.encre};font-weight:700;text-decoration:none;">${h(s.titre)}</a>, ${ou(s)}${prat(s)}${pourquoi(s)}<br>
<span style="font-size:16px;color:${C.doux};">${h(sourceDit(s))}</span></td></tr>`).join('')}` : ''}
<tr><td style="padding:40px 0;"><a href="${SITE}/" style="display:inline-block;background:${C.corail};color:#ffffff;font-size:18px;font-weight:700;text-decoration:none;padding:14px 24px;">Toutes les sorties</a></td></tr>`;
  return cadre(titre, phare ? `Notre coup de cœur : ${phare.titre}` : `${tout.length} sorties ce week-end`, corps)
    .replace("Aux aguets Var, les sorties à moins d'une heure d'Hyères, chaque jeudi.", `Aux aguets Var, les sorties autour de ${h(nomDepart)}, chaque jeudi.`)
    .replace('font-size:14px;line-height:1.5', 'font-size:16px;line-height:1.5')
    .replace(`${SITE}/desinscription`, h(o.gerer ?? `${SITE}/reglages#mail`))
    .replace('>Changer mes réglages</a>', o.gerer ? '>Mon abonnement</a>' : '>Changer mes réglages</a>');
}

/** Le mail du jeudi complet pour un abonné : objet, HTML, texte brut. null s'il n'y a aucune sortie ce week-end. */
export function mailJeudi(p: ProfilVar, o: OptionsMail = {}) {
  const c = contenuSemaine(p);
  if (!c.tout.length) return null;
  const { d, sam, dim, samL, dimL, phare, enSemaine, semaineJours } = c;
  const nomDepart = d.genre === 'l' ? `${d.nom} (${d.commune})` : d.nom;
  const html = mailSemaine(p, o);
  const objet = `${o.enTete ? '[Test] ' : ''}Le week-end du ${dateCourte(sam)} autour de ${nomDepart}${phare ? ` : ${phare.titre}` : ''}`.slice(0, 140);
  const ligne = (s: SortieVue, j: string) => {
    const t = trajetLong(s, d);
    // Ligne pratique des fiches (lieu précis, prix, réservation), comme dans le HTML ; l'heure est déjà dans « quand ».
    const pr = pratique(s, { heure: false });
    return `- ${quandDit(s, j).replace(/^./, x => x.toUpperCase())} : ${s.titre}, ${s.ville || s.lieu}${t ? ` ${t}` : ''}${pr.length ? `\n  ${pr.join(' | ')}` : ''}\n  ${s.lien}`;
  };
  const jourDe = (s: SortieVue) => s.jours.includes(sam) ? sam : dim;
  const bloc = (j: string, l: Rangee[]) => { const u = l.filter(s => s.id !== phare?.id).slice(0, 8); return u.length ? `\n${dateLongue(j).replace(/^./, x => x.toUpperCase())}\n${u.map(s => ligne(s, j)).join('\n')}\n` : ''; };
  const texte = [
    o.enTete ?? '',
    `Aux aguets Var : le week-end du ${dateCourte(sam)} autour de ${nomDepart}`,
    phare ? `\nCoup de cœur\n${ligne(phare, jourDe(phare))}${phare.score.pourquoi.length ? `\n  Pourquoi pour vous : ${phare.score.pourquoi.slice(0, 3).join(', ')}` : ''}\n` : '',
    bloc(sam, samL), bloc(dim, dimL),
    enSemaine.length ? `\nEn semaine\n${enSemaine.map(s => ligne(s, semaineJours.find(j => s.jours.includes(j)) ?? s.jours[0])).join('\n')}\n` : '',
    `\nToutes les sorties : ${SITE}/`,
    `Mon abonnement (changer, arrêter) : ${o.gerer ?? `${SITE}/reglages#mail`}`,
    "Données des offices de tourisme, des villes et de DATAtourisme, sous Licence Ouverte Etalab 2.0.",
  ].filter(Boolean).join('\n');
  return { objet, html, texte };
}
