// Mail de la semaine du Var retenu (09/12/2026, choix de Nathan) : le coup de cœur en tête (repris de M3), puis le programme
// du week-end (repris de M2), puis une courte rubrique « En semaine ». Retours R2 (09/12/2026) : tout est rangé par
// pertinence pour la personne, puis par proximité (src/lib/var-pertinence.ts) ; le coup de cœur est la sortie la plus
// pertinente du week-end, avec une ligne « Pourquoi pour vous ». Sans aucun centre d'intérêt dit, c'est un programme
// général (le plus proche d'abord) et le coup de cœur est la sortie décrite la plus proche, sans « pourquoi ».
// Envoi le jeudi matin par envoi/var-jeudi.ts (09/12/2026), aux abonnés confirmés (migration 052) ; /var/mail rend le même
// HTML pour relecture, avec le profil du visiteur.
import type { ProfilVar } from './var-profil';
import { interetsAvecEmojis } from './var-emojis';
import { type SortieVue, ajouter, nomJour, dateLongue, dateCourte, h, faitsDit, insecables } from './var-sorties';
import { classer, aDesInterets } from './var-pertinence';
import { autresFilmsDit } from './var-regles-fiches';
import { selectionVar, passeProfil, unique, type Rangee } from './var-selection';
import { cadre, C, SITE, POLICE } from './var-mail';

// 10/12/2026 (tests W1 à W7, P4) : le mail compte et range exactement comme la page. Les deux passent par selectionVar
// (src/lib/var-selection.ts), qui appelle la seule fonction de tri ; le mail applique ensuite les filtres d'un toucher du
// profil, comme le fait la page dans le navigateur. Le coup de cœur est choisi parmi les sorties « pour vous » (celles dont
// la fiche dit « Pour vous : … »), la mieux rangée du week-end ; sans aucune, une sortie décrite proche, présentée comme
// « Notre coup de cœur ».
export { passeProfil };

export function contenuSemaine(p: ProfilVar) {
  const sel = selectionVar(p);
  const { we } = sel;
  const { sam, dim } = we;
  const passe = passeProfil(p);
  const trie = aDesInterets(p);
  const samL = we.samL.filter(passe);
  const dimL = we.dimL.filter(passe);
  const tout = [...samL, ...dimL];
  const decrite = (s: Rangee) => !!(s.resume || (s.phrase ?? '').trim());
  // Jamais une sortie pour les enfants à qui a dit ne pas en avoir (rapport V1, 09/12/2026).
  const candidats = p.enfants === false ? tout.filter(s => !s.enfants) : tout;
  // Les « pour vous » du week-end, rangés ensemble par la fonction de tri (samedi et dimanche mêlés).
  // C2 : seulement la classe « pour » (un intérêt touché), jamais un voisin ni le rang du bas : un bingo « voisin » d'un
  // intérêt passait avant comme coup de cœur, parce qu'il suffisait d'une raison quelconque.
  const pourVous = trie ? (classer(candidats.filter(s => s.score.classe === 'pour' && !s.score.bas), p) as Rangee[]) : [];
  // C2 (passe 3, 14/12/2026) : à qui a dit ses goûts, le coup de cœur n'est qu'une sortie qui les touche vraiment (un bingo
  // était « Notre coup de cœur » de Lucas). Sans aucune, pas de coup de cœur : le mail le dit franchement (peuPourVous).
  // Sans goûts dits, programme général : la sortie décrite la plus proche, hors rang du bas.
  const ouvertes = candidats.filter(s => !s.score.bas);
  const phare = pourVous.find(decrite) ?? pourVous[0]
    ?? (trie ? null : ouvertes.find(s => decrite(s) && s.trajet != null && s.trajet <= 30) ?? ouvertes.find(decrite) ?? ouvertes[0] ?? null);
  const peuPourVous = trie && !pourVous.length;
  // En semaine : du lundi au vendredi qui suivent le week-end (les jours du profil s'il en a), deux sorties par jour au plus,
  // prises dans les listes des jours de la page, dans leur ordre.
  const semaineJours = [1, 2, 3, 4, 5].map(k => ajouter(dim, k)).filter(j => !p.jours.length || p.jours.includes(new Date(j + 'T12:00:00Z').getUTCDay()));
  // 09/12/2026 : une sortie déjà proposée pour le week-end ne revient pas « en semaine ».
  const dejaWe = new Set(tout.map(s => s.titre.toLowerCase()));
  const listeDu = (j: string) => sel.parJour.find(x => x.j === j)?.l ?? [];
  // C6 (passe 3) : « En semaine » ne propose rien du rang du bas (un marché du lundi à 8 h à qui ne sort que le soir).
  const enSemaine = unique(semaineJours.flatMap(j => listeDu(j).filter(passe).filter(s => !s.score.bas && !dejaWe.has(s.titre.toLowerCase())).slice(0, 2))).slice(0, 5);
  return { d: p.depart, sam, dim, samL, dimL, tout, phare, pourVous: !!phare && pourVous.includes(phare), peuPourVous, semaineJours, enSemaine, trie };
}

/** Options d'envoi : lien de gestion de l'abonné (pied et « Ne plus recevoir »), ligne en tête (mail de test). */
export type OptionsMail = { gerer?: string; enTete?: string };

// Direction V1 « L'affiche du week-end » (09/12/2026) : le mail reprend la page. Titre d'affiche, coup de cœur sur fond
// surligneur (la seule couleur vive), puis chaque jour en affiche (très grand chiffre, nom du jour, mois et nombre de
// sorties, filet de 8 px). Épure du 09/12/2026 (GOUT-NATHAN H17) : chaque sortie tient en trois lignes, comme sur la page :
// le titre (lien vers la page de l'événement), la phrase quand elle existe, une ligne de faits en gris (« 20 h 30, Toulon,
// à 20 min, gratuit »). Plus d'étiquette de couleur, de picto, de « Pour vous » ni de ligne pratique dans la liste ; la
// Licence Ouverte est servie par une ligne « Sources » qui nomme chaque producteur cité, avant le pied.
export function mailSemaine(p: ProfilVar, o: OptionsMail = {}) {
  const { d, sam, dim, samL, dimL, tout, phare, pourVous, peuPourVous, semaineJours, enSemaine, trie } = contenuSemaine(p);
  const nomDepart = d.genre === 'l' ? `${d.nom} (${d.commune})` : d.nom;
  const jourDe = (s: SortieVue) => s.jours.includes(sam) ? sam : dim;
  const jourSemaineDe = (s: SortieVue) => semaineJours.find(j => s.jours.includes(j)) ?? s.jours[0];
  const MAX = 8;
  const montres: SortieVue[] = [];
  const phrase = (s: SortieVue, classe = 'm-ink', px = 17) => (s.phrase ?? '').trim() ? `<p class="${classe}" style="margin:4px 0 0;font-size:${px}px;line-height:1.45;color:${C.encre};">${h(insecables((s.phrase ?? '').trim()))}</p>` : '';
  const faits = (s: SortieVue, quand = '', classe = 'm-gris') => `<p class="${classe}" style="margin:4px 0 0;font-size:16px;line-height:1.45;color:${C.doux};">${h(faitsDit(s, { quand, commune: d }))}${autresFilmsDit(s as Rangee) ? `<br>${h(autresFilmsDit(s as Rangee))}` : ''}</p>`;
  const titreLien = (s: SortieVue, px = 20) => `<a href="${h(s.lien)}" class="m-ink" style="color:${C.encre};font-size:${px}px;line-height:1.25;font-weight:700;text-decoration:none;">${h(insecables(s.titre))}</a>`;
  const ligne = (s: Rangee, quand = '') => { montres.push(s); return `<tr><td class="m-filet m-ink" style="padding:16px 0;border-bottom:1px solid ${C.filet};color:${C.encre};">${titreLien(s)}${phrase(s)}${faits(s, quand)}</td></tr>`; };
  const affiche = (chiffre: string, nom: string, sous: string) => `<tr><td class="m-filet-fort" style="padding:48px 0 12px;border-bottom:8px solid ${C.encre};"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td valign="bottom" class="m-ink m-chiffre" style="padding:0 16px 0 0;font-size:96px;line-height:.8;font-weight:700;letter-spacing:-.05em;color:${C.encre};">${h(chiffre)}</td>
<td valign="bottom" class="m-ink" style="font-size:28px;line-height:1;font-weight:700;letter-spacing:-.02em;color:${C.encre};">${h(nom)}<br><span class="m-gris" style="display:inline-block;margin-top:8px;font-size:16px;line-height:1.3;font-weight:600;letter-spacing:0;color:${C.doux};">${h(sous)}</span></td></tr></table></td></tr>`;
  const jour = (j: string, l: Rangee[]) => {
    // 09/12/2026 : comparaison par identifiant (classer rend des copies : le coup de cœur revenait dans la liste du jour).
    const reste = l.filter(s => s.id !== phare?.id);
    // C3 et C6 (passe 3) : le mail montre huit sorties par jour au plus, jamais prises dans le rang du bas (le Pitchouns
    // « dès 6 ans » revenait pour un parent d'une enfant de 3 ans, au 7e rang que la page ne montrait pas d'emblée).
    const u = reste.filter(s => !s.score.bas).slice(0, MAX);
    if (!u.length) return '';
    const nom = nomJour(j).replace(/^./, x => x.toUpperCase());
    return `${affiche(String(Number(j.slice(8))), nom, `${dateLongue(j).split(' ').pop()}, ${reste.length} ${reste.length > 1 ? 'sorties' : 'sortie'}`)}
${u.map(s => ligne(s)).join('')}
${reste.length > u.length ? `<tr><td style="padding:16px 0 0;font-size:18px;"><a href="${SITE}/" class="m-ink" style="color:${C.encre};font-weight:700;">Voir les ${reste.length - u.length} autres sorties du ${h(nomJour(j))}</a></td></tr>` : ''}`;
  };
  const titre = `Le week-end du ${dateCourte(sam)}`;
  const sources = () => { const prod = [...new Set([...(phare ? [phare] : []), ...montres].map(s => s.producteur).filter(Boolean))];
    return prod.length ? `<tr><td class="m-gris" style="padding:24px 0 0;font-size:16px;line-height:1.5;color:${C.doux};">Sources : ${h(prod.join(', '))}, sous Licence Ouverte Etalab 2.0.</td></tr>` : ''; };
  const corps = `${o.enTete ? `
<tr><td style="padding:24px 0 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td class="m-filet-fort" style="padding:12px 16px;border:2px solid ${C.encre};font-size:16px;line-height:1.5;">${h(o.enTete)}</td></tr></table></td></tr>` : ''}
<tr><td class="m-ink m-h1" style="padding:32px 0 12px;font-size:48px;line-height:1;font-weight:700;letter-spacing:-.04em;color:${C.encre};">${h(titre)}</td></tr>
<tr><td class="m-gris" style="padding:0 0 32px;font-size:18px;line-height:1.5;color:${C.doux};">${tout.length} sorties samedi et dimanche autour de ${h(nomDepart)}, ${peuPourVous ? `mais peu de choses pour vos goûts (${h(interetsAvecEmojis(p) || 'avec des enfants')}) ce week-end. Voici le reste du programme` : trie ? `rangées selon ce qui vous plaît (${h(interetsAvecEmojis(p) || 'avec des enfants')}), puis du plus proche au plus loin` : `du plus proche au plus loin. Pour un programme à votre goût, dites ce qui vous plaît dans <a href="${SITE}/reglages#interets" class="m-ink" style="color:${C.encre};font-weight:700;">vos réglages</a>`}.</td></tr>
${phare ? `<tr><td class="m-surl" style="padding:24px;background:${C.surligneur};color:${C.encre};">
<p style="margin:0 0 8px;font-size:16px;font-weight:700;">${pourVous ? 'Votre coup de cœur' : 'Notre coup de cœur'}</p>
${titreLien(phare, 28)}${phrase(phare, 'm-ink', 18)}${faits(phare, nomJour(jourDe(phare)), 'm-gris-surl')}</td></tr>` : ''}
${jour(sam, samL)}${jour(dim, dimL)}
${enSemaine.length ? `<tr><td class="m-ink m-filet-fort" style="padding:56px 0 12px;font-size:32px;line-height:1;font-weight:700;letter-spacing:-.03em;border-bottom:8px solid ${C.encre};color:${C.encre};">En semaine</td></tr>
${enSemaine.map(s => { const j = jourSemaineDe(s); return ligne(s, `${nomJour(j)} ${Number(j.slice(8))}`); }).join('')}` : ''}
${sources()}
<tr><td style="padding:40px 0;"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td class="m-btn" bgcolor="${C.encre}" style="background:${C.encre};padding:14px 24px;"><a href="${SITE}/" style="display:inline-block;text-decoration:none;color:#ffffff;font-family:${POLICE};font-size:18px;font-weight:700;">Toutes les sorties</a></td></tr></table></td></tr>`;
  return cadre(titre, phare ? `Notre coup de cœur : ${phare.titre}` : `${tout.length} sorties ce week-end`, corps)
    .replace("Aux aguets Var, les sorties à moins d'une heure d'Hyères, chaque jeudi.", `Aux aguets Var, les sorties autour de ${h(nomDepart)}, chaque jeudi.`)
    .replace('font-size:14px;line-height:1.5', 'font-size:16px;line-height:1.5')
    .replace(' ; chaque sortie cite sa source.', '.')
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
  // Épure du 09/12/2026 (H17) : comme le HTML, trois lignes par sortie (titre, phrase, faits) et le lien.
  const vus: SortieVue[] = [];
  const ligne = (s: SortieVue, quand: string) => { vus.push(s); return `- ${s.titre}${(s.phrase ?? '').trim() ? `\n  ${(s.phrase ?? '').trim()}` : ''}\n  ${faitsDit(s, { quand, commune: d })}${autresFilmsDit(s as Rangee) ? `\n  ${autresFilmsDit(s as Rangee)}` : ''}\n  ${s.lien}`; };
  const jourDe = (s: SortieVue) => s.jours.includes(sam) ? sam : dim;
  const bloc = (j: string, l: Rangee[]) => { const u = l.filter(s => s.id !== phare?.id && !s.score.bas).slice(0, 8); return u.length ? `\n${dateLongue(j).replace(/^./, x => x.toUpperCase())}\n${u.map(s => ligne(s, '')).join('\n')}\n` : ''; };
  const texte = [
    o.enTete ?? '',
    `Aux aguets Var : le week-end du ${dateCourte(sam)} autour de ${nomDepart}`,
    phare ? `\nCoup de cœur\n${ligne(phare, nomJour(jourDe(phare)))}\n` : '',
    bloc(sam, samL), bloc(dim, dimL),
    enSemaine.length ? `\nEn semaine\n${enSemaine.map(s => { const j = semaineJours.find(x => s.jours.includes(x)) ?? s.jours[0]; return ligne(s, `${nomJour(j)} ${Number(j.slice(8))}`); }).join('\n')}\n` : '',
    `\nToutes les sorties : ${SITE}/`,
    `Mon abonnement (changer, arrêter) : ${o.gerer ?? `${SITE}/reglages#mail`}`,
    `Sources : ${[...new Set(vus.map(s => s.producteur).filter(Boolean))].join(', ') || 'offices de tourisme, villes et DATAtourisme'}, sous Licence Ouverte Etalab 2.0.`,
  ].filter(Boolean).join('\n');
  return { objet, html, texte };
}
