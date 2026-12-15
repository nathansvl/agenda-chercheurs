# E1 : états de l'écran d'attente sans lancer de classement. Le compte a une demande « en cours » réservée en base (aucun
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
  present = page.locator('[data-attente-classement]').count() == 1
  fiches_visibles = page.evaluate("() => { const a = document.querySelector('[data-attente-classement]'); if (!a) return -1; const r = a.getBoundingClientRect(); return (r.width >= innerWidth - 1 && r.height >= innerHeight - 1) ? 0 : 1; }")
  inert = page.evaluate("() => !!document.getElementById('contenu')?.inert")
  deborde = page.evaluate("() => document.querySelector('[data-attente-classement]')?.scrollWidth > innerWidth")
  out = {'present': present, 'couvre': fiches_visibles == 0, 'inert': inert, 'deborde': deborde}
  if scenario == 'long':
    b = page.locator('[data-prevenir]'); out['bouton_mail'] = b.is_visible()
    page.screenshot(path=os.path.join(dossier, f'E1-long-{largeur}.png'))
    if b.is_visible(): b.click(); page.wait_for_timeout(600)
    out['post'] = posts; out['note'] = page.locator('[data-note]').text_content()
    page.screenshot(path=os.path.join(dossier, f'E1-prevenu-{largeur}.png'))
  elif scenario == 'echec':
    v = page.locator('[data-attente-classement] [data-ac-voir]'); out['bouton_voir'] = v.is_visible()
    page.screenshot(path=os.path.join(dossier, f'E1-echec-{largeur}.png'))
    if v.is_visible(): v.click(); page.wait_for_timeout(400)
    out['liste_apres'] = page.evaluate("() => !document.querySelector('[data-attente-classement]') && !document.getElementById('contenu')?.inert")
  else:
    page.screenshot(path=os.path.join(dossier, f'E1-lecture-{largeur}{"-reduit" if reduit else ""}.png'))
  res[f'{scenario}-{largeur}{"-reduit" if reduit else ""}'] = out
  nav.close()
with sync_playwright() as pw:
  for l in (390, 1440):
    lancer(pw, l, False, 'lecture'); lancer(pw, l, False, 'long'); lancer(pw, l, False, 'echec')
  lancer(pw, 390, True, 'lecture')
print(json.dumps(res, ensure_ascii=False, indent=1)); print('erreurs JS :', erreurs)
