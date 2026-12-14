#!/usr/bin/env bash
# Lance claude dans un environnement minimal (30/11/2026, C1) : les agents qui lisent des pages web (adresses signalées par
# n'importe qui, résultats de recherche) ne voient plus le mot de passe de la base, son adresse, ni les autres secrets de
# la tâche. Une page piégée ne peut donc plus leur faire recopier ces secrets dans un fichier ou dans le journal public.
#   bash collecte/claude-isole.sh -p "consigne" --model ... (mêmes arguments que claude)
# Variables gardées :
#  - PATH, HOME, langue, terminal et dossier temporaire ;
#  - ANTHROPIC_API_KEY si elle est posée (tâches GitHub, sur l'API) ;
#  - sous Windows (passage local sur le forfait Max, sans clé : claude y lit sa connexion dans le profil de l'utilisateur),
#    USERPROFILE, APPDATA, LOCALAPPDATA, HOMEDRIVE, HOMEPATH et les variables système sans lesquelles node ne démarre pas
#    ou n'ouvre pas de connexion (SYSTEMROOT, WINDIR, COMSPEC, PATHEXT...) ;
#  - les réglages de claude lui-même (CLAUDE_CONFIG_DIR, CLAUDE_CODE_GIT_BASH_PATH) et d'un éventuel proxy.
# Tout le reste (DATABASE_*, ROLE_*_MDP, GMAIL_*, GITHUB_TOKEN...) disparaît.
garder=(PATH HOME USER LOGNAME LANG LC_ALL TERM TMPDIR TEMP TMP SHELL
  ANTHROPIC_API_KEY
  USERPROFILE APPDATA LOCALAPPDATA HOMEDRIVE HOMEPATH USERNAME USERDOMAIN COMPUTERNAME
  SYSTEMROOT SystemRoot SYSTEMDRIVE SystemDrive WINDIR windir COMSPEC ComSpec PATHEXT OS
  PROGRAMFILES ProgramFiles PROGRAMDATA ProgramData NUMBER_OF_PROCESSORS PROCESSOR_ARCHITECTURE
  MSYSTEM XDG_CONFIG_HOME CLAUDE_CONFIG_DIR CLAUDE_CODE_GIT_BASH_PATH
  HTTPS_PROXY HTTP_PROXY NO_PROXY https_proxy http_proxy no_proxy NODE_EXTRA_CA_CERTS)
env_min=()
for v in "${garder[@]}"; do
  [ -n "${!v+x}" ] && env_min+=("$v=${!v}")
done
# Et l'agent ne lit pas non plus l'environnement des autres processus par /proc (risque restant signalé à la correction de C1),
# ni le dossier .git du dépôt (SEC08, 14/12/2026 : jeton GitHub éventuel dans .git/config).
exec env -i "${env_min[@]}" claude --disallowedTools "Read(//proc/**)" "Read(//**/.git/**)" "$@"
