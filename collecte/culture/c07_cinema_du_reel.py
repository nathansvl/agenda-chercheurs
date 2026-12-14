"""C07 Cinéma du Réel, festival international du film documentaire (Bibliothèque publique d'information), Paris.

Relu le 14/12/2026 :
- robots.txt : seulement « Sitemap: », rien d'interdit, aucun robot d'IA nommé.
- Mentions légales (https://www.cinemadureel.org/mentions-legales-politique-de-confidentialite/) : éditeur et hébergeur
  (Bpi), données personnelles ; « La Bpi, fidèle à ses principes fondateurs vise à donner un accès libre et gratuit à
  ses données ». Aucune clause sur la reprise ou les robots.
- API WordPress : l'index /wp-json/ répond, mais /wp/v2/seance et /wp/v2/evenement renvoient 403 (le repérage les
  croyait ouvertes) : pas de contournement, pages HTML.

Format : la page /la-programmation/ donne les liens des sections de l'édition (/section/<slug>/). Chaque page de section
liste ses films (« article.film ») : titre, lien vers /film/<slug>/, cinéaste (« film__bio »), et chaque séance avec un
lien « /calendrier/?d=AAAA-MM-JJ » (la date complète), l'heure (« hour ») et la salle (« location »). Aucune fiche de film
n'est lue : la section suffit. Les adresses des salles viennent de /infos-pratiques/ (lue une fois par passage).
Ce qui est pris : chaque film en salle (c.film, un événement par film et par salle, tous ses jours) ; les rencontres,
tables rondes et master class nommées comme telles en c.rencontre(typ='rencontre').
Le synopsis n'est pas sur les sections : rien n'est gardé pour le tri.

Saison : 48e édition du 21 au 28 mars 2026 (programme toujours en ligne, tout passé). Prochaine édition : 49e, du 19
au 27 mars 2027 (logo du site, « 49e Festival International du Film Documentaire - 19-27 Mars 2027 ») ; programme
attendu en février 2027. Hors saison : 0 événement.
"""
import re

from . import commun as c

CODE = 'C07'
SITE = 'https://www.cinemadureel.org/'
PROGRAMMATION = SITE + 'la-programmation/'
INFOS = SITE + 'infos-pratiques/'
PLAFOND_SECTIONS = 25
RENCONTRE = re.compile(r'^(rencontre|table ronde|master ?class|conversation|d[ée]bat|forum|le r[ée]el d[ée]borde)', re.I)
RX_FILM = re.compile(r'<article class="[^"]*\btype-film\b[^"]*"[^>]*>(.*?)</article>', re.S)


def _salles(web):
    """{nom sans accents: adresse} lus sur la page des infos pratiques (« L'Arlequin » puis « 76, rue de Rennes, Paris 6e »)."""
    t = c.texte(web.get(INFOS) or '')
    i = t.find('LES LIEUX')
    lignes = [l.strip() for l in t[i if i >= 0 else 0:].split('\n') if l.strip()]
    out, nom = {}, ''
    for l in lignes:
        m = re.search(r'\d+,?\s+[^,:]+,\s*Paris\s*\d*e?', l)
        if not m:
            if len(l) < 60 and not re.search(r'\d', l):
                nom = _norme(l)
            continue
        if nom:
            # « Salle 3 et retrait des billets : 12, rue Gît-le-Coeur, Paris 6e » : adresse propre à la salle 3.
            s = re.match(r'salle\s+(\d+)', c.sans_accents(l))
            out.setdefault(f'{nom} {s.group(1)}' if s else nom, m.group(0))
    return out


def _norme(s):
    s = re.sub(r'[-\s]+', ' ', c.sans_accents(s).replace('’', "'")).strip()
    return re.sub(r"^(l' ?|le |la )", '', s)


def _salle(nom, salles):
    """« Arlequin 3 » -> (« Arlequin 3, 76, rue de Rennes, Paris 6e », clé de la salle). La salle numérotée d'abord."""
    n = _norme(nom)
    for cle in sorted(salles, key=len, reverse=True):
        base = re.sub(r' \d+$', '', cle)
        num = cle[len(base):].strip()
        if n.startswith(base) and (not num or re.search(rf'\b{num}$', n)):
            return f'{nom}, {salles[cle]}', base
    return nom, c.slug(nom)


def collecter(web, journal):
    page = web.get(PROGRAMMATION, garder=False)
    if not page:
        journal(f'  {CODE} Cinéma du Réel : programmation illisible')
        return []
    sections = []
    for u in re.findall(r'href="(https://www\.cinemadureel\.org/section/[^"#?]+)"', page):
        if u not in sections:
            sections.append(u)
    films, seances_vues = {}, 0
    for u in sections[:PLAFOND_SECTIONS]:
        if web.epuise():
            break
        h = web.get(u, garder=False) or ''
        for bloc in RX_FILM.findall(h):
            t = re.search(r'class="film__title">\s*<a href="([^"]+)">(.*?)</a>', bloc, re.S)
            if not t:
                continue
            lien, titre = t.group(1), c.ligne(t.group(2))
            for s in bloc.split('<li class="seance__item">')[1:]:
                d = re.search(r'calendrier/\?d=(\d{4}-\d{2}-\d{2})', s)
                jour = c.date_iso(d.group(1)) if d else None
                if not jour:
                    continue
                seances_vues += 1
                heure = c.hhmm(c.ligne((re.search(r'class="hour">(.*?)</li>', s) or [None, ''])[1]))
                salle = c.ligne((re.search(r'class="location">(.*?)</li>', s) or [None, ''])[1])
                films.setdefault((lien, titre), []).append((jour, heure, salle))
    a_venir = {k: v for k, v in films.items() if any(j >= c.AUJ for j, _, _ in v)}
    if not a_venir:
        journal(f'  {CODE} Cinéma du Réel : {len(films)} films, {seances_vues} séances lues, rien à venir')
        return []
    salles = _salles(web)
    sortie = []
    for (lien, titre), seances in a_venir.items():
        if RENCONTRE.search(titre):
            for jour, heure, salle in seances:
                lieu, _ = _salle(salle, salles)
                e = c.rencontre(CODE, titre, jour, lien, lieu=lieu, ville='Paris', typ='rencontre', heure=heure,
                                ident=f'{lien.rstrip("/").rsplit("/", 1)[-1]}-{jour}')
                if e:
                    sortie.append(e)
            continue
        par_salle = {}
        for jour, heure, salle in seances:
            lieu, cle = _salle(salle, salles)
            par_salle.setdefault(cle, (lieu, []))[1].append(jour)
        for cle, (lieu, jours) in par_salle.items():
            e = c.film(CODE, titre, jours, lien, lieu=lieu, ville='Paris',
                       ident=f'{lien.rstrip("/").rsplit("/", 1)[-1]}-{cle}')
            if e:
                sortie.append(e)
    journal(f'  {CODE} Cinéma du Réel : {len(films)} films, {seances_vues} séances lues, {len(sortie)} événements à venir')
    return sortie
