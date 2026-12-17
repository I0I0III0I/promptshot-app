#!/usr/bin/env bash
# Lance un banc sur plusieurs configurations d'écran, puis restaure la configuration d'origine
# (2 écrans à 150 %, portable sous le principal) et l'affiche.
#   bash tests/run_configs.sh <banc.py> <préfixe> [configs...]
# configs : dessous150 (défaut d'origine), gauche100 (portable à gauche à 100 %), un100, un150 (1 écran)
# Variables :
#   PYTHON      interpréteur (défaut : python du PATH)
#   DISPLAY_PY  outil de pilotage des écrans display.py. Il n'est plus dans le dépôt v3 :
#               l'extraire de la branche du prototype, par exemple
#               git show etape0-prototype:prototypes/etape0/test/display.py > tests/out/display.py
set -u
cd "$(dirname "$0")/.."
PY="${PYTHON:-python}"
D="${DISPLAY_PY:-tests/out/display.py}"
if [ ! -f "$D" ]; then
  echo "display.py introuvable ($D) : renseigner DISPLAY_PY (voir l'en-tête de ce script)." >&2
  exit 2
fi
S="import json,sys;[print(m['name'],m['x'],m['y'],m['w'],m['h'],m['scale_pct']) for m in json.load(sys.stdin)]"
BANC=$1; PFX=$2; shift 2
run() {
  sleep 3
  timeout 600 $PY -u "tests/$BANC" "$1" > "tests/out_$1.log" 2>&1
  echo "$1: $(tail -1 "tests/out_$1.log")"
  grep "^ÉCHEC" "tests/out_$1.log" | cut -c1-260
}
restore() {
  $PY $D extend >/dev/null; sleep 4
  $PY $D pos DISPLAY1 969 2160 >/dev/null; $PY $D scale DISPLAY1 150 >/dev/null; $PY $D scale DISPLAY2 150 >/dev/null; sleep 3
}
for c in "$@"; do
  case $c in
    dessous150) restore; run "${PFX}_2x_150-150_dessous" ;;
    gauche100) restore; $PY $D scale DISPLAY1 100 >/dev/null; $PY $D pos DISPLAY1 -1920 960 >/dev/null; sleep 3; run "${PFX}_2x_100-150_gauche" ;;
    un100) $PY $D only-external >/dev/null; sleep 5; $PY $D scale DISPLAY2 100 >/dev/null; sleep 3; run "${PFX}_1x_100" ;;
    un150) $PY $D only-external >/dev/null; sleep 5; $PY $D scale DISPLAY2 150 >/dev/null; sleep 3; run "${PFX}_1x_150" ;;
  esac
done
restore
echo "--- configuration restaurée :"
$PY $D status | $PY -c "$S"
