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
    /** Espace de la requête, tiré du nom d'hôte (049, src/lib/espace.ts). */
    espace: import('./lib/espace').Espace;
  }
}
