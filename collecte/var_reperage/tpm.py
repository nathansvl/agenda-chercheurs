"""S05 Métropole Toulon Provence Méditerranée : programme « Rendez-vous biodivertissants » (balades, ateliers, contes).

TPM publie une édition par saison en PDF, sans agenda lisible par une machine (la page /agenda?* est interdite par robots.txt,
le PDF est permis ; relu le 14/12/2026). Les sorties sont extraites une fois à la main du texte du PDF dans
tpm-rdv-biodivertissants.json, avec l'adresse et la date du PDF : rien n'y est ajouté, et ce lecteur ne fait aucune requête.
Édition en cours le 14/12/2026 : septembre à décembre 2026 (PDF du 31/07/2026), dernière sortie le 6 décembre, donc aucune
à venir ; l'édition suivante est à extraire de la même façon dès que TPM la publie (page des actualités de metropoletpm.fr).
"""
import json
import os

DONNEES = os.path.join(os.path.dirname(__file__), 'tpm-rdv-biodivertissants.json')
SOURCE = 'tpm-biodiv'
PRODUCTEUR = 'Métropole Toulon Provence Méditerranée (Rendez-vous biodivertissants)'
FAMILLE = {'concert': 'concerts', 'visite': 'expos', 'marche': 'marches', 'fete': 'marches', 'nature': 'nature',
           'festival': 'expos', 'conference': 'expos', 'atelier': 'nature'}


def lire(donnees, vc):
    sortie = []
    for s in donnees.get('sorties') or []:
        if s.get('dates'):
            periodes = [(vc.date_de(d), None, s.get('heure', ''), s.get('heure_fin', '')) for d in s['dates']]
        else:
            periodes = [(vc.date_de(s['date']), vc.date_de(s.get('fin')), s.get('heure', ''), s.get('heure_fin', ''))]
        dd = vc.periodes_vers_dates(periodes)
        if not dd:
            continue
        e = {'id': f"var-tpm-biodiv-{s['id']}", 'titre': s['titre'], **dd, 'lieu': s.get('lieu', ''), 'ville': s['ville'],
             'resume': vc.couper(s.get('resume', '')), 'lien': donnees['pdf'], 'prix': s.get('prix', ''),
             'gratuit': s.get('gratuit'), 'producteur': PRODUCTEUR, 'source_url': donnees.get('page') or donnees['pdf'],
             'source_maj': donnees.get('pdf_date'), 'pays': 'FR'}
        if s.get('reservation'):
            e['reservation'] = 'reservation'
        if s.get('tel'):
            e['reservation_tel'] = s['tel']
        vc.finir(e, SOURCE, s.get('cats') or ['Sortie nature'], s.get('resume', ''))
        e['type'] = s.get('type') or e['type']
        e['familles'] = [FAMILLE.get(e['type'], 'nature')]
        sortie.append(e)
    return sortie


def collecter(web, journal, vc):
    try:
        d = json.load(open(DONNEES, encoding='utf-8'))
    except (OSError, ValueError) as x:
        return [], {SOURCE: f'données illisibles : {x}'}
    sortie = lire(d, vc)
    journal(f"  tpm-biodiv : édition « {d.get('edition')} » (PDF du {d.get('pdf_date')}), {len(d.get('sorties') or [])} "
            f"sorties, {len(sortie)} à venir")
    return sortie, {}
