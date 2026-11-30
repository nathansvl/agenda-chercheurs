// Connexion par lien unique envoyé par mail (S1) : aucun mot de passe.
import { betterAuth } from 'better-auth';
import { magicLink } from 'better-auth/plugins';
import { pool } from './db';
import { envoyer } from './mail';
import { NOM } from './marque';
import { creerCode } from './code-connexion';
import { traduire, LANGUES, type Langue } from '../i18n';

const env = (k: string) => (import.meta.env?.[k] ?? process.env[k]) as string | undefined;
// Tests locaux à plusieurs testeurs simultanés : limite élargie, seulement si la variable est posée et le site en http local.
const limiteLarge = env('AUTH_LIMITE_LOCALE') === 'large' && (env('BETTER_AUTH_URL') ?? '').startsWith('http://localhost');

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
      expiresIn: 15 * 60,
      storeToken: 'hashed',
      rateLimit: { window: 60, max: limiteLarge ? 100 : 3 },
      async sendMagicLink({ email, url, metadata }) {
        const l = (LANGUES as readonly string[]).includes(metadata?.langue) ? (metadata!.langue as Langue) : 'fr';
        const t = traduire(l);
        await envoyer({
          a: email,
          objet: t('mail.lien.objet', { nom: NOM }),
          texte: t('mail.lien.texte', { nom: NOM, url, code: await creerCode(email, url) }),
        });
      },
    }),
  ],
});

export type Session = typeof auth.$Infer.Session;
