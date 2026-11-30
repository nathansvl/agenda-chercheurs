#!/usr/bin/env bash
# Extraction des événements lot par lot (30/11/2026), puis relecture par Opus et publication du lot.
# Un lot n'est marqué analysé que si l'agent a bien écrit son evenements.json ET que la relecture a abouti (R09, 30/11/2026) ;
# sinon ses pages repartiront au passage suivant.
# Plafond mensuel commun (R03, 30/11/2026) : vérifié avant chaque lot, coût de chaque extraction noté dans app.depenses_ia.
#   bash collecte/extraire-lots.sh <racine>      (racine contenant lot-NN/zone-sources/pages.json)
# Code de sortie : 0 tout va bien ou plafond atteint (arrêt propre), 1 au moins un lot sans résultat, 3 limite de l'API,
# 4 des événements rejetés à l'import (les autres publiés, le lot marqué analysé ; 30/11/2026, C3).
# 30/11/2026 (C1) : claude tourne dans un environnement minimal (collecte/claude-isole.sh), sans les secrets de la base.
# 30/11/2026 (C2) : evenements.json au mauvais format est un échec, le lot reste à analyser.
# 30/11/2026 (C4) : seul le texte réellement envoyé est noté analysé (pages.json du lot, et non plus la liste des adresses) :
#   la fin d'une longue page repart au passage suivant.
racine="${1:-travail/lots}"; R="$(pwd)"
export POSTE_IA=hebdo
echecs=0; partiels=0
for lot in "$racine"/lot-*; do
  d="$lot/zone-sources"
  [ -s "$d/pages.json" ] || continue
  if [ -f "$d/fait" ]; then echo "$lot déjà traité"; continue; fi
  if ! node collecte/budget.mjs reste hebdo; then echo "Arrêt : les lots restants repartiront au prochain passage."; break; fi
  echo "== $lot : $(node -e "console.log(require('./$d/pages.json').pages.length)") pages"
  (cd "$d" && bash "$R/collecte/claude-isole.sh" -p "$(cat "$R/collecte/consignes-extraction.md")" --model claude-sonnet-5-5 --allowedTools "Read,Write,WebFetch" --max-turns 60 --output-format json > cout.json; node -e "const j=require('./cout.json');console.log('cout_usd extraction', j.total_cost_usd, 'tours', j.num_turns, j.subtype)") || true
  node collecte/budget.mjs noter hebdo-extraction "$d/cout.json" || true
  if grep -q '"is_error":true' "$d/cout.json" 2>/dev/null && grep -qi 'limit' "$d/cout.json"; then echo "Limite atteinte : arrêt, les lots restants repartiront au prochain passage."; exit 3; fi
  if [ -s "$d/evenements.json" ] && n=$(node collecte/lire-evenements.mjs "$d/evenements.json"; [ $? -ne 1 ]); then
    echo "   $n événements extraits"
    bash collecte/verifier-publier.sh "$lot"; r=$?
    if [ $r -eq 0 ] || [ $r -eq 4 ]; then
      [ $r -eq 4 ] && partiels=$((partiels + 1))
      node collecte/relire-sources.mjs --analysees "$d/pages.json" && touch "$d/fait"
    elif [ $r -eq 3 ]; then
      echo "Arrêt : plafond atteint avant la relecture de $lot ; ses pages restent à analyser."; break
    else
      echo "   ATTENTION : relecture de $lot en échec ; ses pages restent à analyser."; echecs=$((echecs + 1))
      # Crédit épuisé ou limite de l'API pendant la relecture : inutile de payer l'extraction des lots suivants.
      if grep -q '"is_error":true' "$d/cout-verif.json" 2>/dev/null && grep -qiE 'limit|credit' "$d/cout-verif.json"; then echo "Limite atteinte à la relecture : arrêt."; exit 3; fi
    fi
  else
    echo "   ATTENTION : rien d'écrit pour $lot, ou fichier au mauvais format ; ses pages restent à analyser."; echecs=$((echecs + 1))
  fi
done
[ $echecs -eq 0 ] || { echo "$echecs lot(s) sans résultat."; exit 1; }
[ $partiels -eq 0 ] || { echo "$partiels lot(s) publiés avec des rejets."; exit 4; }
exit 0
