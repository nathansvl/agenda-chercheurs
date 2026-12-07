// Le nom de l'outil n'est écrit qu'ici (choisi le 27/11/2026).
export const NOM = 'Aux aguets';
export const VERSION = '0.2.0';
// Adresse de contact : hors du code (le code sera public), posée dans les variables d'environnement.
export const CONTACT = (import.meta.env?.CONTACT ?? process.env.CONTACT ?? '') as string;
