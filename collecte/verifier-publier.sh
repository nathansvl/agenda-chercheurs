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
racine="${1:-travail}"; R="$(pwd)"; poste="${POSTE_IA:-hebdo}"
echecs=0
for d in "$racine"/zone-*; do
  [ -s "$d/evenements.json" ] || continue
  rm -f "$d/verif-ok"
  if ! node -e "process.exit(require('./$d/evenements.json').evenements?.length ? 0 : 1)" 2>/dev/null; then
    touch "$d/verif-ok"; continue   # rien à relire : rien de perdu
  fi
  if ! node collecte/budget.mjs reste "$poste"; then
    echo "Relecture de $d non lancée (plafond du mois ou base injoignable) : ses événements attendront."
    exit 3
  fi
  rm -f "$d/verifies.json" "$d/ecartes.json"
  (cd "$d" && claude -p "$(cat "$R/collecte/consignes-verification.md")" --model claude-opus-5-5 --allowedTools "Read,Write,WebFetch" --max-turns 60 --output-format json > cout-verif.json) || true
  node collecte/budget.mjs noter "$poste-verification" "$d/cout-verif.json" || true
  node -e "const j=require('./$d/cout-verif.json');console.log('relecture', '$d', 'tours', j.num_turns, 'erreur', j.is_error, j.subtype)" 2>/dev/null || echo "relecture $d : sortie de claude illisible"
  if ! node -e "const j=JSON.parse(require('fs').readFileSync('$d/verifies.json','utf8'));process.exit(Array.isArray(j.evenements)?0:1)" 2>/dev/null; then
    echo "ATTENTION : relecture de $d sans verifies.json lisible ; rien n'est publié et ses pages restent à analyser."
    echecs=$((echecs + 1)); continue
  fi
  # Import : code 4 = quelques événements mal formés écartés (journalisés), le reste est publié ; tout autre échec = relecture perdue.
  VERIFIE_PAR=opus node collecte/importer-json.mjs "$d/verifies.json"; r=$?
  if [ $r -ne 0 ] && [ $r -ne 4 ]; then echo "ATTENTION : import de $d en échec (code $r)."; echecs=$((echecs + 1)); continue; fi
  touch "$d/verif-ok"
  [ -s "$d/ecartes.json" ] && echo "Écartés à la relecture ($d) :" && cat "$d/ecartes.json"
done
[ $echecs -eq 0 ] || { echo "$echecs relecture(s) sans résultat."; exit 1; }
exit 0
