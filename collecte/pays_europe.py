"""Noms de pays (anglais, allemand, français et langue du pays) vers le code ISO 3166 alpha-2, pour les collecteurs européens.
Usage : from pays_europe import code_pays ; code_pays('Deutschland') == 'DE'. Renvoie '??' si le nom est inconnu.
"""
import re, unicodedata

_NOMS = {
    'AL': ['Albania', 'Albanien', 'Albanie', 'Shqipëria'],
    'AM': ['Armenia', 'Armenien', 'Arménie'],
    'AT': ['Austria', 'Österreich', 'Oesterreich', 'Autriche'],
    'AZ': ['Azerbaijan', 'Aserbaidschan', 'Azerbaïdjan'],
    'BA': ['Bosnia and Herzegovina', 'Bosnia-Herzegovina', 'Bosnia', 'Bosnien und Herzegowina', 'Bosnien-Herzegowina', 'Bosnie-Herzégovine'],
    'BE': ['Belgium', 'Belgien', 'Belgique', 'België'],
    'BG': ['Bulgaria', 'Bulgarien', 'Bulgarie'],
    'BY': ['Belarus', 'Weißrussland', 'Biélorussie'],
    'CH': ['Switzerland', 'Schweiz', 'Suisse', 'Svizzera'],
    'CY': ['Cyprus', 'Zypern', 'Chypre'],
    'CZ': ['Czech Republic', 'Czechia', 'Tschechien', 'Tschechische Republik', 'République tchèque', 'Tchéquie', 'Česko'],
    'DE': ['Germany', 'Deutschland', 'Allemagne'],
    'DK': ['Denmark', 'Dänemark', 'Danemark', 'Danmark'],
    'EE': ['Estonia', 'Estland', 'Estonie', 'Eesti'],
    'ES': ['Spain', 'Spanien', 'Espagne', 'España'],
    'FI': ['Finland', 'Finnland', 'Finlande', 'Suomi'],
    'FR': ['France', 'Frankreich'],
    'GB': ['United Kingdom', 'UK', 'Great Britain', 'England', 'Scotland', 'Wales', 'Northern Ireland', 'Großbritannien', 'Vereinigtes Königreich',
           'Royaume-Uni', 'Angleterre', 'Écosse'],
    'GE': ['Georgia', 'Georgien', 'Géorgie'],
    'GR': ['Greece', 'Griechenland', 'Grèce'],
    'HR': ['Croatia', 'Kroatien', 'Croatie', 'Hrvatska'],
    'HU': ['Hungary', 'Ungarn', 'Hongrie', 'Magyarország'],
    'IE': ['Ireland', 'Irland', 'Irlande'],
    'IS': ['Iceland', 'Island', 'Islande'],
    'IT': ['Italy', 'Italien', 'Italie', 'Italia'],
    'XK': ['Kosovo'],
    'LI': ['Liechtenstein'],
    'LT': ['Lithuania', 'Litauen', 'Lituanie'],
    'LU': ['Luxembourg', 'Luxemburg'],
    'LV': ['Latvia', 'Lettland', 'Lettonie'],
    'MD': ['Moldova', 'Moldau', 'Moldawien', 'Moldavie'],
    'ME': ['Montenegro', 'Monténégro'],
    'MK': ['North Macedonia', 'Macedonia', 'Nordmazedonien', 'Mazedonien', 'Macédoine du Nord'],
    'MT': ['Malta', 'Malte'],
    'NL': ['Netherlands', 'The Netherlands', 'Niederlande', 'Pays-Bas', 'Nederland', 'Holland'],
    'NO': ['Norway', 'Norwegen', 'Norvège', 'Norge'],
    'PL': ['Poland', 'Polen', 'Pologne', 'Polska'],
    'PT': ['Portugal'],
    'RO': ['Romania', 'Rumänien', 'Roumanie', 'România'],
    'RS': ['Serbia', 'Serbien', 'Serbie', 'Srbija'],
    'RU': ['Russia', 'Russian Federation', 'Russland', 'Russie'],
    'SE': ['Sweden', 'Schweden', 'Suède', 'Sverige'],
    'SI': ['Slovenia', 'Slowenien', 'Slovénie', 'Slovenija'],
    'SK': ['Slovakia', 'Slowakei', 'Slovaquie', 'Slovensko'],
    'TR': ['Turkey', 'Türkiye', 'Türkei', 'Turquie'],
    'UA': ['Ukraine', 'Україна'],
    'VA': ['Vatican', 'Vatikanstadt', 'Holy See'],
    'MC': ['Monaco'], 'AD': ['Andorra', 'Andorre'], 'SM': ['San Marino', 'Saint-Marin'],
    # hors d'Europe, fréquents dans les annonces européennes
    'US': ['United States', 'USA', 'United States of America', 'Vereinigte Staaten', 'États-Unis'],
    'CA': ['Canada', 'Kanada'], 'IL': ['Israel', 'Israël'], 'JP': ['Japan', 'Japon'], 'CN': ['China', 'Chine'],
    'AU': ['Australia', 'Australien', 'Australie'], 'BR': ['Brazil', 'Brasilien', 'Brésil'], 'IN': ['India', 'Indien', 'Inde'],
    'ZA': ['South Africa', 'Südafrika', 'Afrique du Sud'], 'MX': ['Mexico', 'Mexiko', 'Mexique'], 'AR': ['Argentina', 'Argentinien', 'Argentine'],
    'EG': ['Egypt', 'Ägypten', 'Égypte'], 'MA': ['Morocco', 'Marokko', 'Maroc'], 'TN': ['Tunisia', 'Tunesien', 'Tunisie'],
    'LB': ['Lebanon', 'Libanon', 'Liban'], 'KR': ['South Korea', 'Südkorea', 'Corée du Sud'], 'NZ': ['New Zealand', 'Neuseeland'],
}


def _cle(nom):
    t = unicodedata.normalize('NFKD', nom or '').encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z]+', '', t)


_INDEX = {_cle(n): c for c, noms in _NOMS.items() for n in noms}


def code_pays(nom):
    """« Deutschland », « Österreich », « United Kingdom » : code ISO alpha-2, sinon '??'."""
    n = (nom or '').strip()
    if re.fullmatch(r'[A-Z]{2}', n): return n
    return _INDEX.get(_cle(n), '??')
