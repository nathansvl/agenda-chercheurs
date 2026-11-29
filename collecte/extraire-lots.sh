#!/usr/bin/env bash
# Extraction des événements lot par lot (30/11/2026), puis relecture par Opus et publication du lot.
# Un lot n'est marqué analysé que si l'agent a bien écrit son evenements.json ; sinon ses pages repartiront au passage suivant.
#   bash collecte/extraire-lots.sh <racine>      (racine contenant lot-NN/zone-sources/pages.json)
racine="${1:-travail/lots}"; R="$(pwd)"
for lot in "$racine"/lot-*; do
  d="$lot/zone-sources"
  [ -s "$d/pages.json" ] || continue
  if [ -f "$d/fait" ]; then echo "$lot déjà traité"; continue; fi
  echo "== $lot : $(node -e "console.log(require('./$d/pages.json').pages.length)") pages"
  (cd "$d" && claude -p "$(cat "$R/collecte/consignes-extraction.md")" --model claude-sonnet-5-5 --allowedTools "Read,Write,WebFetch" --max-turns 60 --output-format json > cout.json; node -e "const j=require('./cout.json');console.log('cout_usd extraction', j.total_cost_usd, 'tours', j.num_turns, j.subtype)") || true
  if grep -q '"is_error":true' "$d/cout.json" 2>/dev/null && grep -qi 'limit' "$d/cout.json"; then echo "Limite atteinte : arrêt, les lots restants repartiront au prochain passage."; exit 3; fi
  if [ -s "$d/evenements.json" ] && node -e "JSON.parse(require('fs').readFileSync('$d/evenements.json','utf8'))" 2>/dev/null; then
    echo "   $(node -e "console.log(require('./$d/evenements.json').evenements.length)") événements extraits"
    bash collecte/verifier-publier.sh "$lot"
    node collecte/relire-sources.mjs --analysees "$d/urls.json"
    touch "$d/fait"
  else
    echo "   ATTENTION : rien d'écrit pour $lot ; ses pages restent à analyser."
  fi
done
exit 0
