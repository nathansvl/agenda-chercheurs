// Envoi des mails. Au test : API Gmail (jeton limité à l'envoi). En local : écrit le mail dans un fichier.
import fs from 'node:fs';
import path from 'node:path';
import { NOM } from './marque';
import { espaceCourant } from './espace';

const env = (k: string) => (import.meta.env?.[k] ?? process.env[k]) as string | undefined;
// R38 (30/11/2026) : délai maximal de chaque appel à Google, pour qu'une page de connexion ne tourne pas sans fin.
const DELAI_GOOGLE_MS = Number(env('MAIL_DELAI_MS')) || 8000;  // MAIL_DELAI_MS : réseau lent (essais locaux)

// nom : nom affiché de l'expéditeur (09/12/2026, « Aux aguets Var » pour le mail du jeudi), NOM sans lui.
export type Mail = { a: string; objet: string; texte: string; html?: string; entetes?: Record<string, string>; nom?: string };

function encoder(m: Mail) {
  const frontiere = 'b' + Math.random().toString(36).slice(2);
  const sujet = '=?UTF-8?B?' + Buffer.from(m.objet).toString('base64') + '?=';
  const de = '=?UTF-8?B?' + Buffer.from(m.nom || NOM).toString('base64') + '?=';
  const parties = [
    // 07/12/2026 : « <me> » n'est pas une adresse ; Gmail mettait alors le nom du compte (« Serval Nathan ») à la place
    // d'Aux aguets. Avec MAIL_EXPEDITEUR (l'adresse du compte d'envoi), le nom affiché est bien celui du site.
    `From: ${de} <${env('MAIL_EXPEDITEUR') || 'me'}>`, `To: ${m.a}`, `Subject: ${sujet}`, 'MIME-Version: 1.0',
    ...Object.entries(m.entetes ?? {}).filter(([k, v]) => /^[A-Za-z-]{3,40}$/.test(k) && !/[\r\n]/.test(v)).map(([k, v]) => `${k}: ${v}`),
    `Content-Type: multipart/alternative; boundary="${frontiere}"`, '',
    `--${frontiere}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '',
    Buffer.from(m.texte).toString('base64'),
  ];
  if (m.html) parties.push(`--${frontiere}`, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', Buffer.from(m.html).toString('base64'));
  parties.push(`--${frontiere}--`);
  return Buffer.from(parties.join('\r\n')).toString('base64url');
}

async function jetonGmail() {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    signal: AbortSignal.timeout(DELAI_GOOGLE_MS),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env('GMAIL_CLIENT_ID')!, client_secret: env('GMAIL_CLIENT_SECRET')!,
      refresh_token: env('GMAIL_REFRESH_TOKEN')!, grant_type: 'refresh_token',
    }),
  });
  if (!r.ok) throw new Error('Jeton Gmail refusé');
  return (await r.json()).access_token as string;
}

/** Le message brut tel qu'il part (contrôle des en-têtes dans les tests). */
export const brut = (m: Mail) => Buffer.from(encoder(m), 'base64url').toString('utf8');

export async function envoyer(m: Mail) {
  if (env('MAIL_MODE') === 'fichier') {
    const dossier = path.resolve(env('MAIL_DOSSIER') || '.mails');  // MAIL_DOSSIER : simulation du mail du jeudi (09/12/2026)
    fs.mkdirSync(dossier, { recursive: true });
    const base = path.join(dossier, `${Date.now()}-${m.a.replace(/[^a-z0-9]/gi, '_')}`);
    fs.writeFileSync(base + '.txt', `De : ${m.nom || NOM}\nÀ : ${m.a}\nObjet : ${m.objet}\n${Object.entries(m.entetes ?? {}).map(([k, v]) => `${k} : ${v}\n`).join('')}\n${m.texte}\n`);
    if (m.html) fs.writeFileSync(base + '.html', m.html);
    return;
  }
  // 09/12/2026 (choix de Nathan) : tous les mails partent par Mailjet, depuis une adresse du domaine authentifié (DKIM
  // posé chez Vercel), la même pour le code de connexion et le mail de la semaine : bonjour@ pour les chercheurs, var@ pour
  // le Var. Suivi des ouvertures et des clics coupé à chaque envoi : les liens partent tels quels. Brevo, essayé d'abord,
  // réécrivait tous les liens sans réglage pour l'éviter. Sans les clés Mailjet, l'envoi par l'API Gmail reste en secours.
  if (env('MJ_APIKEY_PUBLIC') && env('MJ_APIKEY_PRIVATE')) return envoyerMailjet(m);
  const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    signal: AbortSignal.timeout(DELAI_GOOGLE_MS),
    headers: { Authorization: `Bearer ${await jetonGmail()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: encoder(m) }),
  });
  if (!r.ok) throw new Error('Envoi refusé : ' + r.status);
}

export function expediteur() {
  return espaceCourant() === 'var'
    ? { name: 'Aux aguets Var', email: env('MAIL_EXPEDITEUR_VAR') || 'var@auxaguets.org' }
    : { name: NOM, email: env('MAIL_EXPEDITEUR_BREVO') || 'bonjour@auxaguets.org' };
}

async function envoyerMailjet(m: Mail) {
  const entetes = Object.fromEntries(Object.entries(m.entetes ?? {}).filter(([k, v]) => /^[A-Za-z-]{3,40}$/.test(k) && !/[\r\n]/.test(v)));
  // Mailjet remplace un List-Unsubscribe qui n'a qu'une adresse https par le sien (mjt.lu, qui désinscrirait chez Mailjet et
  // non sur le site) ; il garde le nôtre s'il porte aussi une adresse mail (mesuré le 09/12/2026). Elle arrive dans la boîte
  // du robot (ImprovMX), le lien en un clic reste celui que Gmail emploie.
  if (entetes['List-Unsubscribe'] && !/mailto:/i.test(entetes['List-Unsubscribe']))
    entetes['List-Unsubscribe'] = '<mailto:desabonnement@auxaguets.org?subject=desabonnement>, ' + entetes['List-Unsubscribe'];
  const de = expediteur();
  const r = await fetch('https://api.mailjet.com/v3.1/send', {
    method: 'POST',
    signal: AbortSignal.timeout(DELAI_GOOGLE_MS),
    headers: { Authorization: 'Basic ' + Buffer.from(env('MJ_APIKEY_PUBLIC') + ':' + env('MJ_APIKEY_PRIVATE')).toString('base64'), 'Content-Type': 'application/json' },
    body: JSON.stringify({ Messages: [{
      From: { Email: de.email, Name: m.nom || de.name }, To: [{ Email: m.a }], Subject: m.objet, TextPart: m.texte,
      ...(m.html ? { HTMLPart: m.html } : {}), ...(Object.keys(entetes).length ? { Headers: entetes } : {}),
      TrackOpens: 'disabled', TrackClicks: 'disabled',
    }] }),
  });
  if (!r.ok) throw new Error('Envoi refusé : ' + r.status);
}
