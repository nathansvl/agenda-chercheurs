import pg from 'pg';
import { etiqueterNouveauxSujets } from '../src/lib/profil';
const id = 'essai-' + Buffer.from(process.argv[2]).toString('hex').slice(0, 16);
await etiqueterNouveauxSujets(id);
console.log('sujets du compte d\'essai traduits');
process.exit(0);
