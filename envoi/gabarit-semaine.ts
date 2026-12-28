// Gabarit du mail de la semaine, variante M2 « trois rubriques » choisie par Nathan le 01/12/2026
// (cadrage/mail-semaine/index.html) : Tes rendez-vous, Nouveaux pour toi, À préparer, chacune avec son nombre ;
// au plus trois informations par événement (titre, quand, où ou visio) ; un seul bouton vers l'agenda ; don et
// désinscription discrets en pied. Fonction pure, sans base, pour que les essais rendent le mail sans rien lire.
import { traduire, typoFr, locale, heureCourte, type Langue } from '../src/i18n';
import { NOM } from '../src/lib/marque';
import { lieuLisible, dureeTrajet } from '../src/lib/lieux';
import { urlPictoMail, type PictoMail } from './pictos-mail-liste';
import { ligneCoutsDons, type CoutsDons } from '../src/lib/couts-dons';

export type EvtMail = {
  id: string; titre: string; type: string; prochaine: string; heure_debut?: string | null;
  date_limite?: string | null; ville?: string | null; lieu?: string | null; en_ligne?: boolean | null; visio?: boolean | null;
  // P9-17 (passe 9, 03/12/2026) : les dix testeurs voulaient sous chaque titre le type, le trajet et la ligne « pourquoi pour
  // toi » du site ; facultatifs, pour que les essais du gabarit restent valables.
  minutes?: number | null; minutesMax?: number | null; avion?: boolean; choix?: { pourquoi?: string } | null;
  raisons?: { genre: string; libelle: string }[]; avis?: string | null; date_fin?: string | null;
  // 14/12/2026 (migration 063) : annoncé par une source fermée (liste de diffusion, site réservé aux membres).
  annonce_par?: string | null; annonce_genre?: string | null; annonce_inscription?: string | null;
  // F11 (C3) : heure de Paris d'un événement d'un autre fuseau (heureMail, envoi/contenu-semaine.ts) ; fuseau introuvable : pas d'heure.
  heure_paris?: string; jour_paris?: string; fuseau_inconnu?: boolean;
};
export type MailSemaine = { objet: string; preheader: string; html: string; texte: string };

const echapper = (s: string) => s.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]!));
// Seuls des liens http(s) entrent dans le mail (U5) : tout autre schéma est retiré.
const http = (u: string) => (/^https?:\/\//i.test(u) ? u : '');

const FONT = `'Instrument Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif`;
const ENCRE = '#151515', GRIS = '#5f5f5c', FILET = '#e2e2df';
// Mode sombre : Apple Mail et Outlook pour Mac lisent la requête ; Gmail garde le clair.
export const CSS_SOMBRE = `@media (prefers-color-scheme:dark){.m-bg{background:#121212!important}.m-ink,.m-ink a{color:#f0f0ec!important}.m-gris,.m-gris a{color:#a9a9a4!important}.m-filet{border-color:#333331!important}.m-filet-fort{border-color:#f0f0ec!important}.m-btn{background:#f0f0ec!important}.m-btn a{color:#121212!important}.m-px{background:#f0f0ec!important}.m-pxw{background:#121212!important}.m-ico-j{display:none!important}.m-ico-n{display:inline-block!important}}`;

// Logo « visage calme » du site (Logo.astro, cadrage/logo-calme.json), rangées 3 à 12 comme la viewBox du site,
// en cellules de tableau pleines (aucune image à charger).
const GRILLE = ['.#####....#####.', '................', '..###......###..', '.#####....#####.', '#ww####..#ww####', '#ww####..#ww####',
  '#######..#######', '####w##..####w##', '.#####....#####.', '..###......###..'];
export function logo(px: number) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse">` + GRILLE.map(r => {
    let h = '<tr>'; let i = 0;
    while (i < r.length) {
      let j = i; while (j < r.length && r[j] === r[i]) j++;
      const n = j - i, ch = r[i], w = n * px;
      const cls = ch === '#' ? ' class="m-px"' : ch === 'w' ? ' class="m-pxw"' : '';
      const bg = ch === '#' ? ` bgcolor="${ENCRE}" style="width:${w}px;height:${px}px;background:${ENCRE};font-size:0;line-height:0"`
        : ch === 'w' ? ` bgcolor="#ffffff" style="width:${w}px;height:${px}px;background:#ffffff;font-size:0;line-height:0"`
        : ` style="width:${w}px;height:${px}px;font-size:0;line-height:0"`;
      h += `<td${n > 1 ? ` colspan="${n}"` : ''}${cls}${bg}></td>`; i = j;
    }
    return h + '</tr>';
  }).join('') + `<tr>${(`<td style="width:${px}px;height:0;font-size:0;line-height:0"></td>`).repeat(16)}</tr></table>`;
}

const jourIso = (iso: string) => new Date(iso.slice(0, 10) + 'T12:00:00Z');
const cap = (l: Langue, s: string) => s.charAt(0).toLocaleUpperCase(locale(l)) + s.slice(1);

/** « 1er décembre », « 1 December », « 1. Dezember »… ; l'année seulement si elle diffère de celle du mail. */
function jourMoisLong(l: Langue, iso: string, annee = iso.slice(0, 4)) {
  const s = new Intl.DateTimeFormat(locale(l), { day: 'numeric', month: 'long', timeZone: 'UTC', ...(iso.slice(0, 4) !== annee ? { year: 'numeric' } : {}) }).format(jourIso(iso));
  return l === 'fr' ? s.replace(/^1 /, '1er ') : s;
}
/** « mer. 2 déc. », « Wed 2 Dec »… ; l'année seulement si elle diffère de celle du mail. */
function jourCourt(l: Langue, iso: string, annee: string) {
  return new Intl.DateTimeFormat(locale(l), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC', ...(iso.slice(0, 4) !== annee ? { year: 'numeric' } : {}) }).format(jourIso(iso));
}
/** « 14 h », « 14 h 30 » en français ; « 14:30 » ailleurs (règle commune, src/i18n). */
const heure = heureCourte;
const estAppel = (e: EvtMail) => !!e.date_limite && (e.type === 'appel' || e.type === 'financement');

/** Titre ramené à une ligne propre : espaces réduits, guillemet ouvrant orphelin retiré. */
function titrePropre(s: string) {
  let x = s.replace(/\s+/g, ' ').trim();
  if (x.startsWith('"') && (x.match(/"/g) ?? []).length % 2) x = x.slice(1);
  return x;
}

export function rendreMailSemaine(o: {
  langue: Langue; semaine: string; site: string;
  rendezVous: EvtMail[]; nouveaux: EvtMail[]; aPreparer: EvtMail[];
  /** Suivi (07/12/2026) : lot de l'envoi groupé (jour de l'envoi). Les liens portent src=mail&lot=… (clics comptés sur le
   *  site, par compte connecté) et une image commune à tout le lot compte les ouvertures en nombre global, sans personne. */
  lot?: string;
  /** Profil incomplet (laboratoire, poste ou point de départ manquant) : une ligne qui ouvre l'agenda sur l'encart. */
  completer?: boolean;
  /** 14/12/2026 (demande de Nathan) : coûts et dons du mois, mêmes chiffres que la page Qui est derrière, lus une fois par
   *  passage (collecte/couts-dons.mjs, lireCoutsDons) ; en tout petit sous l'invitation au don. Sans chiffres, pas de ligne. */
  coutsDons?: CoutsDons | null;
}): MailSemaine | null {
  const { langue: l, semaine, site } = o;
  const lot = o.lot && /^[0-9a-z-]{4,40}$/.test(o.lot) ? o.lot : '';
  const t = traduire(l);
  const ty = (s: string) => (l === 'fr' ? typoFr(s) : s);
  const annee = semaine.slice(0, 4);
  const SITE = http(site) ? site.replace(/\/$/, '') : 'https://auxaguets.org';
  // Marqueur de source posé avant l'ancre (#…), seulement quand un lot est donné.
  const m = (u: string) => { if (!lot) return u; const [a, h] = u.split('#'); return `${a}${a.includes('?') ? '&' : '?'}src=mail&lot=${lot}${h != null ? '#' + h : ''}`; };
  const rubriques = [
    { picto: 'enregistrer' as PictoMail, titre: t('mail.semaine.rdv'), cle: 'rdv', liste: [...o.rendezVous].sort((a, b) => a.prochaine.localeCompare(b.prochaine)) },
    { picto: 'sujet' as PictoMail, titre: t('mail.semaine.nouveaux'), cle: 'nouveaux', liste: [...o.nouveaux].sort((a, b) => a.prochaine.localeCompare(b.prochaine)) },
    { picto: 'date_limite' as PictoMail, titre: t('mail.semaine.a_preparer'), cle: 'appels', liste: o.aPreparer },
  ].filter(r => r.liste.length);
  if (!rubriques.length) return null;
  // K16 C (28/12/2026) : le lien d'un événement dit son rang dans le mail (de haut en bas, à partir de 1) et sa rubrique,
  // pour que le clic soit compté avec sa place (journal d'usage, comme src=mail et lot). Seulement avec un lot.
  const rangMail = new Map<string, string>();
  { let k = 0; for (const r of rubriques) for (const e of r.liste) if (!rangMail.has(e.id)) rangMail.set(e.id, `&r=${++k}&rm=${r.cle}`); }

  // P9-20 : « demain » et « aujourd'hui » dits en toutes lettres (P4, P8).
  const demain = (() => { const d = jourIso(semaine); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); })();
  const jourDe = (iso: string) => iso.slice(0, 10) === semaine.slice(0, 10) ? t('agenda.aujourdhui') : iso.slice(0, 10) === demain ? t('p9.demain') : jourCourt(l, iso, annee);
  const quand = (e: EvtMail) => estAppel(e)
    ? t('mail.semaine.avant', { date: jourMoisLong(l, e.date_limite!, annee) })
    : e.heure_paris
      ? [jourDe(e.jour_paris ?? e.prochaine), t('d2.heure_paris', { heure: heure(l, e.heure_paris) })].join(', ')
      : [jourDe(e.prochaine), e.fuseau_inconnu ? '' : heure(l, e.heure_debut)].filter(Boolean).join(', ');
  const ou = (e: EvtMail) => {
    // « en ligne » suit la date : minuscule initiale (« Mer. 2 déc., 16 h, en ligne »).
    if (e.en_ligne) { const x = t('agenda.en_ligne'); return x.charAt(0).toLocaleLowerCase(locale(l)) + x.slice(1); }
    const lieu = e.ville ? (lieuLisible('', e.ville) || e.ville) : (e.lieu ?? '').split(',')[0].trim();
    if (!lieu) return '';
    // P9-17 : le temps de trajet suit la ville, comme sur la fiche du site.
    // G4 (passe C4, 25/12/2026, Z1-10) : « Le Havre (11 h 35), Toulouse (8 h 05) » pour des appels à communication, alors
    // qu'on y répond à distance. Un appel garde le lieu de la rencontre, sans temps de trajet.
    const trajet = e.minutes != null && !estAppel(e) ? dureeTrajet(e.minutes, e.minutesMax, t, e.avion) : '';
    const x = trajet ? `${lieu} (${trajet})` : lieu;
    return e.visio === true ? t('mail.semaine.ou_visio', { lieu: x }) : x;
  };
  // P9-19 : ?e= fait venir l'événement en tête de l'agenda s'il n'est pas dans la liste, puis le déplie (focus.js).
  const lien = (e: EvtMail) => http(m(`${SITE}/agenda?e=${encodeURIComponent(e.id)}${lot ? rangMail.get(e.id) ?? '' : ''}#e-${encodeURIComponent(e.id)}`));
  const typeDe = (e: EvtMail) => { const k = 'etiq.' + e.type, x = t(k); return x && x !== k ? x : ''; };
  const infos = (e: EvtMail) => { const ty0 = typeDe(e), q = quand(e); return ty(cap(l, [ty0, ty0 ? q.charAt(0).toLocaleLowerCase(locale(l)) + q.slice(1) : q, ou(e)].filter(Boolean).join(', '))); };
  // Ligne « pourquoi pour toi » : celle du classement quand elle existe, sinon la personne suivie, sinon « Enregistré ».
  const pourquoi = (e: EvtMail) => {
    const p = (e.choix?.pourquoi ?? '').replace(/\s+/g, ' ').trim();
    if (p) return ty(p.length > 160 ? p.slice(0, p.lastIndexOf(' ', 157)) + '…' : p);
    const pers = e.raisons?.find(r => r.genre === 'personne');
    if (pers) return ty(t('p9.mail_avec', { nom: pers.libelle }));
    if (e.avis === 'interesse' || e.avis === 'jyvais') return t('p9.mail_enregistre');
    return '';
  };

  const date = jourMoisLong(l, semaine);
  const objet = ty(t('mail.semaine.objet', { nom: NOM, date }));
  const titre = ty(t('mail.semaine.titre', { date }));
  const nb = (cle: string, n: number) => t(`mail.semaine.pre_${cle}_${n > 1 ? 'n' : '1'}`, { n });
  const morceaux = [o.rendezVous.length && nb('rdv', o.rendezVous.length), o.nouveaux.length && nb('nouveaux', o.nouveaux.length), o.aPreparer.length && nb('appels', o.aPreparer.length)].filter(Boolean) as string[];
  const preheader = ty((morceaux.length > 1 ? morceaux.slice(0, -1).join(', ') + ' ' + t('mail.semaine.et') + ' ' + morceaux.at(-1) : morceaux[0]) + '.');
  const bouton = t('mail.semaine.bouton');
  const dons = t('mail.semaine.dons', { nom: NOM });
  const don = t('mail.lundi.don');
  const couts = ligneCoutsDons(t, l, o.coutsDons ?? null);
  const reglages = t('mail.semaine.reglages');

  // 02/12/2026 : pictos J1 en PNG 2x (Gmail ne lit pas le SVG) ; décoratifs (alt vide), le texte voisin dit tout.
  const ico = (nom: PictoMail, px: number, jour: 'encre' | 'gris', nuit: 'clair' | 'gris-clair') => {
    const st = `width:${px}px;height:${px}px;border:0;outline:none;vertical-align:-2px;margin:0 8px 0 0`;
    return `<img src="${echapper(urlPictoMail(SITE, nom, jour))}" width="${px}" height="${px}" alt="" class="m-ico-j" style="display:inline-block;${st}">`
      + `<!--[if !mso]><!--><img src="${echapper(urlPictoMail(SITE, nom, nuit))}" width="${px}" height="${px}" alt="" class="m-ico-n" style="display:none;${st}"><!--<![endif]-->`;
  };
  const titreLien = (e: EvtMail) => {
    const href = lien(e), txt = echapper(ty(titrePropre(e.titre)));
    return `<div style="text-wrap:balance;font-size:18px;line-height:1.25;font-weight:700">${href ? `<a href="${echapper(href)}" class="m-ink" style="color:${ENCRE};text-decoration:none;font-size:18px;line-height:1.25;font-weight:700">${txt}</a>` : `<span class="m-ink" style="color:${ENCRE}">${txt}</span>`}</div>`;
  };
  // 14/12/2026 (demande de Nathan) : un événement annoncé par une liste fermée dit d'où il vient, avec le lien d'inscription
  // à la liste (le titre mène toujours à la fiche du site, qui porte tout le contenu de l'annonce).
  const annonce = (e: EvtMail) => {
    if (!e.annonce_par) return null;
    const compte = e.annonce_genre === 'compte';
    return { texte: ty(t(compte ? 'annonce.mail_site' : 'annonce.mail_liste', { nom: e.annonce_par })), action: t(compte ? 'annonce.mail_compte' : 'annonce.mail_inscrire'), url: http(e.annonce_inscription ?? '') };
  };
  const ligneAnnonce = (e: EvtMail) => {
    const a = annonce(e);
    if (!a) return '';
    return `<div class="m-gris" style="margin:4px 0 0;font-size:13px;line-height:20px;color:${GRIS}">${echapper(a.texte)}${a.url ? ` (<a href="${echapper(a.url)}" style="color:${GRIS}">${echapper(a.action)}</a>)` : ''}</div>`;
  };
  const rubrique = (r: { picto: PictoMail; titre: string; liste: EvtMail[] }) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:56px 0 0"><tr><td class="m-ink m-filet-fort" style="border-bottom:2px solid ${ENCRE};padding:0 0 8px;font-size:12px;line-height:16px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${ENCRE}">${ico(r.picto, 14, 'encre', 'clair')}${echapper(r.titre)}</td><td align="right" class="m-gris m-filet-fort" style="border-bottom:2px solid ${ENCRE};padding:0 0 8px;font-size:12px;line-height:16px;font-weight:700;color:${GRIS}">${r.liste.length}</td></tr>` +
    r.liste.map((e, i) => { const x = infos(e), w = pourquoi(e); return `<tr><td colspan="2" class="m-filet" style="${i ? `border-top:1px solid ${FILET};` : ''}padding:16px 0">${titreLien(e)}${x ? `<div class="m-gris" style="margin:6px 0 0;font-size:15px;line-height:22px;color:${GRIS}">${echapper(x)}</div>` : ''}${w ? `<div class="m-ink" style="margin:4px 0 0;font-size:15px;line-height:22px;color:${ENCRE}">${echapper(w)}</div>` : ''}${ligneAnnonce(e)}</td></tr>`; }).join('') + `</table>`;

  const html = `<!doctype html><html lang="${l}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${echapper(objet)}</title>
<style>:root{color-scheme:light dark;supported-color-schemes:light dark}body{margin:0;padding:0}a{text-decoration:underline}.m-titre a{text-decoration:none}@media (max-width:480px){.m-pad{padding-left:20px!important;padding-right:20px!important}.m-h1{font-size:28px!important}}${CSS_SOMBRE}</style></head>
<body class="m-bg" style="margin:0;padding:0;background:#ffffff">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${echapper(preheader)}&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="m-bg" style="background:#ffffff"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;font-family:${FONT};font-size:15px;line-height:22px;color:${ENCRE}"><tr><td class="m-pad" style="padding:32px 24px 40px">` +
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="padding:0 12px 0 0">${logo(3)}</td><td valign="middle" class="m-ink" style="font-size:18px;font-weight:700;letter-spacing:-.01em;color:${ENCRE}">${echapper(NOM)}</td></tr></table>` +
    `<h1 class="m-h1 m-ink" style="margin:40px 0 0;font-size:32px;line-height:1.1;font-weight:700;letter-spacing:-.02em;color:${ENCRE};text-wrap:balance">${echapper(titre)}</h1>` +
    rubriques.map(rubrique).join('') +
    (o.completer ? `<p class="m-ink" style="margin:32px 0 0;font-size:15px;line-height:22px;color:${ENCRE}">${echapper(t('encart.mail_ligne'))} <a href="${echapper(m(`${SITE}/agenda?completer=1#encart-profil`))}" class="m-ink" style="color:${ENCRE};font-weight:700">${echapper(t('encart.mail_lien'))}</a></p>` : '') +
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:32px 0 0"><tr><td class="m-btn" bgcolor="${ENCRE}" style="background:${ENCRE};padding:14px 24px"><a href="${echapper(m(`${SITE}/agenda`))}" style="color:#ffffff;font-family:${FONT};font-size:15px;font-weight:700;line-height:20px;text-decoration:none;display:inline-block">${echapper(bouton)}</a></td></tr></table>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:72px 0 0"><tr><td class="m-gris m-filet" style="border-top:1px solid ${FILET};padding:16px 0 0;font-size:12px;line-height:20px;color:${GRIS}">
${echapper(dons)} <a href="${echapper(m(`${SITE}/soutenir`))}" style="color:${GRIS};display:inline-block;padding:10px 0">${echapper(don)}</a><br>
${couts ? `<span style="display:inline-block;padding:0 0 10px">${echapper(couts)}</span><br>
` : ''}${ico('reglages', 12, 'gris', 'gris-clair')}<a href="${echapper(m(`${SITE}/reglages#mail`))}" style="color:${GRIS};display:inline-block;padding:10px 0">${echapper(reglages)}</a></td></tr></table>` +
    `</td></tr></table></td></tr></table>${lot ? `<img src="${SITE}/api/o/${lot}.gif" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0">` : ''}</body></html>`;

  // Version texte : même ordre, mêmes trois informations, le lien de chaque événement sous son titre.
  const L = String.fromCharCode(10), dp = t('ponct.deux_points');
  const texte = [
    NOM, '', titre, '',
    ...rubriques.flatMap(r => ['', `${r.titre.toLocaleUpperCase(locale(l))} (${r.liste.length})`, '',
      ...r.liste.flatMap(e => { const a = annonce(e); return [ty(titrePropre(e.titre)), infos(e), pourquoi(e), a ? `${a.texte}${a.url ? ` (${a.action}${dp}${a.url})` : ''}` : '', lien(e), ''].filter((x, i) => i === 5 || x); })]),
    ...(o.completer ? [`${t('encart.mail_ligne')} ${t('encart.mail_lien')}${dp}${m(`${SITE}/agenda?completer=1#encart-profil`)}`, ''] : []),
    `${bouton}${dp}${m(`${SITE}/agenda`)}`, '', '---',
    `${dons} ${don}${dp}${m(`${SITE}/soutenir`)}`,
    ...(couts ? [couts] : []),
    `${reglages}${dp}${m(`${SITE}/reglages#mail`)}`, '',
  ].join(L);
  return { objet, preheader, html, texte };
}
