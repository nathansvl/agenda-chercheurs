"""Extraction des fiches des sorties du Var (collecte/var_fiches.py et les tarifs DATAtourisme de var_collecte.py),
09/12/2026. Sans réseau : pages et objets écrits à la main, inspirés des pages réelles relevées le 09/12/2026.
Lancer : python tests/var-fiches.test.py   (code de sortie 1 au moindre écart)
Règle vérifiée partout : un fait vient de la source, jamais deviné. Une page muette ne donne ni prix, ni gratuité, ni
réservation, ni heure.
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'collecte'))
import var_fiches as vf  # noqa: E402
import var_collecte as vc  # noqa: E402

echecs = 0


def ok(cond, quoi):
    global echecs
    if not cond:
        echecs += 1
    print(('ok    ' if cond else 'ÉCHEC ') + quoi)


# ---------------------------------------------------------------- JSON-LD schema.org Event
JSONLD = '''<html><head><script type="application/ld+json">{"@context":"https://schema.org","@graph":[
{"@type":"WebPage","name":"Agenda"},
{"@type":"MusicEvent","name":"Concert de Noël","startDate":"2026-12-19T20:30:00+01:00","endDate":"2026-12-19T22:00:00+01:00",
 "location":{"@type":"Place","name":"Église Saint-Louis","address":{"@type":"PostalAddress","streetAddress":"Place de la République",
 "postalCode":"83400","addressLocality":"Hyères"},"geo":{"latitude":"43.12","longitude":"6.13"}},
 "offers":[{"@type":"Offer","price":"12","priceCurrency":"EUR","url":"https://billetterie.exemple.fr/noel"},
           {"@type":"Offer","price":"8","priceCurrency":"EUR"}],
 "description":"<p>Le chœur de la ville chante Noël. Réservation conseillée.</p>","organizer":{"@type":"Organization","name":"Chœur d'Hyères"}}
]}</script></head><body><main><h1>Concert de Noël</h1></main></body></html>'''
f = vf.extraire(JSONLD, 'https://www.exemple.fr/agenda/concert-noel')
ok(f.get('heure') == '20:30' and f.get('fin') == '22:00', 'JSON-LD : heure de début et de fin')
ok(f.get('lieu') == 'Église Saint-Louis, Place de la République, 83400 Hyères', f"JSON-LD : lieu précis ({f.get('lieu')})")
ok(f.get('lat') == 43.12 and f.get('lon') == 6.13, 'JSON-LD : coordonnées')
ok(f.get('prix') == '8 à 12 €' and f.get('gratuit') is False, f"JSON-LD : fourchette de prix ({f.get('prix')})")
ok(f.get('reservation_lien') == 'https://billetterie.exemple.fr/noel', 'JSON-LD : lien de billetterie (offers.url)')
ok(f.get('reservation') == 'reservation', 'JSON-LD : « Réservation conseillée » du descriptif')
ok(f.get('description') == 'Le chœur de la ville chante Noël. Réservation conseillée.', 'JSON-LD : descriptif sans HTML')
ok(f.get('organisateur') == "Chœur d'Hyères", 'JSON-LD : organisateur')

GRATUIT_LD = '''<script type="application/ld+json">{"@type":"Event","name":"Marché","startDate":"2026-12-20",
"isAccessibleForFree":true,"location":{"@type":"Place","name":"Place Massillon"}}</script>'''
f = vf.extraire(GRATUIT_LD, 'https://x.fr/m')
ok(f.get('gratuit') is True and not f.get('prix'), 'JSON-LD : isAccessibleForFree vaut Gratuit')
ok(not f.get('heure'), 'JSON-LD : une date sans heure ne donne pas d\'heure')

PRIX_ZERO = '''<script type="application/ld+json">{"@type":"Event","name":"X","startDate":"2026-12-20T00:00:00",
"offers":{"@type":"Offer","price":"0","url":"https://x.fr/e"}}</script>'''
f = vf.extraire(PRIX_ZERO, 'https://x.fr/e')
ok(f.get('gratuit') is None and not f.get('prix'), 'JSON-LD : prix 0 seul ne vaut pas Gratuit (valeur par défaut de bien des sites)')
ok(not f.get('heure'), 'JSON-LD : minuit n\'est pas une heure')
ok(not f.get('reservation_lien'), 'JSON-LD : offers.url égal à la page n\'est pas une billetterie')

# ---------------------------------------------------------------- The Events Calendar
TRIBE = '''<html><body><header><a>Sorties gratuites</a></header><main>
<div class="tribe-events-single">
<div class="tribe-events-schedule"><h2><span class="tribe-event-date-start">samedi 12 décembre @ 14h30</span> - <span class="tribe-event-time">17h00</span></h2>
<span class="tribe-events-cost">5 €</span></div>
<div class="tribe-events-single-event-description"><p>Atelier de création de couronnes. Inscription obligatoire au 04 94 00 00 00.</p></div>
<dl><dd class="tribe-venue"> Médiathèque </dd><dd><span class="tribe-street-address">12 rue Jean Jaurès</span>
<span class="tribe-postal-code">83160</span><span class="tribe-locality">La Valette-du-Var</span></dd></dl>
</div></main></body></html>'''
f = vf.extraire(TRIBE, 'https://www.lavalette83.fr/agenda/atelier/')
ok(f.get('prix') == '5 €' and f.get('gratuit') is False, f"Tribe : coût ({f.get('prix')})")
ok(f.get('lieu') == 'Médiathèque, 12 rue Jean Jaurès, 83160 La Valette-du-Var', f"Tribe : lieu ({f.get('lieu')})")
ok(f.get('description', '').startswith('Atelier de création'), 'Tribe : descriptif')
ok(f.get('reservation') == 'reservation' and f.get('reservation_tel') == '04 94 00 00 00', 'Tribe : inscription obligatoire et téléphone')
ok(f.get('gratuit') is not True, 'Tribe : « Sorties gratuites » du menu ignoré')

# ---------------------------------------------------------------- texte de la page, par règles
TEXTE = '''<html><body><nav>Agenda gratuit</nav><article><h1>Loto</h1>
<p>Samedi 19 décembre</p><p>Horaires : 14h30</p><p>Tarif : 2 € le carton</p><p>Sans réservation.</p>
<p><a href="https://www.helloasso.com/x">Réserver en ligne</a></p></article>
<aside class="autres">Concert gratuit à 20h</aside></body></html>'''
f = vf.extraire(TEXTE, 'https://ville.fr/loto')
ok(f.get('heure') == '14:30', f"texte : « Horaires : 14h30 » ({f.get('heure')})")
ok(f.get('prix') == '2 € le carton' and f.get('gratuit') is False, f"texte : tarif ({f.get('prix')})")
ok(f.get('reservation') == 'libre', 'texte : « Sans réservation » vaut entrée libre')
ok(f.get('reservation_lien') == 'https://www.helloasso.com/x', 'texte : lien « Réserver en ligne »')

LIBRE = '<main><h1>Expo</h1><p>Du 1er au 20 décembre, de 10h à 18h</p><p>Entrée libre</p></main>'
f = vf.extraire(LIBRE, 'https://x.fr/expo')
ok(f.get('gratuit') is True and f.get('reservation') == 'libre', 'texte : « Entrée libre » seule ligne : gratuit et entrée libre')
ok(f.get('heure') == '10:00' and f.get('fin') == '18:00', f"texte : « de 10h à 18h » ({f.get('heure')}-{f.get('fin')})")

PLUSIEURS = '<main><p>Séances à 10h, 14h et 16h</p></main>'
ok(not vf.extraire(PLUSIEURS).get('heure'), 'texte : plusieurs heures, aucune retenue')

PARTIEL = '<main><p>Tarif : gratuit pour les moins de 12 ans</p></main>'
f = vf.extraire(PARTIEL)
ok(f.get('gratuit') is None, 'texte : « gratuit pour les moins de 12 ans » n\'est pas Gratuit')

# ---------------------------------------------------------------- page muette
MUETTE = '''<html><head><title>Fête</title></head><body><header>Sorties gratuites, réservez vos places</header>
<main><h1>Fête de la Saint-Éloi</h1><p>Venez nombreux sur la place du village.</p></main><footer>04 94 11 22 33</footer></body></html>'''
f = vf.extraire(MUETTE, 'https://x.fr/fete')
ok(not any(f.get(k) not in (None, '') for k in ('heure', 'prix', 'gratuit', 'reservation', 'reservation_tel', 'reservation_lien')),
   f'page muette : rien de deviné ({f})')

# ---------------------------------------------------------------- règles communes
ok(vf.gratuite_de('Gratuit.') is True and vf.gratuite_de('Entrée libre.') is True, 'gratuité : « Gratuit. », « Entrée libre. »')
ok(vf.gratuite_de('Participation libre.') is None, 'gratuité : participation libre n\'est pas gratuit')
ok(vf.gratuite_de('Plein tarif : 15 €. Gratuit pour les moins de 18 ans.') is False, 'gratuité : tarif avec gratuité partielle = payant')
ok(vf.reservation_de('Entrée libre sur réservation') == 'reservation', 'réservation : « entrée libre sur réservation »')
ok(vf.reservation_de('Gratuit. Sur inscription.') == 'reservation', 'réservation : « Sur inscription »')
ok(vf.reservation_de('Accès libre.') == 'libre', 'réservation : « Accès libre »')
ok(vf.reservation_de('Concert dans la cour du château.') == '', 'réservation : texte muet, état inconnu')
ok(vf.couper('A' * 200 + '. ' + 'b ' * 200).endswith('.'), 'résumé : coupé à la fin d\'une phrase')
c = vf.couper('mot ' * 120)
ok(len(c) <= 301 and c.endswith('…') and not c.endswith(' …'), f'résumé : coupé à un mot avec « … » ({len(c)} signes)')
ok(vc.gratuite('', 'Le parking est gratuit. Spectacle à 20h.') is None, 'descriptif : « parking gratuit » ne rend pas la sortie gratuite')
ok(vc.gratuite('', 'Concert du chœur. Entrée libre.') is True, 'descriptif : « Entrée libre. » rend la sortie gratuite')

# ---------------------------------------------------------------- DATAtourisme
dd = {'date': '2026-12-19', 'date_fin': None}
offres = [{'priceSpecification': [{'minPrice': [8.5], 'maxPrice': [8.5], 'appliesOnPeriod': [{'startDate': '2022-01-01', 'endDate': '2025-12-31'}]}]}]
ok(vc.prix_datatourisme(offres, dd) == ('', None), 'DATAtourisme : tarif dont la période est passée ignoré')
offres = [{'priceSpecification': [{'minPrice': [12], 'maxPrice': [14], 'appliesOnPeriod': [{'startDate': '2026-12-01', 'endDate': '2026-12-31'}]}]}]
ok(vc.prix_datatourisme(offres, dd) == ('De 12 à 14 €', False), f'DATAtourisme : minPrice et maxPrice en listes ({vc.prix_datatourisme(offres, dd)})')
offres = [{'textPriceSpecification': {'@fr': 'Gratuit. Sur inscription.'}}]
ok(vc.prix_datatourisme(offres, dd) == ('Gratuit. Sur inscription', True), 'DATAtourisme : texte du tarif, gratuit')
offres = [{'textPriceSpecification': {'@fr': 'Tarifs non communiqués.'}}]
ok(vc.prix_datatourisme(offres, dd) == ('', None), 'DATAtourisme : « non communiqués » ne s\'affiche pas')
ok(vc.reservation_datatourisme([{'legalName': 'Billetterie', 'homepage': ['https://billets.fr/x'], 'telephone': ['+33 4 42 18 19 88']}], '')
   == ('reservation', 'https://billets.fr/x', '04 42 18 19 88'), 'DATAtourisme : contact de réservation, lien et téléphone')
ok(vc.reservation_datatourisme([], 'Entrée libre.') == ('libre', '', ''), 'DATAtourisme : sans contact, « Entrée libre » du tarif')
ok(vc.reservation_datatourisme([], '') == ('', '', ''), 'DATAtourisme : rien, état inconnu')

# ---------------------------------------------------------------- application à une sortie
e = {'titre': 'X', 'heure': '', 'lieu': '', 'prix': '', 'gratuit': None, 'resume': '', 'reservation': ''}
vf.appliquer(e, {'heure': '20:30', 'lieu': 'Salle des fêtes, 83400 Hyères', 'prix': '10 €', 'gratuit': False,
                 'description': 'Un texte de l\'office.', 'reservation': 'reservation'}, sans_texte=True)
ok(e['heure'] == '20:30' and e['prix'] == '10 €' and e['reservation'] == 'reservation', 'appliquer : faits repris')
ok(e['resume'] == '', 'appliquer : source sous licence fermée, aucun descriptif recopié')
e2 = {'titre': 'Y', 'heure': '18:00', 'gratuit': True, 'prix': '', 'resume': 'déjà là'}
vf.appliquer(e2, {'heure': '20:00', 'gratuit': False, 'description': 'autre'})
ok(e2['heure'] == '18:00' and e2['gratuit'] is True and e2['resume'] == 'déjà là', 'appliquer : la source principale passe devant la fiche')

# ---------------------------------------------------------------- règles du 09/12/2026 (jugement de 30 fiches)
ok(vf.reservation_de('Tout public / 1h30 Billetterie') == '', '« Billetterie » seule ne dit pas « sur réservation »')
ok(vf.reservation_de('Places limitées.') == '', '« Places limitées » seules ne disent pas « sur réservation »')
p = '<main><h1>X</h1><p>Le 26 février à 20h</p><a href="https://theatre.exemple.fr/x/">Billetterie</a></main>'
f = vf.extraire(p, 'https://ville.exemple.fr/agenda/1')
ok(f.get('reservation_lien') == 'https://theatre.exemple.fr/x/' and not f.get('reservation'), 'lien de billetterie gardé, état inconnu')
ok(vf.couper("Un film. Plus d'infos ? Cliquez ici ! CLIQUEZ ICI pour voir la bande-annonce !") == 'Un film.', 'résumé : phrases de navigation retirées')

ok(vc.prix_description('Spectacle. Tarif : 10 €. Réservation.') == '10 €', 'descriptif : « Tarif : 10 € »')
ok(vc.prix_description('Tarifs : de 8 à 12 euros') == '8 à 12 €', 'descriptif : fourchette')
ok(vc.prix_description('Parking 2 €. Concert à 20 h.') == '', 'descriptif : un parking payant ne donne pas de prix')

p = '<main><h2>Coordonnées</h2><p>Galerie Horace Vernet</p><p>16 avenue Georges Clemenceau</p><p>83250</p><p>La Londe-les-Maures</p><p>04 94 00 48 40</p><h2>Tarifs</h2><p>Entrée libre.</p></main>'
f = vf.extraire(p, 'https://office.exemple.fr/x')
ok(f.get('lieu') == 'Galerie Horace Vernet, 16 avenue Georges Clemenceau, 83250 La Londe-les-Maures', f"texte : bloc « Coordonnées » ({f.get('lieu')})")
ok(f.get('gratuit') is True and f.get('reservation') == 'libre', 'texte : « Tarifs » puis « Entrée libre. »')
p = "<main><p>Théâtre L'Escale</p><p>DATE</p><p>Le ven. 26 févr. 2027</p><p>HORAIRES</p><p>20h</p></main>"
f = vf.extraire(p, 'https://ville.exemple.fr/agenda/2')
ok(f.get('heure') == '20:00' and not f.get('lieu'), f"texte : « HORAIRES » puis « 20h », pas de faux lieu ({f})")

# ---- 10/12/2026 : vraies pages (tests/fixtures/var-fiches, lues poliment, allégées des scripts et styles) ----
# Retour de Nathan sur « Tiwayo et Betsy Rose » : aucune heure, et un descriptif qui ne disait que « Proposé par ».
FIX = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures', 'var-fiches')


def page(nom):
    return vf.extraire(open(os.path.join(FIX, nom + '.html'), encoding='utf-8').read(), 'https://exemple.org/' + nom)


f = page('pm-tiwayo')
ok(f.get('heure') == '20:30', f"Tiwayo : « à partir de 20h30 » écrit en texte ({f.get('heure')})")
ok(f.get('lieu') == 'Théâtre Denis, 12 Cours de Strasbourg Centre-ville, 83400 Hyères', f"Tiwayo : nom de la salle avec l'adresse ({f.get('lieu')})")
ok(f.get('prix') == 'Plein tarif 12 à 16 €', f"Tiwayo : prix sans les dates de validité ({f.get('prix')})")
ok(f.get('description', '').startswith('Tiwayo sort de l’ombre avec Outsider'), 'Tiwayo : descriptif = texte de présentation')
ok(f.get('description', '').rstrip().endswith('»).') or 'Proposé par' in f.get('description', '')[-200:], 'Tiwayo : « Proposé par… » passe après la présentation')
ph = vf.phrase_source(f['description'], 'Tiwayo et Betsy Rose')
ok(ph.startswith('Tiwayo sort de l’ombre avec Outsider') and len(ph) <= 160, f'Tiwayo : phrase de présentation ({ph})')
f = page('pm-noel-celtique')
ok(f.get('heure') == '17:00', f"« à partir de 17h » l'emporte sur « Ouverture des portes dès 16h30 » ({f.get('heure')})")
ok(f.get('lieu', '').startswith('Église Saint-Laurent, Place Victor Clément'), f"nom de l'église ({f.get('lieu')})")
f = page('pm-sacree-musique')
ok(f.get('heure') == '20:00', f"« à partir de 20h » ({f.get('heure')})")
ok(f.get('prix') == 'Plein tarif 20 à 35 €, Enfant 10 € (moins de 18 ans, PMR)', f"plusieurs tarifs, conditions entre parenthèses ({f.get('prix')})")
f = page('pm-halles-lumiere')
ok(f.get('heure') == '18:00' and f.get('fin') == '20:00', f"« de 18h à 20h », horaires des parkings ignorés ({f.get('heure')}-{f.get('fin')})")
f = page('pm-noel-mourillon')
ok(not f.get('heure'), f"programme à plusieurs horaires : aucune heure ({f.get('heure')})")
f = page('pm-loto-isa')
ok(f.get('heure') == '18:30' and f.get('lieu') == '12 rue de Verdun Hyères centre, 83400 Hyères', f"le titre n'est pas pris pour la salle ({f.get('lieu')})")
f = page('mpm-diner-valetanne')
ok(f.get('heure') == '20:00', f"heure de la ligne de date plutôt que « passage à table à 20h30 » ({f.get('heure')})")
ok(f.get('prix') == "Plein tarif 110 € (Vins inclus dans l'expérience)", f"prix ({f.get('prix')})")
f = page('lagarde-telethon')
ok(not f.get('heure'), f"Téléthon, programme d'une journée : aucune heure ({f.get('heure')})")

# Prix : nettoyage sans perte, deux fois le même résultat.
for brut, attendu in [('- de 12€ à 16€,  Du 12/12/2026 au 12/12/2026', '12 à 16 €'), ('Adultes 18,50 € / 12-18 ans 8 €', 'Adultes 18,50 € / 12-18 ans 8 €'),
                      ('De 8 à 12 euros', '8 à 12 €'), ('Tarif : 10€', '10 €'), ('Du 3 janvier 2027 au 5 janvier 2027', '')]:
    x = vf.prix_propre(brut)
    ok(x == attendu and vf.prix_propre(x) == x, f'prix « {brut} » -> « {x} »')
# Heures : durées et dates ne sont pas des heures.
for lignes_, attendu in [(['Samedi 12 décembre 2026 à partir de 20h30.'], '20:30'), (['Durée : 1h30', 'Le 5 mars à 15 h'], '15:00'),
                         (['Spectacle de 1h15 environ'], ''), (['Le 12/12 à 9 h 30'], '09:30'), (['Séances à 10h, 14h et 16h le 3 mars'], '')]:
    ok(vf.heure_du_texte(lignes_)[0] == attendu, f'heure de {lignes_} -> {vf.heure_du_texte(lignes_)[0]!r}')
# Phrase de présentation : jamais une phrase administrative, d'horaires ou de liste.
ok(vf.phrase_source('Proposé par la ville. Réservation au 04 94 00 00 00.') == '', 'phrase : rien d’administratif')
ok(vf.phrase_source('● Bourse aux jouets, de 9h à 18h, salle Gérard Philipe') == '', 'phrase : pas une ligne de programme')
ok(vf.phrase_source("Organisé par l'association. Un récital de piano consacré aux nocturnes de Chopin, joué par trois élèves du conservatoire.")
   .startswith('Un récital de piano'), 'phrase : la présentation, pas l’organisateur')
ok(vf.phrase_source("Venez découvrir et soutenir les producteurs et artisans locaux en profitant d'une large gamme de produits frais et authentiques :\n● fromages\n● miel")
   == "Venez découvrir et soutenir les producteurs et artisans locaux en profitant d'une large gamme de produits frais et authentiques.", 'phrase : deux-points final remplacé par un point')
ok(vf.phrase_source('À la recherche de cadeaux originaux et de créations uniques pour les fêtes ? 🎁✨') == '', 'phrase : question suivie d’emoji écartée')
ok('🎄' not in vf.phrase_source('🎄 Un marché de Noël avec quarante exposants, des artisans et des producteurs de la région.'), 'phrase : emoji retiré')
ph = vf.phrase_source('Un très long concert ' + 'de musique baroque, ' * 12 + 'avec des musiciens.')
ok(len(ph) <= 160 and (ph.endswith('…') or ph == ''), f'phrase : coupée à une proposition ({len(ph)} signes)')

# 10/12/2026 (tests W1 à W7, P8) : épreuve d'adulte jamais « avec les enfants », minuit n'est pas une heure.
_, _, enf = vc.classer('26e Trail de Noël', ['sport'], '3 parcours de 16 km, 27 km et 33 km, 1 200 m de dénivelé. Défi du Père Noël pour finir.')
ok(not enf, 'collecte : trail de 16 à 33 km cité avec « Père Noël » : pas « avec les enfants »')
_, _, enf = vc.classer('Course des lutins', ['sport'], 'Course de 1 km pour les enfants, déguisés en père Noël.')
ok(enf, 'collecte : course des lutins de 1 km : avec les enfants')
r = vc.periodes_vers_dates([(vc.AUJ, vc.AUJ, '00:00', '00:00')])
ok(r and r['heure'] == '' and r['fin'] == '', 'collecte : « 00:00 » ne donne ni heure ni fin (Fort Balaguier « 0 h »)')
r = vc.periodes_vers_dates([(vc.AUJ, vc.AUJ, '14:00', '17:00')])
ok(r and r['heure'] == '14:00' and r['fin'] == '17:00', 'collecte : heure de fin gardée quand elle suit le début')

print(f'\n{echecs} écart(s)')
sys.exit(1 if echecs else 0)
