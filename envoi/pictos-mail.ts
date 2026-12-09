// Pictos J1 du mail de la semaine (02/12/2026) : Gmail n'affiche pas le SVG, le mail reçoit donc des PNG à 2x tirés des
// mêmes dessins que le site (src/lib/pictos.ts), une couleur par thème. À relancer après tout changement d'un picto :
//   node node_modules/tsx/dist/cli.mjs envoi/pictos-mail.ts          (mail des chercheurs)
//   node node_modules/tsx/dist/cli.mjs envoi/pictos-mail.ts --var    (mail du jeudi du Var)
// Les adresses portent l'empreinte du dessin (?v=…, voir urlPictoMail), donc un picto modifié n'est jamais servi depuis
// un ancien cache.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { PICTOS } from '../src/lib/pictos';
import { PICTOS_MAIL, PICTOS_MAIL_VAR, COULEURS_MAIL } from './pictos-mail-liste';

const dossier = path.join(process.cwd(), 'public', 'mail', 'pictos');
fs.mkdirSync(dossier, { recursive: true });
const liste: readonly (keyof typeof PICTOS)[] = process.argv.includes('--var') ? PICTOS_MAIL_VAR : PICTOS_MAIL;
for (const nom of liste) for (const [teinte, couleur] of Object.entries(COULEURS_MAIL)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="32" height="32" fill="none" stroke="${couleur}" stroke-width="1.5" stroke-linecap="square" stroke-linejoin="miter"><style>.p{fill:${couleur};stroke:none}.ps{fill:${couleur}}</style>${PICTOS[nom]}</svg>`;
  const sortie = path.join(dossier, `${nom}-${teinte}.png`);
  await sharp(Buffer.from(svg), { density: 144 }).resize(32, 32).png({ compressionLevel: 9 }).toFile(sortie);
  console.log(path.relative(process.cwd(), sortie));
}
