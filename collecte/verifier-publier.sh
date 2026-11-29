#!/usr/bin/env bash
# Relecture par Opus 5.5 des événements trouvés dans chaque dossier travail/zone-*, contre leur page ; seuls les confirmés sont publiés.
racine="${1:-travail}"; R="$(pwd)"
for d in "$racine"/zone-*; do
  [ -s "$d/evenements.json" ] || continue
  node -e "process.exit(require('./$d/evenements.json').evenements?.length ? 0 : 1)" || continue
  (cd "$d" && claude -p "$(cat "$R/collecte/consignes-verification.md")" --model claude-opus-5-5 --allowedTools "Read,Write,WebFetch" --max-turns 60 --output-format json > cout-verif.json; node -e "console.log('cout_usd verification', '$d', require('./cout-verif.json').total_cost_usd)") || continue
  [ -s "$d/verifies.json" ] && VERIFIE_PAR=opus node collecte/importer-json.mjs "$d/verifies.json"
  [ -s "$d/ecartes.json" ] && echo "Écartés à la relecture ($d) :" && cat "$d/ecartes.json"
done
exit 0
