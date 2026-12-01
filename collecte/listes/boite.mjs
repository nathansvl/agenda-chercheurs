// Accès à la boîte qui reçoit les listes de diffusion, quel que soit le fournisseur (01/12/2026) :
//  - « imap » : n'importe quel hébergeur (OVH, Infomaniak, Gandi, Migadu, Gmail en IMAP...), client IMAP minimal sur TLS ;
//  - « gmail » : API Gmail avec un jeton OAuth (portée gmail.modify), pour une adresse Google Workspace ou Gmail ;
//  - « dossier » : des fichiers .eml (tests, rejeu d'une archive).
// Chaque boîte donne : lister() -> [ref], lire(ref) -> Buffer, marquer(ref, 'traite'|'a-confirmer'), fermer().
// Un message traité reçoit le mot-clé IMAP $AuxAguetsTraite (ou le libellé Gmail aux-aguets-traite) ; il n'est jamais
// effacé ni déplacé. Si le serveur IMAP refuse les mots-clés, il est seulement marqué lu (\Seen).
// Réglages : variables d'environnement, sinon le fichier ~/.secrets/aux-aguets-listes.json (jamais affiché) :
//   {"boite": "imap", "imap": {"hote": "...", "port": 993, "utilisateur": "...", "mot_de_passe": "...", "dossier": "INBOX"}}
//   {"boite": "gmail", "gmail": {"client_id": "...", "client_secret": "...", "refresh_token": "..."}}
//   LISTES_BOITE, LISTES_IMAP_HOTE, LISTES_IMAP_PORT, LISTES_IMAP_UTILISATEUR, LISTES_IMAP_MDP, LISTES_IMAP_DOSSIER,
//   LISTES_GMAIL_CLIENT_ID, LISTES_GMAIL_CLIENT_SECRET, LISTES_GMAIL_REFRESH_TOKEN.
import tls from 'node:tls';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MOTS = { traite: '$AuxAguetsTraite', 'a-confirmer': '$AuxAguetsAConfirmer' };
const LIBELLES = { traite: 'aux-aguets-traite', 'a-confirmer': 'aux-aguets-a-confirmer' };

export function reglages() {
  const e = process.env;
  let f = {};
  const fichier = path.join(os.homedir(), '.secrets', 'aux-aguets-listes.json');
  if (fs.existsSync(fichier)) { try { f = JSON.parse(fs.readFileSync(fichier, 'utf8')); } catch { throw new Error(`${fichier} illisible`); } }
  // Réglage par défaut depuis le 01/12/2026 : collecte@auxaguets.org, redirigée par ImprovMX vers auxaguets.collecte@gmail.com,
  // lue par l'API Gmail avec le jeton ~/.secrets/gmail-collecte-auxaguets.json (gmail.modify, aucun envoi).
  const jeton = path.join(os.homedir(), '.secrets', 'gmail-collecte-auxaguets.json');
  if (!f.boite && fs.existsSync(jeton)) { try { f = { boite: 'gmail', gmail: JSON.parse(fs.readFileSync(jeton, 'utf8')) }; } catch { throw new Error(`${jeton} illisible`); } }
  return {
    boite: e.LISTES_BOITE || f.boite || '',
    imap: { hote: e.LISTES_IMAP_HOTE || f.imap?.hote, port: Number(e.LISTES_IMAP_PORT || f.imap?.port || 993),
      utilisateur: e.LISTES_IMAP_UTILISATEUR || f.imap?.utilisateur, mdp: e.LISTES_IMAP_MDP || f.imap?.mot_de_passe,
      dossier: e.LISTES_IMAP_DOSSIER || f.imap?.dossier || 'INBOX' },
    gmail: { client_id: e.LISTES_GMAIL_CLIENT_ID || f.gmail?.client_id, client_secret: e.LISTES_GMAIL_CLIENT_SECRET || f.gmail?.client_secret,
      refresh_token: e.LISTES_GMAIL_REFRESH_TOKEN || f.gmail?.refresh_token },
  };
}

export async function ouvrirBoite(r, { dossier } = {}) {
  if (dossier) return boiteDossier(dossier);
  if (r.boite === 'imap') {
    if (!r.imap.hote || !r.imap.utilisateur || !r.imap.mdp) throw new Error('IMAP : hôte, utilisateur ou mot de passe manquant');
    return boiteImap(r.imap);
  }
  if (r.boite === 'gmail') {
    if (!r.gmail.client_id || !r.gmail.client_secret || !r.gmail.refresh_token) throw new Error('Gmail : client_id, client_secret ou refresh_token manquant');
    return boiteGmail(r.gmail);
  }
  return null;
}

// --- Dossier de fichiers .eml ---------------------------------------------------------------------------------------
function boiteDossier(dir) {
  const etat = path.join(dir, '.etat-listes.json');
  let marques = {};
  try { marques = JSON.parse(fs.readFileSync(etat, 'utf8')); } catch {}
  return {
    nom: 'dossier',
    async lister() { return fs.readdirSync(dir).filter(f => f.endsWith('.eml') && !marques[f]).sort(); },
    async lire(ref) { return fs.readFileSync(path.join(dir, ref)); },
    async marquer(ref, quoi) { marques[ref] = quoi; fs.writeFileSync(etat, JSON.stringify(marques, null, 1)); },
    async fermer() {},
  };
}

// --- IMAP (RFC 9051 / 3501), juste ce qu'il faut ---------------------------------------------------------------------
async function boiteImap(cfg) {
  const sock = tls.connect({ host: cfg.hote, port: cfg.port, servername: cfg.hote });
  await new Promise((ok, ko) => { sock.once('secureConnect', ok); sock.once('error', ko); });
  sock.setTimeout(120_000, () => sock.destroy(new Error('IMAP : délai dépassé')));
  let buf = Buffer.alloc(0);
  let attente = null;
  let erreur = null;
  sock.on('data', d => { buf = Buffer.concat([buf, d]); attente?.(); });
  sock.on('error', e => { erreur = e; attente?.(); });
  sock.on('close', () => { erreur ??= new Error('IMAP : connexion fermée'); attente?.(); });
  const plus = () => new Promise(ok => { attente = () => { attente = null; ok(); }; });

  // Lit une réponse complète (ligne, avec ses littéraux {n}) ; renvoie { texte, litteraux }.
  async function reponse() {
    let texte = ''; const litteraux = [];
    for (;;) {
      let i;
      while ((i = buf.indexOf('\r\n')) < 0) { if (erreur) throw erreur; await plus(); }
      const ligne = buf.subarray(0, i).toString('utf8');
      buf = buf.subarray(i + 2);
      texte += ligne;
      const m = ligne.match(/\{(\d+)\+?\}$/);
      if (!m) return { texte, litteraux };
      const n = Number(m[1]);
      while (buf.length < n) { if (erreur) throw erreur; await plus(); }
      litteraux.push(buf.subarray(0, n)); buf = buf.subarray(n);
    }
  }
  let num = 0;
  async function cmd(c) {
    const tag = 'A' + String(++num).padStart(4, '0');
    sock.write(`${tag} ${c}\r\n`);
    const lignes = [];
    for (;;) {
      const r = await reponse();
      if (r.texte.startsWith(tag + ' ')) {
        if (!/^\S+ OK/i.test(r.texte)) throw new Error(`IMAP : ${c.split(' ')[0]} refusé (${r.texte.slice(tag.length + 1, tag.length + 80)})`);
        return lignes;
      }
      lignes.push(r);
    }
  }
  const q = (s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  await reponse();   // accueil du serveur
  await cmd(`LOGIN ${q(cfg.utilisateur)} ${q(cfg.mdp)}`);
  const sel = await cmd(`SELECT ${q(cfg.dossier)}`);
  const motsCles = sel.some(l => /PERMANENTFLAGS \([^)]*\\\*/.test(l.texte));
  return {
    nom: 'imap', motsCles,
    async lister() {
      const s = await cmd(motsCles ? `UID SEARCH NOT KEYWORD ${MOTS.traite} NOT KEYWORD ${MOTS['a-confirmer']} NOT DELETED` : 'UID SEARCH UNSEEN NOT DELETED');
      const l = s.find(x => /^\* SEARCH/i.test(x.texte));
      return l ? l.texte.replace(/^\* SEARCH\s*/i, '').trim().split(/\s+/).filter(Boolean) : [];
    },
    async lire(uid) {
      const r = await cmd(`UID FETCH ${uid} BODY.PEEK[]`);
      const f = r.find(x => x.litteraux.length);
      if (!f) throw new Error(`IMAP : message ${uid} introuvable`);
      return f.litteraux[0];
    },
    async marquer(uid, quoi) {
      await cmd(`UID STORE ${uid} +FLAGS.SILENT (${motsCles ? MOTS[quoi] + (quoi === 'traite' ? ' \\Seen' : '') : (quoi === 'traite' ? '\\Seen' : '\\Flagged')})`);
    },
    async fermer() { try { await cmd('LOGOUT'); } catch {} sock.end(); },
  };
}

// --- API Gmail -------------------------------------------------------------------------------------------------------
async function boiteGmail(cfg) {
  const t = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: cfg.client_id, client_secret: cfg.client_secret, refresh_token: cfg.refresh_token, grant_type: 'refresh_token' }) });
  const jt = await t.json();
  if (!jt.access_token) throw new Error(`Gmail : jeton refusé (${jt.error ?? t.status})`);
  const api = async (chemin, init = {}) => {
    const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/' + chemin, { ...init,
      headers: { Authorization: `Bearer ${jt.access_token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
    if (!r.ok) throw new Error(`Gmail : ${chemin.split('?')[0]} -> ${r.status}`);
    return r.json();
  };
  const ids = {};
  const labels = (await api('labels')).labels ?? [];
  for (const [k, nom] of Object.entries(LIBELLES)) {
    ids[k] = labels.find(l => l.name === nom)?.id ?? (await api('labels', { method: 'POST', body: JSON.stringify({ name: nom, labelListVisibility: 'labelShow', messageListVisibility: 'show' }) })).id;
  }
  return {
    nom: 'gmail',
    async lister() {
      const res = []; let page = '';
      do {
        const j = await api(`messages?maxResults=100&q=${encodeURIComponent(`-label:${LIBELLES.traite} -label:${LIBELLES['a-confirmer']} -in:spam -in:trash`)}${page ? '&pageToken=' + page : ''}`);
        res.push(...(j.messages ?? []).map(m => m.id)); page = j.nextPageToken ?? '';
      } while (page && res.length < 1000);
      return res.reverse();   // les plus anciens d'abord
    },
    async lire(id) { const j = await api(`messages/${id}?format=raw`); return Buffer.from(j.raw, 'base64url'); },
    async marquer(id, quoi) {
      await api(`messages/${id}/modify`, { method: 'POST', body: JSON.stringify({ addLabelIds: [ids[quoi]], removeLabelIds: quoi === 'traite' ? ['UNREAD'] : [] }) });
    },
    async fermer() {},
  };
}
