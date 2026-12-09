// Mail de la semaine du Var retenu (09/12/2026, choix de Nathan) : le coup de cœur en tête (repris de M3), puis le programme
// du week-end (repris de M2), puis une courte rubrique « En semaine ». Retours R2 (09/12/2026) : tout est rangé par
// pertinence pour la personne, puis par proximité (src/lib/var-pertinence.ts) ; le coup de cœur est la sortie la plus
// pertinente du week-end, avec une ligne « Pourquoi pour vous ». Sans aucun centre d'intérêt dit, c'est un programme
// général (le plus proche d'abord) et le coup de cœur est la sortie décrite la plus proche, sans « pourquoi ».
// Envoi le jeudi matin par envoi/var-jeudi.ts (09/12/2026), aux abonnés confirmés (migration 052) ; /var/mail rend le même
// HTML pour relecture, avec le profil du visiteur.
import type { ProfilVar } from './var-profil';
import { interetsDits } from './var-profil';
import { type SortieVue, sortiesVar, duJour, weekEnd, ajouter, nomJour, dateLongue, dateCourte, quandDit, sourceDit, trajetLong, trajetCourt, teinteType, TEINTE_HEX, h, pratique, lienPageDit, resumeSansPhrase } from './var-sorties';
import { classer, aDesInterets, type Score } from './var-pertinence';
import { cadre, C, SITE, POLICE, icoMail } from './var-mail';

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

// Direction V1 « L'affiche du week-end » (09/12/2026) : le mail reprend la page. Titre d'affiche, coup de cœur sur fond
// surligneur (la seule couleur vive), puis chaque jour en affiche (très grand chiffre, nom du jour, mois et nombre de
// sorties, filet de 8 px) et ses sorties en lignes : heure en colonne, titre, ville et temps de route, étiquette du type en
// aplat de teinte DA6, ligne pratique, « Pour vous », source en petit (Licence Ouverte). Rien sous 16 px hors pied.
export function mailSemaine(p: ProfilVar, o: OptionsMail = {}) {
  const { d, sam, dim, samL, dimL, tout, phare, semaineJours, enSemaine, trie } = contenuSemaine(p);
  const nomDepart = d.genre === 'l' ? `${d.nom} (${d.commune})` : d.nom;
  const etiquette = (s: SortieVue) => s.typeNom ? ` <span style="display:inline-block;padding:2px 8px;background:${TEINTE_HEX[teinteType(s.type)]};color:#ffffff;font-size:16px;line-height:22px;font-weight:700;">${h(s.typeNom)}</span>` : '';
  // Picto de la fonction devant chaque information : épingle et ville, voiture (ou maison) et temps de route.
  const picTrajet = (t: string) => icoMail(t.startsWith('à') ? 'voiture' : 'depart');
  const ou = (s: SortieVue) => { const t = trajetCourt(s, d); return `${icoMail('trajet')}${h(s.ville || s.lieu)}${t ? ` <span class="m-gris" style="color:${C.doux};white-space:nowrap;">&nbsp; ${picTrajet(t)}${h(t)}</span>` : ''}${etiquette(s)}`; };
  const jourDe = (s: SortieVue) => s.jours.includes(sam) ? sam : dim;
  const jourSemaineDe = (s: SortieVue) => semaineJours.find(j => s.jours.includes(j)) ?? s.jours[0];
  const MAX = 8;
  // Ligne pratique (09/12/2026) : lieu précis, prix ou « Gratuit », réservation ; l'heure seulement si elle n'est pas déjà
  // affichée à côté. Ce qui manque renvoie à la page de l'événement.
  const prat = (s: SortieVue, heure = false) => {
    const q = pratique(s, { heure });
    const lien = lienPageDit(s);
    const lienDit = lien !== 'Page de l\'événement' ? `${q.length ? ' | ' : ''}<a href="${h(s.lien)}" class="m-ink" style="color:${C.encre};">${h(lien)}</a>` : '';
    return q.length || lienDit ? `<p style="margin:6px 0 0;font-size:16px;line-height:1.5;">${q.map(h).join(' | ')}${lienDit}</p>` : '';
  };
  const pourquoi = (s: Rangee) => s.score.pourquoi.length ? `<p style="margin:6px 0 0;font-size:16px;line-height:1.4;font-weight:700;">Pour vous : ${h(s.score.pourquoi.slice(0, 3).join(', '))}</p>` : '';
  const source = (s: SortieVue) => `<p class="m-gris" style="margin:6px 0 0;font-size:16px;line-height:1.4;color:${C.doux};">${h(sourceDit(s))}</p>`;
  // Phrase de description sous le titre (09/12/2026), seulement quand la sortie en a une.
  const phrase = (s: SortieVue, classe = 'm-gris') => (s.phrase ?? '').trim() ? `<p class="${classe}" style="margin:4px 0 0;font-size:17px;line-height:1.45;color:${C.doux};">${h((s.phrase ?? '').trim())}</p>` : '';
  const titreLien = (s: SortieVue, px = 20) => `<a href="${h(s.lien)}" class="m-ink" style="color:${C.encre};font-size:${px}px;line-height:1.2;font-weight:700;text-decoration:none;">${h(s.titre)}</a>`;
  const ligne = (s: Rangee, gauche: string, heure = false) => `<tr><td class="m-filet" style="padding:16px 0;border-bottom:1px solid ${C.filet};"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td width="64" valign="top" class="m-ink" style="width:64px;padding:2px 12px 0 0;font-size:20px;line-height:1.2;font-weight:700;color:${C.encre};">${gauche}</td>
<td valign="top" class="m-ink" style="font-size:18px;line-height:1.4;color:${C.encre};">${titreLien(s)}${phrase(s)}
<p style="margin:6px 0 0;font-size:18px;line-height:1.5;font-weight:600;">${ou(s)}${s.enfants ? ` &nbsp;<span style="font-weight:700;white-space:nowrap;">Avec les enfants</span>` : ''}</p>${prat(s, heure)}${pourquoi(s)}${source(s)}</td></tr></table></td></tr>`;
  const affiche = (chiffre: string, nom: string, sous: string) => `<tr><td class="m-filet-fort" style="padding:48px 0 12px;border-bottom:8px solid ${C.encre};"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td valign="bottom" class="m-ink m-chiffre" style="padding:0 16px 0 0;font-size:96px;line-height:.8;font-weight:700;letter-spacing:-.05em;color:${C.encre};">${h(chiffre)}</td>
<td valign="bottom" class="m-ink" style="font-size:28px;line-height:1;font-weight:700;letter-spacing:-.02em;color:${C.encre};">${h(nom)}<br><span class="m-gris" style="display:inline-block;margin-top:8px;font-size:16px;line-height:1.3;font-weight:600;letter-spacing:0;color:${C.doux};">${h(sous)}</span></td></tr></table></td></tr>`;
  const jour = (j: string, l: Rangee[]) => {
    // 09/12/2026 : comparaison par identifiant (classer rend des copies : le coup de cœur revenait dans la liste du jour).
    const reste = l.filter(s => s.id !== phare?.id);
    const u = reste.slice(0, MAX);
    if (!u.length) return '';
    const nom = nomJour(j).replace(/^./, x => x.toUpperCase());
    return `${affiche(String(Number(j.slice(8))), nom, `${dateLongue(j).split(' ').pop()}, ${reste.length} ${reste.length > 1 ? 'sorties' : 'sortie'}`)}
${u.map(s => ligne(s, s.heure ? `${icoMail('heure')}<br>${h(s.heure)}` : '')).join('')}
${reste.length > u.length ? `<tr><td style="padding:16px 0 0;font-size:18px;"><a href="${SITE}/" class="m-ink" style="color:${C.encre};font-weight:700;">Voir les ${reste.length - u.length} autres sorties du ${h(nomJour(j))}</a></td></tr>` : ''}`;
  };
  const titre = `Le week-end du ${dateCourte(sam)}`;
  const corps = `${o.enTete ? `
<tr><td style="padding:24px 0 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td class="m-filet-fort" style="padding:12px 16px;border:2px solid ${C.encre};font-size:16px;line-height:1.5;">${h(o.enTete)}</td></tr></table></td></tr>` : ''}
<tr><td class="m-ink m-h1" style="padding:32px 0 12px;font-size:48px;line-height:1;font-weight:700;letter-spacing:-.04em;color:${C.encre};">${h(titre)}</td></tr>
<tr><td class="m-gris" style="padding:0 0 32px;font-size:18px;line-height:1.5;color:${C.doux};">${tout.length} sorties samedi et dimanche autour de ${h(nomDepart)}, ${trie ? `rangées selon ce qui vous plaît (${h(interetsDits(p) || 'avec des enfants')}), puis du plus proche au plus loin` : `du plus proche au plus loin. Pour un programme à votre goût, dites ce qui vous plaît dans <a href="${SITE}/reglages#interets" class="m-ink" style="color:${C.encre};font-weight:700;">vos réglages</a>`}.</td></tr>
${phare ? `<tr><td class="m-surl" style="padding:24px;background:${C.surligneur};color:${C.encre};">
<p style="margin:0;font-size:16px;font-weight:700;">${trie && phare.score.p > 0 ? 'Votre coup de cœur' : 'Notre coup de cœur'}</p>
<p style="margin:8px 0 0;">${titreLien(phare, 28)}</p>${phrase(phare, 'm-gris-surl')}
<p style="margin:8px 0 0;font-size:18px;line-height:1.5;font-weight:600;">${h(quandDit(phare, jourDe(phare)).replace(/^./, x => x.toUpperCase()))}<br>${icoMail('trajet', 16, 'encre', 'clair')}${h(phare.ville || phare.lieu)}${trajetCourt(phare, d) ? ` &nbsp;${icoMail(trajetCourt(phare, d).startsWith('à') ? 'voiture' : 'depart', 16, 'encre', 'clair')}${h(trajetCourt(phare, d))}` : ''}${etiquette(phare)}</p>${prat(phare)}
${phare.score.pourquoi.length ? `<p style="margin:8px 0 0;font-size:18px;line-height:1.5;font-weight:700;">Pourquoi pour vous : ${h(phare.score.pourquoi.slice(0, 3).join(', '))}</p>` : ''}${resumeSansPhrase(phare) ? `<p style="margin:8px 0 0;font-size:18px;line-height:1.5;">${h(resumeSansPhrase(phare))}</p>` : ''}${phare.enfants ? `<p style="margin:8px 0 0;font-size:16px;font-weight:700;">Avec les enfants</p>` : ''}
<p style="margin:8px 0 0;font-size:16px;line-height:1.4;">${h(sourceDit(phare))}</p></td></tr>` : ''}
${jour(sam, samL)}${jour(dim, dimL)}
${enSemaine.length ? `<tr><td class="m-ink m-filet-fort" style="padding:56px 0 12px;font-size:32px;line-height:1;font-weight:700;letter-spacing:-.03em;border-bottom:8px solid ${C.encre};color:${C.encre};">En semaine</td></tr>
${enSemaine.map(s => { const j = jourSemaineDe(s); return ligne(s, `${Number(j.slice(8))}<br><span class="m-gris" style="font-size:16px;font-weight:600;color:${C.doux};">${h(nomJour(j).slice(0, 3))}.</span>`, true); }).join('')}` : ''}
<tr><td style="padding:40px 0;"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td class="m-btn" bgcolor="${C.encre}" style="background:${C.encre};padding:14px 24px;"><a href="${SITE}/" style="display:inline-block;text-decoration:none;color:#ffffff;font-family:${POLICE};font-size:18px;font-weight:700;">Toutes les sorties</a></td></tr></table></td></tr>`;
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
