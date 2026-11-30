// Connexion sans mot de passe (S1). Depuis le 30/11/2026 (demande de Nathan), le mail ne contient qu'un code à 6 chiffres :
// le lien magique de Better Auth reste le mécanisme interne qui ouvre la session, mais il n'est jamais envoyé (code-connexion.ts).
import { betterAuth } from 'better-auth';
import { magicLink } from 'better-auth/plugins';
import { pool } from './db';
import { envoyer } from './mail';
import { NOM } from './marque';
import { creerCode, limiteLarge, CODE_MINUTES } from './code-connexion';
import { traduire, LANGUES, type Langue } from '../i18n';

const env = (k: string) => (import.meta.env?.[k] ?? process.env[k]) as string | undefined;

export const auth = betterAuth({
  appName: NOM,
  baseURL: env('BETTER_AUTH_URL'),
  secret: env('BETTER_AUTH_SECRET'),
  database: pool('role_auth'),
  session: {
    expiresIn: 60 * 60 * 24 * 60,      // 60 jours : on ne redemande pas un lien à chaque visite
    updateAge: 60 * 60 * 24,
  },
  rateLimit: { enabled: true, window: 60, max: limiteLarge ? 1000 : 30 },
  // La limite par adresse IP reste active (sécurité), mais la session n'enregistre ni l'IP ni le navigateur.
  databaseHooks: {
    session: { create: { before: async (session: any) => ({ data: { ...session, ipAddress: null, userAgent: null } }) } },
  },
  advanced: {
    useSecureCookies: (env('BETTER_AUTH_URL') ?? '').startsWith('https'),
  },
  plugins: [
    magicLink({
      expiresIn: CODE_MINUTES * 60,
      storeToken: 'hashed',
      rateLimit: { window: 60, max: limiteLarge ? 100 : 30 },  // 30/11/2026 : le lien interne ouvert par le code passe par ici, un campus partage souvent une IP ; les vraies limites sont dans code-connexion.ts
      async sendMagicLink({ email, url, metadata }) {
        const l = (LANGUES as readonly string[]).includes(metadata?.langue) ? (metadata!.langue as Langue) : 'fr';
        const t = traduire(l);
        // Le code dans l'objet : il se lit dans la notification du téléphone et les claviers le proposent (one-time-code).
        const code = await creerCode(email, url, typeof metadata?.appareil === 'string' ? metadata.appareil : undefined);
        await envoyer({
          a: email,
          objet: t('mail.code.objet', { nom: NOM, code }),
          texte: t('mail.code.texte', { nom: NOM, code, minutes: CODE_MINUTES }),
        });
      },
    }),
  ],
});

export type Session = typeof auth.$Infer.Session;
