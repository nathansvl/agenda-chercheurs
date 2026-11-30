// Connexion par le code à 6 chiffres du mail (025), pour se connecter sur un autre appareil que celui qui lit le mail.
import type { APIRoute } from 'astro';
import crypto from 'node:crypto';
import { pool } from '../lib/db';
import { lienDuCode } from '../lib/code-connexion';

export const POST: APIRoute = async (ctx) => {
  const f = await ctx.request.formData();
  const email = String(f.get('email') ?? '').trim().toLowerCase().slice(0, 200);
  const code = String(f.get('code') ?? '').slice(0, 20);
  const retour = '/?envoye=' + encodeURIComponent(email);
  if (!email) return ctx.redirect('/');
  // 5 essais par adresse en 15 minutes : un code à 6 chiffres ne se devine pas ainsi.
  const cle = 'code:' + crypto.createHash('sha256').update(email).digest('hex');
  const permis = (await pool('role_app').query("select app.autoriser($1, 5, interval '15 minutes') ok", [cle])).rows[0].ok;
  if (!permis) return ctx.redirect('/?trop');
  const lien = await lienDuCode(email, code);
  return ctx.redirect(lien ?? retour + '&code-faux');
};
