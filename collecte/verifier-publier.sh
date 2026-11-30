#!/usr/bin/env bash
# Relecture par Opus 5.5 des événements trouvés dans chaque dossier <racine>/zone-*, contre leur page ; seuls les confirmés sont publiés.
#   POSTE_IA=hebdo|themes bash collecte/verifier-publier.sh <racine>
# 30/11/2026 (R09, R03) :
#  - le coût de chaque relecture est noté dans app.depenses_ia (poste « <POSTE_IA>-verification ») et le plafond mensuel
#    commun est vérifié avant chaque appel (collecte/budget.mjs) ;
#  - une relecture n'a abouti que si Opus a écrit un verifies.json lisible et que l'import n'a pas planté : le dossier reçoit
#    alors un fichier verif-ok. Sinon le script sort en code 1, pour que l'appelant ne marque pas les pages analysées
#    (extraire-lots.sh) ni les thèmes faits (themes.mjs), et que la tâche apparaisse en rouge.
#  - code de sortie 3 : plafond mensuel atteint, rien n'a été relu (rien n'est marqué non plus).
# 30/11/2026 (C1) : claude tourne dans un environnement minimal (collecte/claude-isole.sh), sans les secrets de la base.
# 30/11/2026 (C2) : evenements.json ou verifies.json au mauvais format (JSON cassé, objet sans liste) est un échec, jamais
#   « rien à relire » ; une simple liste est acceptée (collecte/lire-evenements.mjs).
# 30/11/2026 (C3) : import en code 4 (une partie rejetée) : les bons sont publiés et le dossier reçoit verif-ok, mais le
#   script sort en code 4 pour que l'étape passe au rouge ; import en code 5 (tout rejeté) ou autre échec : pas de
#   verif-ok, les pages et les thèmes restent en attente. Codes de sortie : 0, 1 échec, 3 plafond, 4 rejets partiels.
racine="${1:-travail}"; R="$(pwd)"; poste="${POSTE_IA:-hebdo}"
echecs=0; partiels=0
for d in "$racine"/zone-*; do
  [ -s "$d/evenements.json" ] || continue
  rm -f "$d/verif-ok"
  node collecte/lire-evenements.mjs "$d/evenements.json" > /dev/null; r=$?
  if [ $r -eq 2 ]; then touch "$d/verif-ok"; continue; fi   # liste vide : rien à relire, rien de perdu
  if [ $r -ne 0 ]; then
    echo "ATTENTION : $d/evenements.json au mauvais format ; rien n'est relu et ses pages restent à analyser."
    echecs=$((echecs + 1)); continue
  fi
  if ! node collecte/budget.mjs reste "$poste"; then
    echo "Relecture de $d non lancée (plafond du mois ou base injoignable) : ses événements attendront."
    exit 3
  fi
  rm -f "$d/verifies.json" "$d/ecartes.json"
  (cd "$d" && bash "$R/collecte/claude-isole.sh" -p "$(cat "$R/collecte/consignes-verification.md")" --model claude-opus-5-5 --allowedTools "Read,Write,WebFetch" --max-turns 60 --output-format json > cout-verif.json) || true
  node collecte/budget.mjs noter "$poste-verification" "$d/cout-verif.json" || true
  node -e "const j=require('./$d/cout-verif.json');console.log('relecture', '$d', 'tours', j.num_turns, 'erreur', j.is_error, j.subtype)" 2>/dev/null || echo "relecture $d : sortie de claude illisible"
  node collecte/lire-evenements.mjs "$d/verifies.json" > /dev/null; r=$?
  if [ ! -s "$d/verifies.json" ] || [ $r -eq 1 ]; then
    echo "ATTENTION : relecture de $d sans verifies.json lisible ; rien n'est publié et ses pages restent à analyser."
    echecs=$((echecs + 1)); continue
  fi
  # Import : code 4 = quelques événements mal formés écartés (journalisés), le reste est publié ; code 5 = tous rejetés ;
  # tout autre échec = relecture perdue. Une liste vide (Opus a tout écarté) s'importe sans rien publier.
  VERIFIE_PAR=opus node collecte/importer-json.mjs "$d/verifies.json"; r=$?
  if [ $r -eq 4 ]; then echo "ATTENTION : une partie des événements de $d rejetée à l'import (voir plus haut) ; les autres sont publiés."; partiels=$((partiels + 1))
  elif [ $r -ne 0 ]; then echo "ATTENTION : import de $d en échec (code $r) ; ses pages restent à analyser."; echecs=$((echecs + 1)); continue; fi
  touch "$d/verif-ok"
  [ -s "$d/ecartes.json" ] && echo "Écartés à la relecture ($d) :" && cat "$d/ecartes.json"
done
[ $echecs -eq 0 ] || { echo "$echecs relecture(s) sans résultat."; exit 1; }
[ $partiels -eq 0 ] || { echo "$partiels relecture(s) publiée(s) avec des rejets."; exit 4; }
exit 0
