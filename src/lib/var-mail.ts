// Gabarits du mail hebdomadaire « Aux aguets Var » (V4, 09/12/2026, variantes M1 à M3). Rendu LOCAL seulement :
// /essais/var-m1 à m3 renvoient le HTML du mail ; aucun envoi n'est branché. HTML de mail : tableaux, styles en ligne,
// 600 px, police de secours, texte de 16 px au moins, couleurs lisibles images coupées. Chaque sortie cite sa source et la
// date de sa fiche (Licence Ouverte), le pied rappelle la licence.
// Direction V1 « L'affiche du week-end » (09/12/2026) : palette des chercheurs (DA6 : papier blanc, encre, gris, filet,
// surligneur), logo visage calme en cellules de tableau (envoi/gabarit-semaine.ts, aucune image), Instrument Sans puis les
// polices système ; mode sombre pour Apple Mail et Outlook (classes m-* du mail des chercheurs, plus m-surl).
import { type SortieVue, sortiesVar, duJour, weekEnd, dateLongue, dateCourte, quandDit, prixDit, sourceDit, trajetDit, trajetLong, h, familles, insecables } from './var-sorties';
import { logo, CSS_SOMBRE } from '../../envoi/gabarit-semaine';
import { urlPictoMail, type TeinteMail, type PictoMail } from '../../envoi/pictos-mail-liste';

const C = { papier: '#ffffff', encre: '#151515', doux: '#5f5f5c', filet: '#e2e2df', surligneur: '#f3e7a4',
  // Noms des premières variantes, ramenés à la palette DA6 (une seule couleur vive : le surligneur)
  mer: '#151515', merClair: '#f3e7a4', soleil: '#151515', soleilClair: '#f3e7a4', pin: '#151515', pinClair: '#f3e7a4', corail: '#151515' };
const POLICE = "'Instrument Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const SITE = 'https://var.auxaguets.org';
/** Picto J1 en PNG 2x (ceux du mail des chercheurs, envoi/pictos-mail.ts) : une image pour le clair, une pour le sombre
 *  d'Apple Mail et d'Outlook (classes m-ico-j et m-ico-n). Décoratif : alt vide, le texte voisin dit la fonction. Épure du
 *  09/12/2026 : plus aucun picto dans la liste des sorties, seul le lien des réglages du pied en garde un. */
const icoMail = (nom: PictoMail, px = 16, jour: TeinteMail = 'gris', nuit: TeinteMail = 'gris-clair') => {
  const st = `width:${px}px;height:${px}px;border:0;vertical-align:-2px;margin-right:6px;`;
  return `<img src="${urlPictoMail(SITE, nom, jour)}" width="${px}" height="${px}" alt="" class="m-ico-j" style="display:inline-block;${st}">`
    + `<!--[if !mso]><!--><img src="${urlPictoMail(SITE, nom, nuit)}" width="${px}" height="${px}" alt="" class="m-ico-n" style="display:none;${st}"><!--<![endif]-->`;
};
const SOMBRE = CSS_SOMBRE.replace(/}}$/, '}.m-surl{background:#4a4218!important}.m-surl,.m-surl a{color:#ffffff!important}.m-btn{background:#f0f0ec!important}.m-gris-surl{color:#c8c8c2!important}}');

function cadre(titre: string, preheader: string, corps: string) {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${h(titre)}</title>
<style>:root{color-scheme:light dark;supported-color-schemes:light dark}body{margin:0;padding:0}@media (max-width:480px){.m-pad{padding-left:16px!important;padding-right:16px!important}.m-h1{font-size:36px!important}.m-chiffre{font-size:72px!important}}${SOMBRE}</style></head>
<body class="m-bg" style="margin:0;padding:0;background:${C.papier};">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${h(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="m-bg" style="background:${C.papier};"><tr><td align="center" class="m-pad" style="padding:32px 24px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" class="m-ink" style="width:100%;max-width:600px;font-family:${POLICE};color:${C.encre};">
<tr><td class="m-filet-fort" style="padding:0 0 16px;border-bottom:2px solid ${C.encre};"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td valign="middle" style="padding:0 12px 0 0;">${logo(3)}</td><td valign="middle" class="m-ink" style="font-family:${POLICE};font-size:24px;line-height:24px;font-weight:700;letter-spacing:-.02em;color:${C.encre};">Aux aguets<br><span class="m-gris" style="font-size:16px;line-height:20px;font-weight:600;letter-spacing:0;color:${C.doux};">Var</span></td></tr></table></td></tr>
${corps}
<tr><td class="m-gris m-filet-fort" style="padding:24px 0 8px;border-top:2px solid ${C.encre};font-size:14px;line-height:1.5;color:${C.doux};">
Aux aguets Var, les sorties à moins d'une heure d'Hyères, chaque jeudi.<br>
Données des offices de tourisme, des villes et de DATAtourisme, sous Licence Ouverte Etalab 2.0 ; chaque sortie cite sa source.<br>
<a href="${SITE}/reglages" class="m-ink" style="color:${C.encre};display:inline-block;padding:10px 0;">${icoMail('reglages')}Changer mes réglages</a> &nbsp; <a href="${SITE}/desinscription" class="m-ink" style="color:${C.encre};display:inline-block;padding:10px 0;">Ne plus recevoir ce mail</a>
</td></tr>
</table></td></tr></table></body></html>`;
}
const marques = (s: SortieVue) => {
  const m: string[] = [];
  if (s.enfants) m.push(`<span style="font-weight:700;">Avec les enfants</span>`);
  const p = prixDit(s);
  if (p) m.push(s.gratuit ? `<span style="font-weight:700;text-decoration:underline;text-decoration-thickness:3px;text-decoration-color:#527556;">${h(p)}</span>` : `<span>${h(p)}</span>`);
  return m.length ? `<p style="margin:8px 0 0;font-size:15px;font-weight:600;">${m.join(' &nbsp; ')}</p>` : '';
};
const ou = (s: SortieVue) => { const t = trajetLong(s); return `${h(s.ville || s.lieu)}${t && t !== 'à Hyères' ? ` <span style="color:${C.doux};">${t}</span>` : ''}`; };
const source = (s: SortieVue) => `<p style="margin:6px 0 0;font-size:14px;color:${C.doux};">${h(sourceDit(s))}</p>`;

/** Sorties du week-end qui suit, et le samedi. */
function semaine() {
  const r = sortiesVar(14);
  const [sam, dim] = weekEnd(r.jour);
  const parTrajet = (l: SortieVue[]) => [...l].sort((a, b) => (a.trajet ?? 99) - (b.trajet ?? 99));
  return { ...r, sam, dim, samL: parTrajet(duJour(r.liste, sam)), dimL: parTrajet(duJour(r.liste, dim)) };
}
/** Des idées variées : une par famille d'abord, les plus proches, puis on complète. */
function choisir(l: SortieVue[], n: number) {
  const pris: SortieVue[] = []; const vus = new Set<string>(); const titres = new Set<string>();
  for (const s of l) if (!vus.has(s.famille) && !titres.has(s.titre) && s.trajet != null && s.trajet <= 35) { pris.push(s); vus.add(s.famille); titres.add(s.titre); if (pris.length >= n) return pris; }
  for (const s of l) if (!titres.has(s.titre)) { pris.push(s); titres.add(s.titre); if (pris.length >= n) break; }
  return pris;
}

/** M1 « La lettre » : un mot d'ouverture, cinq idées racontées, puis « et aussi » en titres seuls. */
export function mailM1() {
  const w = semaine();
  const tout = [...w.samL, ...w.dimL];
  const idees = choisir([...w.samL.map(s => ({ s, j: w.sam })), ...w.dimL.map(s => ({ s, j: w.dim }))].map(x => x.s), 5);
  const jourDe = (s: SortieVue) => s.jours.includes(w.sam) ? w.sam : w.dim;
  const aussi = tout.filter(s => !idees.includes(s)).filter((s, i, a) => a.findIndex(x => x.titre === s.titre) === i).slice(0, 10);
  const corps = `
<tr><td style="padding:0 0 8px;font-size:15px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${C.mer};">Aux aguets Var</td></tr>
<tr><td style="padding:0 0 16px;font-size:32px;line-height:1.15;font-weight:700;">Cinq idées pour ce week-end</td></tr>
<tr><td style="padding:0 0 24px;font-size:18px;line-height:1.5;color:${C.doux};">${h(dateLongue(w.sam))} et ${h(dateLongue(w.dim))}. ${tout.length} sorties à moins d'une heure d'Hyères ; en voici cinq, variées et proches.</td></tr>
${idees.map((s, i) => `<tr><td style="padding:20px 0;border-top:1px solid ${C.filet};">
<p style="margin:0;font-size:15px;font-weight:700;color:${C.corail};">${i + 1}. ${h(quandDit(s, jourDe(s)))}</p>
<p style="margin:4px 0 0;font-size:22px;line-height:1.25;font-weight:700;"><a href="${h(s.lien)}" style="color:${C.encre};text-decoration:none;">${h(insecables(s.titre))}</a></p>
<p style="margin:4px 0 0;font-size:17px;font-weight:600;">${ou(s)}</p>
${s.resume ? `<p style="margin:8px 0 0;font-size:17px;line-height:1.5;">${h(s.resume)}</p>` : ''}
${marques(s)}${source(s)}</td></tr>`).join('')}
<tr><td style="padding:24px 0 8px;border-top:2px solid ${C.encre};font-size:20px;font-weight:700;">Et aussi</td></tr>
${aussi.map(s => `<tr><td style="padding:8px 0;font-size:16px;line-height:1.4;border-bottom:1px solid ${C.filet};"><a href="${h(s.lien)}" style="color:${C.encre};font-weight:600;">${h(insecables(s.titre))}</a>, ${h(s.ville)}${s.trajet != null ? ` (${trajetDit(s.trajet)})` : ''}<br><span style="font-size:14px;color:${C.doux};">${h(sourceDit(s))}</span></td></tr>`).join('')}
<tr><td style="padding:24px 0;"><a href="${SITE}" style="display:inline-block;background:${C.corail};color:#ffffff;font-size:18px;font-weight:700;text-decoration:none;padding:14px 24px;">Voir les ${tout.length} sorties du week-end</a></td></tr>`;
  return cadre('Cinq idées pour ce week-end', `${idees.map(s => s.titre).slice(0, 3).join(', ')}…`, corps);
}

/** M2 « L'agenda » : samedi puis dimanche, une ligne par sortie (heure, titre, ville et trajet), du plus proche au plus loin. */
export function mailM2() {
  const w = semaine();
  const jour = (j: string, l: SortieVue[]) => {
    const vus = new Set<string>();
    const u = l.filter(s => !vus.has(s.titre) && vus.add(s.titre)).slice(0, 12);
    return `<tr><td style="padding:24px 0 8px;font-size:26px;font-weight:700;border-bottom:4px solid ${C.soleil};">${h(dateLongue(j).replace(/^./, c => c.toUpperCase()))}</td></tr>
${u.map(s => `<tr><td style="padding:12px 0;border-bottom:1px solid ${C.filet};"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td width="72" valign="top" style="font-size:17px;font-weight:700;color:${C.corail};">${h(s.heure || '')}</td>
<td valign="top" style="font-size:17px;line-height:1.35;"><a href="${h(s.lien)}" style="color:${C.encre};font-weight:700;text-decoration:none;">${h(insecables(s.titre))}</a><br>
<span style="font-weight:600;">${ou(s)}</span>${s.enfants ? ` <span style="background:${C.soleilClair};padding:0 6px;font-size:15px;">enfants</span>` : ''}${s.gratuit ? ` <span style="background:${C.pinClair};padding:0 6px;font-size:15px;">gratuit</span>` : ''}<br>
<span style="font-size:14px;color:${C.doux};">${h(sourceDit(s))}</span></td></tr></table></td></tr>`).join('')}
${l.length > u.length ? `<tr><td style="padding:12px 0;font-size:16px;"><a href="${SITE}" style="color:${C.mer};font-weight:700;">Les ${l.length - u.length} autres sorties de ce jour</a></td></tr>` : ''}`;
  };
  const corps = `
<tr><td style="padding:0 0 8px;font-size:15px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${C.mer};">Aux aguets Var</td></tr>
<tr><td style="padding:0 0 8px;font-size:30px;line-height:1.15;font-weight:700;">Le week-end du ${h(dateCourte(w.sam))}</td></tr>
<tr><td style="padding:0 0 8px;font-size:17px;color:${C.doux};">Du plus proche au plus loin d'Hyères.</td></tr>
${jour(w.sam, w.samL)}${jour(w.dim, w.dimL)}`;
  return cadre(`Le week-end du ${dateCourte(w.sam)}`, `${w.samL.length} sorties samedi, ${w.dimL.length} dimanche, autour d'Hyères`, corps);
}

/** M3 « Par envies » : une sortie phare en tête, puis trois sorties par famille (concerts, nature, enfants...). */
export function mailM3() {
  const w = semaine();
  const tout = [...w.samL, ...w.dimL].filter((s, i, a) => a.findIndex(x => x.titre === s.titre) === i);
  const jourDe = (s: SortieVue) => s.jours.includes(w.sam) ? w.sam : w.dim;
  const phare = tout.find(s => s.enfants && s.trajet != null && s.trajet <= 25 && s.resume) ?? tout[0];
  const blocs = familles().map(f => ({ f, l: tout.filter(s => s !== phare && (f.code === 'enfants' ? s.enfants : s.famille === f.code)).slice(0, 3) })).filter(b => b.l.length);
  const corps = `
<tr><td style="padding:0 0 16px;font-size:15px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${C.mer};">Aux aguets Var, week-end du ${h(dateCourte(w.sam))}</td></tr>
${phare ? `<tr><td style="padding:24px;background:${C.merClair};">
<p style="margin:0;font-size:15px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:${C.mer};">Notre coup de cœur</p>
<p style="margin:8px 0 0;font-size:28px;line-height:1.2;font-weight:700;"><a href="${h(phare.lien)}" style="color:${C.encre};text-decoration:none;">${h(insecables(phare.titre))}</a></p>
<p style="margin:8px 0 0;font-size:18px;font-weight:600;">${h(quandDit(phare, jourDe(phare)))}, ${ou(phare)}</p>
${phare.resume ? `<p style="margin:8px 0 0;font-size:17px;line-height:1.5;">${h(phare.resume)}</p>` : ''}${marques(phare)}${source(phare)}</td></tr>` : ''}
${blocs.map(b => `<tr><td style="padding:32px 0 4px;font-size:22px;font-weight:700;border-bottom:2px solid ${C.encre};">${h(b.f.nom)}</td></tr>
${b.l.map(s => `<tr><td style="padding:12px 0;border-bottom:1px solid ${C.filet};font-size:17px;line-height:1.4;">
<a href="${h(s.lien)}" style="color:${C.encre};font-weight:700;text-decoration:none;">${h(insecables(s.titre))}</a><br>
<span style="color:${C.corail};font-weight:700;">${h(quandDit(s, jourDe(s)))}</span>, ${ou(s)}<br>
<span style="font-size:14px;color:${C.doux};">${h(sourceDit(s))}</span></td></tr>`).join('')}`).join('')}
<tr><td style="padding:24px 0;"><a href="${SITE}" style="display:inline-block;background:${C.corail};color:#ffffff;font-size:18px;font-weight:700;text-decoration:none;padding:14px 24px;">Tout le week-end</a></td></tr>`;
  return cadre('Ce week-end autour d’Hyères', phare ? phare.titre : '', corps);
}
// Repris par le mail retenu (src/lib/var-mail-semaine.ts, 09/12/2026).
export { cadre, marques, C, SITE, POLICE, icoMail };
