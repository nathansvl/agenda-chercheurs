# 14/12/2026 : mention « formation continue » relevée sur les notices d'univ-droit (fait affiché, jamais déduit), sans réseau.
#   python tests/formation_continue_test.py
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'collecte'))
sys.stdout.reconfigure(encoding='utf-8')
import univdroit

echecs = 0
def ok(c, nom):
    global echecs
    print(('OK  ' if c else 'ÉCHEC ') + nom)
    if not c: echecs += 1

# Notice réelle du 14/12/2026 (colloque de l'IRDP de Nantes), réduite à la barre des pastilles.
PASTILLE = ('<div class="manif-meta-bar"><span class="manif-chip manif-chip--type">Colloque</span>'
            '<span class="manif-chip manif-chip--location"><i class="fa fa-map-marker-alt"></i> Nantes </span>'
            '<span class="manif-chip" style="background:#198754;color:#fff;font-weight:600;">'
            '<i class="fa fa-briefcase" style="font-size:0.65em"></i> Formation continue </span></div>')
ok(univdroit.formation_continue(PASTILLE), 'pastille « Formation continue » relevée')
ok(not univdroit.formation_continue(PASTILLE.replace('Formation continue', 'À venir')), 'autre pastille ignorée')
# Le corps de la même notice dit « Professionnels hors formation continue : 150 € » : une phrase, pas une mention.
ok(not univdroit.formation_continue('<p>-Professionnels hors formation continue : 150 € TTC<br>'
                                    '-Professionnels <strong>en formation continue</strong> : 200 €</p>'), 'phrase du texte ignorée')
sys.exit(1 if echecs else 0)
