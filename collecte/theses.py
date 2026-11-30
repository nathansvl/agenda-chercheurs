"""Collecte des soutenances de thèse annoncées sur theses.fr (ABES), sans IA, par son API publique.
Données sous Licence Ouverte Etalab 2.0, source « theses.fr (Abes) ». Le robots.txt de theses.fr demande
5 secondes entre deux requêtes et retire de l'indexation des thèses précises (personnes qui l'ont demandé) :
ces thèses-là sont écartées.
Mesure du 27/11/2026 : l'API ne renseigne la date de soutenance qu'à partir du jour même (aucune date
postérieure au jour de la lecture). Le collecteur prend donc les soutenances du jour et toute date à venir
que l'API publierait ; la tâche quotidienne de 4 h 30 les rend visibles le matin même.
Usage : python collecte/theses.py sortie.json [--deja ids.txt] [--cache fichier.json]
"""
import json, re, sys, time, urllib.parse
from poli import Poli, TropDeRequetes, dans_un_an, deux_phrases

API = 'https://theses.fr/api/v1/theses/recherche/?'
FICHE = 'https://theses.fr/api/v1/theses/these/'


def arg(nom, defaut=None):
    return sys.argv[sys.argv.index(nom) + 1] if nom in sys.argv else defaut


def iso(jjmmaaaa):
    m = re.fullmatch(r'(\d{2})/(\d{2})/(\d{4})', jjmmaaaa or '')
    return f'{m[3]}-{m[2]}-{m[1]}' if m else None


def nom(p):
    return ' '.join(x for x in (p.get('prenom'), p.get('nom')) if x).strip() if p else ''


# Nom d'établissement de theses.fr de la forme « Ville, établissement » ou « Ville 1 » : la ville y est écrite.
VILLES = {'Paris', 'Lyon', 'Marseille', 'Toulouse', 'Bordeaux', 'Lille', 'Nantes', 'Strasbourg', 'Montpellier', 'Rennes', 'Grenoble',
          'Nice', 'Saint-Étienne', 'Dijon', 'Besançon', 'Brest', 'Caen', 'Rouen', 'Reims', 'Tours', 'Orléans', 'Poitiers', 'Limoges',
          'Clermont-Ferrand', 'Amiens', 'Angers', 'Le Mans', 'Metz', 'Nancy', 'Pau', 'Perpignan', 'Avignon', 'Toulon', 'La Rochelle',
          'Mulhouse', 'Valenciennes', 'Chambéry', 'Corte', 'Nîmes', 'Lorient', 'Vannes', 'Troyes', 'Compiègne', 'Évry', 'Cergy',
          'Versailles', 'Nanterre', 'Créteil', 'Villetaneuse', 'Saint-Denis', 'Cachan', 'Palaiseau', 'Belfort', 'Bourges', 'Albi',
          'Tarbes', 'Valence', 'Lens', 'Arras', 'Dunkerque', 'Boulogne-sur-Mer', 'Calais', 'Le Havre', 'Saint-Quentin', 'Mont-Saint-Aignan',
          'Talence', 'Pessac', 'Villeurbanne', 'Bron', 'Écully', 'Villeneuve-d\'Ascq', 'Aix-en-Provence', 'Gif-sur-Yvette', 'Orsay',
          'Saint-Martin-d\'Hères', 'Vandœuvre-lès-Nancy', 'Champs-sur-Marne', 'Marne-la-Vallée', 'Nouméa', 'Papeete', 'Pointe-à-Pitre',
          'Saint-Denis de la Réunion', 'Cayenne', 'Fort-de-France'}


def ville_de(etab):
    e = (etab or '').strip()
    tete = re.split(r',| \d| \(|\s+-\s+', e, maxsplit=1)[0].strip()
    if tete in VILLES: return tete
    if tete == 'Aix-Marseille': return 'Marseille'   # « Aix-Marseille 1 » : l'université se dit ainsi, la ville n'est pas écrite seule
    for v in VILLES:   # « Université de Brest », « Nantes Université », « université Paris-Saclay » : ville écrite dans le nom
        if re.search(r"(?<![\w-])" + re.escape(v) + r"(?![\w])", e) and not re.search(re.escape(v) + r'-\w', e):
            return v
    return ''


def main():
    sortie = sys.argv[1]
    deja = set(open(arg('--deja')).read().split()) if arg('--deja') else set()
    poli = Poli(cache=arg('--cache'), delai=5)
    aujourdhui = time.strftime('%Y-%m-%d')
    a = time.strptime(aujourdhui, '%Y-%m-%d')
    fin = f'{a.tm_year + 1}-{aujourdhui[5:]}'
    q = f'dateSoutenance:[{aujourdhui} TO {fin}]'
    resultats, debut, total, vues = [], 0, None, 0
    # 30/11/2026 (C8) : sur 429 ou 503, arrêt poli ; les soutenances déjà lues sont gardées et écrites.
    arret = ''
    try:
        while total is None or debut < total:
            d, _ = poli.lire_json(API + urllib.parse.urlencode({'q': q, 'debut': debut, 'nombre': 100, 'tri': 'dateAsc'}), conditionnel=False)
            if not d: break
            total = d['totalHits']
            for t in d['theses']:
                vues += 1
                ident = f"theses-{t['id']}"
                date = iso(t.get('dateSoutenance'))
                if ident in deja or not date or not dans_un_an(date, aujourdhui): continue
                if not poli.autorise('https://theses.fr/' + t['id']): continue   # thèse retirée de l'indexation
                f, _ = poli.lire_json(FICHE + t['id'], conditionnel=False)
                if not f: continue
                etab = (f.get('etabSoutenance') or {}).get('nom') or t.get('etabSoutenanceN') or ''
                doct = ', '.join(nom(p) for p in f.get('auteurs', []) if nom(p))
                direction = ', '.join(nom(p) for p in f.get('directeurs', []) if nom(p))
                jury = [nom(p) for p in f.get('membresJury', []) if nom(p)]
                pres = nom(f.get('presidentJury'))
                rapp = [nom(p) for p in f.get('rapporteurs', []) if nom(p)]
                noms = [x for x in [doct, direction, pres] + rapp + jury if x]
                intervenants = '; '.join(filter(None, [
                    f'Thèse de {doct}' if doct else '', f'Direction : {direction}' if direction else '',
                    f'Présidence du jury : {pres}' if pres else '', ('Rapporteurs : ' + ', '.join(rapp)) if rapp else '',
                    ('Jury : ' + ', '.join(jury)) if jury else '']))
                titre = f.get('titrePrincipal') or t.get('titrePrincipal')
                labos = [p.get('nom') for p in f.get('partenairesRecherche', []) if p.get('nom') and p.get('type') == 'Laboratoire']
                sujets = [s.get('keyword') for s in (f.get('mapSujets') or {}).get('fr', []) if s.get('keyword')][:8]
                resume = ((f.get('resumes') or {}).get('fr') or '')
                e = {
                    'id': ident, 'titre': titre, 'type': 'soutenance', 'date': date,
                    'lien': 'https://theses.fr/' + t['id'], 'source_url': 'https://theses.fr/' + t['id'], 'source': 'theses',
                    'verifie_par': 'theses', 'lieu': etab, 'ville': ville_de(etab), 'pays': 'FR', 'en_ligne': False,
                    'intervenants': intervenants if noms else '', 'disciplines': [f['discipline']] if f.get('discipline') else [],
                    'themes': sujets, 'resume': deux_phrases(resume), 'verifie_le': aujourdhui,
                    'texte_source': '\n'.join(filter(None, [titre, f'Soutenance le {t.get("dateSoutenance")}', etab, f.get('discipline'),
                                                            intervenants, ', '.join(labos), ', '.join(sujets), resume]))[:8000],
                }
                resultats.append(e)
            debut += 100
            if debut >= 1000: break
    except TropDeRequetes as err:
        arret = f' Arrêt poli : {err}.'
    poli.garder()
    json.dump({'evenements': resultats}, open(sortie, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f'theses.fr : {total or 0} soutenances datées du {aujourdhui} au {fin}, {vues} lues, {len(resultats)} nouvelles ({poli.requetes} requêtes).{arret}')


if __name__ == '__main__':
    main()
