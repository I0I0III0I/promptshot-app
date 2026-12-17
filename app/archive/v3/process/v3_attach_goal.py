"""Attach the authorized V3 goal using Hermes' local session API."""
import json
import os
import sys
from dataclasses import asdict
from pathlib import Path
sys.path.insert(0, 'C:/Users/<utilisateur>/AppData/Local/hermes/hermes-agent')
from hermes_cli.goals import GoalManager, load_goal
from hermes_cli.goal_command import dispatch_goal_command

root = Path('C:/Users/<utilisateur>/Documents/PromptShot')
sid = os.environ['HERMES_SESSION_ID']
assert sid == '20261103_215015_01b880', 'Unexpected conversation: refuse to change another goal'
text = (root / 'app/GOAL_V3.md').read_text(encoding='utf-8')
argument = (
    'Livrer PromptShot V3 — captures flottantes, capture défilante verticale puis horizontale. '
    'Mandat intégral à suivre : app/GOAL_V3.md.\n'
    'verify: Candidat Windows exécutable identifié chemin/SHA256 ; tests, build et parcours natifs exécutés ; '
    'RAPPORT_V3.md avec preuves, limites et validation finale de I0I0III0I. Inventaires et plans ne valent pas livraison.\n'
    'constraints: Astra uniquement orchestration ; sous-agents gpt-6.1-sol openai-codex, effort low/medium et high seulement justifié. '
    'Décisions mesurées, missions courtes, deux agents par défaut. Préserver V1/V2 et leurs réserves acceptées, changements et données. '
    'Distinguer défaut produit, limitation Windows/cible, panne de banc, non vérifié. Pas de barrières sans risque concret. '
    'Respecter toutes les contraintes du mandat ci-dessous.\n'
    'boundaries: Dossier mère PromptShot, stack et design existants, local uniquement ; pas de commit/push, installation ou remplacement personnel sans autorisation.\n'
    'stop when: Arbitrage métier indispensable ou autorisation sensible manquante ; avancer sur les tranches indépendantes. '
    'Demander validation I0I0III0I à la livraison, aucune V4 automatique.\n\n' + text
)
manager = GoalManager(sid, default_max_turns=20)
result = dispatch_goal_command(manager, argument, authorize_gate=lambda: 'No gate changes authorized by this script')
if result.error:
    raise RuntimeError(result.output)
state = load_goal(sid)
assert state and state.status == 'active' and 'PromptShot V3' in state.goal
receipt = {'session_id': sid, 'mechanism':'Hermes GoalManager + shared dispatch_goal_command', 'state':asdict(state)}
(root / 'app/V3_GOAL_SESSION_RECEIPT.json').write_text(json.dumps(receipt,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({'session_id':sid,'status':state.status,'max_turns':state.max_turns,'contract':asdict(state.contract),'receipt':'app/V3_GOAL_SESSION_RECEIPT.json'},ensure_ascii=False))
