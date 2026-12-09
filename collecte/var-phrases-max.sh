#!/usr/bin/env bash
# Première passe des phrases de présentation du Var sur le forfait Max de Nathan (10/12/2026), en session, 0 $ d'API.
#   bash collecte/var-phrases-max.sh [sortie.json] [options de var-phrases.ts]
# 1. Si sortie.json n'existe pas : collecte locale polie (mêmes délais, même User-Agent, robots.txt respecté), toutes les
#    fiches lues (Provence Méditerranée : environ 80 min), sans rien écrire dans la base.
# 2. Rédaction par Haiku 5.5 via claude -p (collecte/claude-isole.sh : ni clé d'API ni secret de la base dans
#    l'environnement du modèle), contrôle de chaque phrase, mémo dans travail/var-phrases-memo.json.
#    Ajouter --base-ecrire pour écrire les phrases dans la base (migration 054 appliquée, ROLE_COLLECTE_MDP et
#    DATABASE_* dans l'environnement, ESPACE=var), ou --sortie f --n 10 pour un essai qui n'écrit qu'un rapport.
set -euo pipefail
cd "$(dirname "$0")/.."
export BUDGET_IA=off
unset ANTHROPIC_API_KEY
export ESPACE=var
if ! claude auth status 2>/dev/null | grep -q '"authMethod": *"claude.ai"'; then
  echo "claude n'est pas connecté au forfait Max (claude auth status) : arrêt, rien ne passe par l'API." >&2
  exit 1
fi
f="${1:-travail/var-max.json}"
shift || true
mkdir -p travail
if [ ! -f "$f" ]; then
  python collecte/var_collecte.py "$f" --cache travail/var-max-pages.json --cache-fiches travail/var-max-fiches.json
fi
npx tsx collecte/var-phrases.ts "$f" --moteur max --memo travail/var-phrases-memo.json "$@"
