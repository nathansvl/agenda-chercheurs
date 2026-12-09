// Pictos J1 employés dans le mail de la semaine, et leurs adresses (fichiers tirés par envoi/pictos-mail.ts).
import { createHash } from 'node:crypto';
import { PICTOS, type NomPicto } from '../src/lib/pictos';

export const PICTOS_MAIL = ['enregistrer', 'sujet', 'date_limite', 'reglages'] as const satisfies readonly NomPicto[];
export type PictoMail = typeof PICTOS_MAIL[number];
/** Pictos du mail du jeudi du Var (09/12/2026), mêmes dessins : lieu, temps de route, départ, heure, réglages, mail. */
export const PICTOS_MAIL_VAR = ['trajet', 'voiture', 'depart', 'heure', 'reglages', 'mail'] as const satisfies readonly NomPicto[];
/** encre et gris pour le clair (Gmail compris), clair et gris-clair pour le mode sombre d'Apple Mail et d'Outlook pour Mac. */
export const COULEURS_MAIL = { encre: '#151515', gris: '#5f5f5c', clair: '#f0f0ec', 'gris-clair': '#a9a9a4' } as const;
export type TeinteMail = keyof typeof COULEURS_MAIL;

/** Adresse publique d'un picto du mail ; l'empreinte du dessin change l'adresse dès que le picto change. */
export function urlPictoMail(site: string, nom: NomPicto, teinte: TeinteMail) {
  const v = createHash('sha1').update(PICTOS[nom] + COULEURS_MAIL[teinte]).digest('hex').slice(0, 8);
  return `${site}/mail/pictos/${nom}-${teinte}.png?v=${v}`;
}
