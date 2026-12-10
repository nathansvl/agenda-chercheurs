#!/usr/bin/env bash
# Jugement de pertinence du Var sur le forfait Max de Nathan (10/12/2026), en session, 0 $ d'API.
#   bash collecte/var-juger-max.sh [options de var-juger.ts]
# Lit les sorties dans l'instantané local du Var (instantane/agenda-var.bin.gz ; le refaire d'abord avec
# ESPACE=var npx tsx collecte/instantane.ts si besoin), fait juger les paires (intérêt, sortie) présélectionnées par
# Haiku 5.5 via claude -p (collecte/claude-isole.sh : ni clé d'API ni secret de la base dans l'environnement du modèle),
# et garde tout dans travail/var-jugements-memo.json (reprenable : une paire jugée au même texte ne repart pas).
# Ajouter --base-ecrire pour écrire aussi dans app.jugements_var (migration 055 appliquée, ROLE_COLLECTE_MDP et
# DATABASE_* dans l'environnement), ou --interets "mer;sport" --n 3 pour un essai.
set -euo pipefail
cd "$(dirname "$0")/.."
export BUDGET_IA=off
unset ANTHROPIC_API_KEY
export ESPACE=var
if ! claude auth status 2>/dev/null | grep -q '"authMethod": *"claude.ai"'; then
  echo "claude n'est pas connecté au forfait Max (claude auth status) : arrêt, rien ne passe par l'API." >&2
  exit 1
fi
npx tsx collecte/var-juger.ts --max --memo travail/var-jugements-memo.json "$@"
