// Mail « on a répondu à ta question » (passe 3, P3-21), fonction pure : utilisée par envoi/reponses.ts et ses tests.
import { traduire, dateLongue, type Langue } from '../src/i18n';

/** Mail court, en texte et en HTML simple, lien brut (jamais de lien réécrit). */
export function rendreMailReponse(langue: Langue, dates: string[], site: string) {
  const t = traduire(langue);
  const lien = `${site}/retours`;
  const intro = dates.length > 1 ? t('mail.reponse.plusieurs', { n: dates.length }) : t('mail.reponse.intro', { date: dateLongue(langue, dates[0]) });
  const objet = t('mail.reponse.objet');
  const texte = `${intro}\n\n${t('mail.reponse.lien')}\n${lien}\n\n${t('mail.reponse.pied')}\n`;
  const ech = (s: string) => s.replace(/[&<>"]/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[x]!));
  const html = `<!doctype html><html lang="${langue}"><body style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#111;max-width:560px">`
    + `<p>${ech(intro)}</p><p><a href="${lien}" style="color:#111;font-weight:bold">${ech(t('mail.reponse.lien'))}</a><br><span style="color:#555">${ech(lien)}</span></p>`
    + `<p style="color:#555;font-size:13px">${ech(t('mail.reponse.pied'))}</p></body></html>`;
  return { objet, texte, html };
}

