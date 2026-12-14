"""C04 Forum des images, Paris (Forum des Halles, 2 rue du Cinéma).

Relu le 14/12/2026 :
- robots.txt (Drupal standard) : seuls /core/, /profiles/, /admin/, /search/, /user/... sont interdits ; aucun robot d'IA
  nommé, pas de Crawl-delay (une seconde entre deux pages, règle du lecteur commun).
- Conditions générales d'utilisation (https://www.forumdesimages.fr/conditions-generales-dutilisation) : l'article 2
  réserve les droits sur les œuvres et contributions protégées (textes, commentaires, photographies, musique) ; l'article 3
  autorise les liens vers le contenu « sous réserve que [...] la source "site officiel du Forum des images" qui pointera
  grâce à un lien hypertexte directement sur le contenu visé soit explicitement affichée », et précise : « Les informations
  utilisées ne doivent l'être qu'à des fins personnelles, associatives ou scientifiques ; toute utilisation à des fins
  commerciales ou publicitaires est interdite. » Aux aguets (agenda non commercial) ne reprend que des faits (titre, date,
  lieu) avec un lien direct vers la fiche de la séance : conforme. Aucun texte ni image repris.
- Mentions légales (https://www.forumdesimages.fr/mentions-legales) : rien de plus sur la reprise.

Format : HTML. La page /agenda (sans filtre) donne en une seule page tout le calendrier publié (environ trois mois), une
carte par séance (date du jour en ancre « day_AAAA-MM-JJ », heure, titre, lien vers la fiche, type de séance). Puis la
fiche de chaque séance retenue (plafond FICHES_MAX) pour le chapô (« En présence de... », « Cours du vendredi par... ») et
la présentation (synopsis, pour le tri seulement).

Ce qui est pris :
- rencontres, débats, master class, Cinéphilo, avant-premières et séances « en présence de » : c.debat (date unique) ;
- cours du vendredi et conférences : c.rencontre(typ='conference') ;
- films du programme ordinaire (« Film », « Film + animation ») : c.film, un événement par film, tous ses jours ;
- écartés : expériences immersives (réalité virtuelle), séances interactives de jeu vidéo, jeux de rôle en public.
"""
import re

from . import commun as c

CODE = 'C04'
SITE = 'https://www.forumdesimages.fr'
AGENDA = SITE + '/agenda'
LIEU = 'Forum des images, Forum des Halles, 2 rue du Cinéma, 75001 Paris'
VILLE = 'Paris'
FICHES_MAX = 150

ECARTES = re.compile(r'exp[ée]rience immersive|s[ée]ance interactive|jeu de r[ôo]le', re.I)
CONF = re.compile(r'cours du vendredi|conf[ée]rence', re.I)
DEBAT_TYPE = re.compile(r'd[ée]bat|master class|cin[ée]philo|rencontre|soir[ée]e', re.I)
DEBAT_TEXTE = re.compile(r'en pr[ée]sence d|suivie? d.un d[ée]bat|rencontre avec|dialogue avec|discussion avec|'
                         r'master class|avant-premi', re.I)
NOM = re.compile(r"\b[A-ZÉÈÀÂÎÔ][a-zéèêëïîôöüçćžš'\-]+(?:\s+(?:de|du|von|van|le|la)\s+)?\s*[A-ZÉÈÀÂÎÔ][\w'\-]+")


def cartes(page):
    """(jour, heure, url, titre, type de séance) de chaque carte du calendrier."""
    out = []
    morceaux = re.split(r'<a id="day_(\d{4}-\d\d-\d\d)"', page)
    for jour, bloc in zip(morceaux[1::2], morceaux[2::2]):
        d = c.date_iso(jour)
        for art in re.findall(r'<article class="session-calendar-teaser-item.*?</article>', bloc, re.S):
            h3 = re.search(r'<h3>\s*<a href="([^"]+)"[^>]*>(.*?)</a>', art, re.S)
            if not h3:
                continue
            heure = re.search(r'<div class="time">(.*?)</div>', art, re.S)
            typ = re.search(r'field-type-session">(.*?)</div>', art, re.S)
            out.append((d, c.hhmm(c.ligne(heure.group(1))) if heure else '',
                        c.urllib.parse.urljoin(SITE, h3.group(1)), c.ligne(h3.group(2)),
                        c.ligne(typ.group(1)) if typ else ''))
    return out


def lire_fiche(page):
    """(chapô, présentation, réalisateur) d'une fiche de séance."""
    chapo = re.search(r'field-description-item">(.*?)</div>', page or '', re.S)
    chapo = c.ligne(chapo.group(1)) if chapo else ''
    corps = page or ''
    i = corps.find('<div class="main-content">')
    corps = c.texte(corps[i:] if i >= 0 else '')
    for fin in ('Dans le cadre de', 'Tout l’agenda', "Tout l'agenda"):
        k = corps.find(fin)
        if k > 0:
            corps = corps[:k]
    real = re.search(r'</h1>.*?<div class="directors">(.*?)</div>', page or '', re.S)
    real = c.ligne(real.group(1)) if real else ''
    return chapo, corps, re.sub(r'^de\s+', '', real)


def intervenants_de(titre, chapo):
    """Personnes nommées : « En présence de X (cinéaste) », « Cours du vendredi par X (...) », « Rencontre avec X »."""
    noms = []
    for s in (chapo, titre):
        for m in re.finditer(r"(?:en pr[ée]sence d(?:e |u |'|’)\s*|rencontre (?:exceptionnelle )?avec\s+|ciné-rencontre avec\s+|"
                             r"dialogue avec\s+|discussion avec\s+|(?:cours du vendredi|cours|conférence|anim[ée]e?s?|présentée?s?|"
                             r"propos[ée]e?s?) par\s+)([^.;]{3,200})", s, re.I):
            frag = m.group(1).strip(' ,:')
            if NOM.search(frag) and not any(frag in n or n in frag for n in noms):
                noms.append(frag)
    return ' ; '.join(noms)[:240]


def collecter(web, journal):
    ia = web.ia_permise(SITE + '/')
    page = web.get(AGENDA)
    if not page:
        journal(f'  {CODE} Forum des images : agenda illisible')
        return []
    toutes = [x for x in cartes(page) if x[0] and x[0] >= c.AUJ and not ECARTES.search(x[4])]
    # Les rencontres d'abord (fiches lues en priorité si le plafond est atteint), puis les films, par date.
    toutes.sort(key=lambda x: (0 if (CONF.search(x[4]) or DEBAT_TYPE.search(x[4])) else 1, x[0], x[1]))
    sortie, films, lues = [], {}, 0
    for jour, heure, url, titre, typ in toutes:
        fiche = None
        if lues < FICHES_MAX and not web.epuise():
            fiche = web.get(url)
            lues += 1
        chapo, presentation, real = lire_fiche(fiche)
        syn = ' '.join(s for s in (chapo, presentation) if s)
        if CONF.search(typ):
            e = c.rencontre(CODE, titre, jour, url, lieu=LIEU, ville=VILLE, typ='conference', heure=heure,
                            synopsis=syn, ia=ia, intervenants=intervenants_de(titre, chapo),
                            ident=f'{url.rsplit("/", 1)[-1]}-{jour}', source_url=AGENDA)
            if e:
                sortie.append(e)
        elif DEBAT_TYPE.search(typ) or DEBAT_TEXTE.search(titre) or DEBAT_TEXTE.search(chapo):
            e = c.debat(CODE, titre, jour, url, lieu=LIEU, ville=VILLE, heure=heure, synopsis=syn, ia=ia,
                        intervenants=intervenants_de(titre, chapo), ident=f'{url.rsplit("/", 1)[-1]}-{jour}',
                        source_url=AGENDA, film_titre=titre if re.search(r'film', typ, re.I) else '')
            if e:
                sortie.append(e)
        else:
            cle = c.slug(titre, 90) + ('-' + c.slug(real, 40) if real else '')
            f = films.setdefault(cle, {'titre': titre, 'jours': [], 'url': url, 'syn': syn, 'real': real})
            f['jours'].append(jour)
            if not f['syn'] and syn:
                f['syn'] = syn
            if not f['real'] and real:
                f['real'] = real
    for cle, f in films.items():
        e = c.film(CODE, f['titre'], f['jours'], f['url'], lieu=LIEU, ville=VILLE, synopsis=f['syn'], ia=ia,
                   ident=cle, source_url=AGENDA)
        if e:
            sortie.append(e)
    journal(f'  {CODE} Forum des images : {len(toutes)} séances retenues, {lues} fiches lues, {len(sortie)} événements')
    return sortie
