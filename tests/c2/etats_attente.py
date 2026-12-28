# E1 puis K9 (28/12/2026) : états du bandeau de classement (l'agenda reste lisible) sans lancer de classement. Le compte a une demande « en cours » réservée en base (aucun
# appel au modèle pendant 4 min) ; les réponses de /api/classement sont simulées dans le navigateur.
# Usage : python etats.py <base> <session.json> <dossier_captures>
import json, sys, os
from playwright.sync_api import sync_playwright
base, sess, dossier = sys.argv[1], sys.argv[2], sys.argv[3]
s = json.load(open(sess, encoding='utf-8'))
os.makedirs(dossier, exist_ok=True)
res, erreurs = {}, []
def lancer(pw, largeur, reduit, scenario):
  nav = pw.chromium.launch()
  mobile = largeur < 700
  ctx = nav.new_context(viewport={'width': largeur, 'height': 844 if mobile else 900}, is_mobile=mobile, has_touch=mobile, reduced_motion='reduce' if reduit else 'no-preference', locale='fr-FR')
  ctx.add_cookies([{'name': 'better-auth.session_token', 'value': s['valeur'], 'url': base}])
  page = ctx.new_page()
  page.on('pageerror', lambda e: erreurs.append(f'{scenario} {largeur}: {e}'))
  posts = []
  def route(r):
    if r.request.method == 'POST': posts.append(r.request.post_data); return r.fulfill(json={'ok': True})
    if scenario == 'long': return r.fulfill(json={'etat': 'en_cours', 'etape': 'classement', 'details': {'lus': 9504, 'candidats': 437}, 'depuis': 65, 'prevenir': False})
    if scenario == 'echec': return r.fulfill(json={'etat': 'echec'})
    return r.fulfill(json={'etat': 'en_cours', 'etape': 'lecture', 'details': None, 'depuis': 3, 'prevenir': False})
  page.route('**/api/classement', route)
  page.goto(base + '/agenda'); page.wait_for_timeout(3500)
  present = page.locator('[data-bandeau-classement]').count() == 1
  lisibles = page.evaluate("() => [...document.querySelectorAll('#resultats li.evt')].filter(x => { const r = x.getBoundingClientRect(); return r.height && r.top < innerHeight; }).length")
  inert = page.evaluate("() => { const c = document.getElementById('contenu'); return !!(c && c.inert); }")
  deborde = page.evaluate("() => { const a = document.querySelector('[data-bandeau-classement]'); return !!a && a.scrollWidth > a.clientWidth + 1; }")
  out = {'present': present, 'fiches_lisibles': lisibles, 'inert': inert, 'deborde': deborde}
  if scenario == 'long':
    b = page.locator('[data-bc-prevenir]'); out['bouton_mail'] = b.is_visible()
    page.screenshot(path=os.path.join(dossier, f'K9-long-{largeur}.png'))
    if b.is_visible(): b.click(); page.wait_for_timeout(600)
    out['post'] = posts; out['note'] = page.locator('[data-bc-note]').text_content()
    page.screenshot(path=os.path.join(dossier, f'K9-prevenu-{largeur}.png'))
  elif scenario == 'echec':
    out['texte'] = page.locator('[data-bc-texte]').text_content()
    page.screenshot(path=os.path.join(dossier, f'K9-echec-{largeur}.png'))
  else:
    page.screenshot(path=os.path.join(dossier, f'K9-lecture-{largeur}{"-reduit" if reduit else ""}.png'))
  res[f'{scenario}-{largeur}{"-reduit" if reduit else ""}'] = out
  nav.close()
with sync_playwright() as pw:
  for l in (390, 1440):
    lancer(pw, l, False, 'lecture'); lancer(pw, l, False, 'long'); lancer(pw, l, False, 'echec')
  lancer(pw, 390, True, 'lecture')
print(json.dumps(res, ensure_ascii=False, indent=1)); print('erreurs JS :', erreurs)
