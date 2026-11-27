// Le nom de l'outil n'est écrit qu'ici. Nom provisoire, en attendant le choix définitif.
export const NOM = 'Agenda des chercheurs';
export const VERSION = '0.0.1';
// Adresse de contact : hors du code (le code sera public), posée dans les variables d'environnement.
export const CONTACT = (import.meta.env?.CONTACT ?? process.env.CONTACT ?? '') as string;
