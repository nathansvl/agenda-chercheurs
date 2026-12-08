/// <reference types="astro/client" />
declare namespace App {
  interface Locals {
    user: import('better-auth').User | null;
    session: import('better-auth').Session | null;
    langue: import('./i18n').Langue;
    t: (cle: string, vars?: Record<string, string | number>) => string;
    /** Coque de l'agenda sur une instance neuve : l'agenda attend qu'elle soit partie avant son calcul (middleware). */
    avantCalcul?: () => Promise<void>;
    /** Travaux lancés une fois la page entièrement envoyée (middleware, apresEnvoi). */
    apresEnvoi?: (() => unknown)[];
  }
}
