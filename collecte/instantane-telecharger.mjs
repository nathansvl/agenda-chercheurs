// Avant le build sur Vercel : télécharge l'instantané de l'agenda depuis le Blob privé (écrit par collecte/instantane.ts
// après chaque collecte) pour qu'il soit embarqué dans la fonction (astro.config.mjs). Ne fait jamais échouer le build :
// sans instantané, le site relit l'agenda dans Neon. Hors de Vercel, ne fait rien (sauf INSTANTANE_TELECHARGER=1).
// Authentification : OIDC de Vercel et BLOB_STORE_ID (store relié au projet), ou BLOB_READ_WRITE_TOKEN.
import fs from 'node:fs';
import zlib from 'node:zlib';

const SORTIE = 'instantane/agenda.bin.gz';
if (process.env.VERCEL !== '1' && process.env.INSTANTANE_TELECHARGER !== '1') process.exit(0);
try {
  const { get } = await import('@vercel/blob');
  const t0 = Date.now();
  const r = await get('instantane/agenda.bin.gz', { access: 'private', useCache: false });
  if (r?.statusCode !== 200) throw new Error(`réponse ${r?.statusCode ?? 'vide'}`);
  const gz = Buffer.from(await new Response(r.stream).arrayBuffer());
  const b = zlib.gunzipSync(gz);   // contrôle minimal ; la lecture complète est faite par le site
  if (b.subarray(0, 4).toString() !== 'AGI1') throw new Error('signature absente');
  const n = b.readUInt32LE(4);
  const { genere_le, evenements } = JSON.parse(b.subarray(8, 8 + n).toString('utf8'));
  fs.mkdirSync('instantane', { recursive: true });
  fs.writeFileSync(SORTIE, gz);
  console.log(`[instantane] ${evenements.length} événements, généré le ${genere_le}, ${(gz.length / 1e6).toFixed(2)} Mo, ${Date.now() - t0} ms`);
} catch (e) {
  try { fs.rmSync(SORTIE, { force: true }); } catch {}
  console.warn(`[instantane] non téléchargé (${e.message}) : le site relira l'agenda dans Neon`);
}
