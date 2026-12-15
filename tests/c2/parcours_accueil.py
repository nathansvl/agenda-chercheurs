# Parcours réel sans fenêtre : accueil (sujets avec laboratoire et poste, personnes, trajet) puis agenda.
# Relève les erreurs JavaScript, vérifie qu'aucune liste n'apparaît avant le classement (E1), chronomètre l'attente,
# et prend des captures. Usage : python parcours.py <base> <session.json> <largeur> <dossier_captures> <prefixe> [profil]
import json, sys, time, os
from playwright.sync_api import sync_playwright

base, sess, largeur, dossier, prefixe = sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4], sys.argv[5]
profil = sys.argv[6] if len(sys.argv) > 6 else 'bio'
p = {
  'bio': {'domaine': 'Biologie cellulaire', 'sujets': ['autophagie', 'mitophagie'], 'labo': 'Institut pour', 'poste': 'post', 'ville': 'Grenoble'},
  'info': {'domaine': 'Informatique', 'sujets': ['assistants de preuve', 'compilation vérifiée'], 'labo': 'LIP6', 'poste': 'maître de conf', 'ville': 'Paris'},
  'droit': {'domaine': 'Droit public', 'sujets': ['contentieux climatique', 'autorités administratives indépendantes'], 'labo': 'CERCRID', 'poste': 'doctorant', 'ville': 'Saint-Étienne'},
}[profil]
sj0 = None
s = json.load(open(sess, encoding='utf-8'))
os.makedirs(dossier, exist_ok=True)
erreurs, journal = [], []
def cap(page, nom): page.screenshot(path=os.path.join(dossier, f'{prefixe}-{nom}.png'), full_page=False)
def note(x): journal.append(x); print(x, flush=True)

with sync_playwright() as pw:
  nav = pw.chromium.launch(headless=True)
  mobile = largeur < 700
  ctx = nav.new_context(viewport={'width': largeur, 'height': 844 if mobile else 900}, device_scale_factor=2 if mobile else 1, is_mobile=mobile, has_touch=mobile, locale='fr-FR')
  ctx.add_cookies([{'name': 'better-auth.session_token', 'value': s['valeur'], 'url': base}])
  page = ctx.new_page()
  page.on('pageerror', lambda e: erreurs.append(f'{page.url} pageerror: {e}'))
  page.on('console', lambda m: erreurs.append(f'{page.url} console.{m.type}: {m.text}') if m.type == 'error' else None)
  page.goto(base + '/bienvenue?etape=sujets'); page.wait_for_load_state('networkidle')
  # Domaine et sujets : champs à pastilles (Entrée ajoute la proposition ou le texte).
  champs = page.locator('#discipline-saisie, #mots-saisie')
  note(f'champs étiquettes : {champs.count()}')
  c0 = champs.nth(0); c0.click(); c0.fill(p['domaine']); page.wait_for_timeout(1200); c0.press('Enter'); page.wait_for_timeout(600)
  c1 = champs.nth(1)
  for sj in p['sujets']:
    c1.click(); c1.fill(sj); page.wait_for_timeout(1200); c1.press('Enter'); page.wait_for_timeout(600)
  # Laboratoire et poste : on tape, on choisit la première proposition (c'est ce qui insérait les propositions dans la liste).
  for genre, texte in [('labos', p['labo']), ('postes', p['poste'])]:
    f = page.locator(f'fieldset[data-multi="{genre}"]')
    inp = f.locator('.multi-texte').first; inp.click(); inp.fill(texte); page.wait_for_timeout(1800)
    b = f.locator('.multi-suggestions button').first
    if b.count(): b.click(); page.wait_for_timeout(400)
    else: inp.press('Enter')
  # Lecture des lignes après choix : texte visible et largeur du champ (pastilles « vides, juste une croix »).
  lignes = page.evaluate("""() => [...document.querySelectorAll('fieldset[data-multi] .multi-ligne')].map(li => {
    const i = li.querySelector('.multi-texte'); const r = i.getBoundingClientRect(); return { valeur: i.value, largeur: Math.round(r.width) }; })""")
  note('lignes labo/poste : ' + json.dumps(lignes, ensure_ascii=False))
  cap(page, '1-sujets')
  n_err_avant = len(erreurs)
  page.get_by_role('button', name='Continuer').first.click()
  try: page.wait_for_url(lambda u: 'etape=sujets' not in u, timeout=60000)
  except Exception: pass
  page.wait_for_load_state('networkidle')
  note(f'après Continuer (sujets) : {page.url} ; erreurs JS sur cet écran : {len(erreurs) - n_err_avant}')
  note('messages : ' + json.dumps(page.evaluate("() => [...document.querySelectorAll('.message, [role=alert]')].map(x => x.textContent.trim()).filter(Boolean)"), ensure_ascii=False))
  note('boutons : ' + json.dumps(page.evaluate("() => [...document.querySelectorAll('button')].filter(b => b.offsetParent).map(b => b.textContent.trim()).slice(0, 30)"), ensure_ascii=False))
  # Personnes : on passe.
  if 'etape=personnes' in page.url:
    page.get_by_role('button', name='Continuer').first.click(); page.wait_for_url(lambda u: 'etape=personnes' not in u, timeout=60000); page.wait_for_load_state('networkidle')
  # Trajet : commune.
  if 'etape=trajet' in page.url:
    d = page.locator('input[name=depart]'); d.click(); d.fill(p['ville']); page.wait_for_timeout(1500)
    sug = page.locator('.lieu-suggestions button, [data-lieu-suggestions] button, .etq-suggestions button').first
    if sug.count(): sug.click(); page.wait_for_timeout(500)
    cap(page, '2-trajet')
    note('boutons trajet : ' + json.dumps(page.evaluate("() => [...document.querySelectorAll('main button')].filter(b => b.offsetParent).map(b => b.textContent.trim())"), ensure_ascii=False))
    page.locator('main form.form-profil button[type=submit]:visible').last.click()
    page.wait_for_url(lambda u: 'etape=trajet' not in u, timeout=60000); page.wait_for_load_state('domcontentloaded')
  t_trajet = time.time()
  if 'etape=ponts' in page.url:
    note('écran des ponts : on termine')
    page.wait_for_timeout(1500)
    page.locator('main form button[type=submit]:visible').last.click()
    page.wait_for_url(lambda u: '/agenda' in u, timeout=60000); page.wait_for_load_state('domcontentloaded')
  t_agenda = time.time()
  note(f'agenda : {page.url}')
  # E1 : l'écran d'attente doit couvrir la page, et aucune fiche ne doit être visible tant qu'il est là.
  vu_liste_avant, etapes_vues, captures = False, [], 0
  while time.time() - t_agenda < 200:
    try:
      etat = page.evaluate("""() => { const a = document.querySelector('[data-attente-classement]');
        const fiches = [...document.querySelectorAll('article.evenement, .fiche')].filter(x => { const r = x.getBoundingClientRect(); return r.width && r.height && !a; }).length;
        return { attente: !!a, fiches, etapes: a ? [...a.querySelectorAll('li')].map(l => l.dataset.e + ':' + (l.classList.contains('fait') ? 'fait' : l.classList.contains('en-cours') ? 'cours' : '-')).join(' ') : '', note: a ? a.querySelector('[data-note]').textContent : '' }; }""")
    except Exception as e:
      page.wait_for_timeout(500); continue
    if etat['attente']:
      if not etapes_vues or etapes_vues[-1][1] != etat['etapes']:
        etapes_vues.append((round(time.time() - t_trajet, 1), etat['etapes'])); note(f"  {round(time.time() - t_trajet, 1)} s : {etat['etapes']}")
        cap(page, f'3-attente-{captures}'); captures += 1
    else:
      if etapes_vues: break
      if etat['fiches'] > 0 and not page.url.endswith('bienvenue'):
        vu_liste_avant = True
      if time.time() - t_agenda > 6: break
    page.wait_for_timeout(700)
  page.wait_for_load_state('networkidle'); page.wait_for_timeout(5000)
  note(f'fin de l\'attente : {round(time.time() - t_trajet, 1)} s après le trajet ; liste vue avant le classement : {vu_liste_avant}')
  cap(page, '4-agenda')
  classe = page.evaluate("() => !!document.querySelector('[data-classement]') ")
  note(f'mention « se prépare » encore présente : {classe}')
  nav.close()
note('erreurs JS : ' + json.dumps(erreurs, ensure_ascii=False))
json.dump({'journal': journal, 'erreurs': erreurs, 'etapes': etapes_vues, 'lignes': lignes}, open(os.path.join(dossier, f'{prefixe}-resultat.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
