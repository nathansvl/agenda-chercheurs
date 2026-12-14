// Avant le build sur Vercel : télécharge l'instantané de l'agenda depuis le Blob privé (écrit par collecte/instantane.ts
// après chaque collecte) pour qu'il soit embarqué dans la fonction (astro.config.mjs). Ne fait jamais échouer le build :
// sans instantané, le site relit l'agenda dans Neon. Hors de Vercel, ne fait rien (sauf INSTANTANE_TELECHARGER=1).
// Authentification : OIDC de Vercel et BLOB_STORE_ID (store relié au projet), ou BLOB_READ_WRITE_TOKEN.
// 08/12/2026 (049, espaces) : un instantané par espace de src/data/espaces.json (instantane/agenda.bin.gz pour les
// chercheurs, instantane/agenda-<espace>.bin.gz sinon, même nom dans le Blob) ; un espace sans instantané est relu dans Neon.
import fs from 'node:fs';
import zlib from 'node:zlib';

if (process.env.VERCEL !== '1' && process.env.INSTANTANE_TELECHARGER !== '1') process.exit(0);
const espaces = Object.keys(JSON.parse(fs.readFileSync('src/data/espaces.json', 'utf8'))).filter(k => !k.startsWith('_'));
for (const espace of espaces) {
const SORTIE = espace === 'chercheurs' ? 'instantane/agenda.bin.gz' : `instantane/agenda-${espace}.bin.gz`;
try {
  const { get } = await import('@vercel/blob');
  const t0 = Date.now();
  const r = await get(SORTIE, { access: 'private', useCache: false });
  if (r?.statusCode !== 200) throw new Error(`réponse ${r?.statusCode ?? 'vide'}`);
  let gz = Buffer.from(await new Response(r.stream).arrayBuffer());
  const b = zlib.gunzipSync(gz);   // contrôle minimal ; la lecture complète est faite par le site
  if (b.subarray(0, 4).toString() !== 'AGI1') throw new Error('signature absente');
  const n = b.readUInt32LE(4);
  const entete = JSON.parse(b.subarray(8, 8 + n).toString('utf8'));
  const { genere_le, evenements } = entete;
  // Préparation du tri (08/12/2026) : calculée par le code du tri tel qu'il était à la génération. Si le code construit ici
  // est différent, elle est retirée et le site calcule tout à la volée (src/lib/tri.ts, preDe).
  if (entete.pre) {
    const { empreinteCode } = await import('./empreinte-code.mjs');
    const code = empreinteCode();
    const ancien = entete.pre.code;
    if (ancien !== code) {
      delete entete.pre;
      const json = Buffer.from(JSON.stringify(entete)); const long = Buffer.alloc(4); long.writeUInt32LE(json.length);
      gz = zlib.gzipSync(Buffer.concat([b.subarray(0, 4), long, json, b.subarray(8 + n)]), { level: 6 });
      console.log(`[instantane] préparation du tri retirée : code ${code}, préparation calculée par ${ancien}`);
    } else console.log(`[instantane] préparation du tri gardée (code ${code})`);
  } else console.log('[instantane] sans préparation du tri : calcul à la volée');
  fs.mkdirSync('instantane', { recursive: true });
  fs.writeFileSync(SORTIE, gz);
  console.log(`[instantane] ${espace} : ${evenements.length} événements, généré le ${genere_le}, ${(gz.length / 1e6).toFixed(2)} Mo, ${Date.now() - t0} ms`);
} catch (e) {
  try { fs.rmSync(SORTIE, { force: true }); } catch {}
  console.warn(`[instantane] ${espace} : non téléchargé (${e.message}) : le site relira l'agenda dans Neon`);
}
}
// 14/12/2026 : coûts et dons du mois (collecte/couts-dons.mjs), embarqués par src/lib/couts-dons.ts. Sans eux, la page
// Qui est derrière dit la phrase sans chiffre.
try {
  const { get } = await import('@vercel/blob');
  const r = await get('instantane/couts-dons.json', { access: 'private', useCache: false });
  if (r?.statusCode !== 200) throw new Error(`réponse ${r?.statusCode ?? 'vide'}`);
  const texte = await new Response(r.stream).text();
  const d = JSON.parse(texte);
  if (!d.genere_le || !Array.isArray(d.mois)) throw new Error('format inattendu');
  fs.mkdirSync('instantane', { recursive: true });
  fs.writeFileSync('instantane/couts-dons.json', texte);
  console.log(`[couts-dons] calculés le ${d.genere_le}`);
} catch (e) {
  console.warn(`[couts-dons] non téléchargés (${e.message}) : phrase sans chiffre`);
}
