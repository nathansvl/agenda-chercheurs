// Donne au compte d'essai un profil fini et une demande de classement « en cours » (aucun appel au modèle).
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(process.cwd() + '/package.json');
const pg = require('pg');
const s = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const url = r => `postgresql://${r}:${encodeURIComponent(process.env[r.toUpperCase() + '_MDP'])}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full`;
const p = new pg.Client({ connectionString: url('role_app') }); await p.connect();
await p.query('begin'); await p.query("select set_config('app.user_id',$1,true), set_config('app.espace','chercheurs',true)", [s.id]);
await p.query(`insert into profils (user_id, discipline, depart_libelle, depart_lat, depart_lon, transport, temps_max_min, temps_exception_min, curiosite, onboarding_fini)
  values ($1, 'Biologie cellulaire', 'Grenoble', 45.19, 5.72, 'train', 120, 240, 1, true)`, [s.id]);
for (const m of ['autophagie', 'mitophagie']) await p.query(`insert into mots_cles (user_id, mot, liste) values ($1,$2,'privilegier')`, [s.id, m]);
console.log('réservation :', (await p.query("select app.classement_reserver('essai', false) r")).rows[0].r);
await p.query('commit'); await p.end();
