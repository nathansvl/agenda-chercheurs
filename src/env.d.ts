/// <reference types="astro/client" />
declare namespace App {
  interface Locals {
    user: import('better-auth').User | null;
    session: import('better-auth').Session | null;
    langue: import('./i18n').Langue;
    t: (cle: string, vars?: Record<string, string | number>) => string;
  }
}
