import WebSocket from 'file:///C:/Users/<utilisateur>/AppData/Local/hermes/hermes-agent/node_modules/ws/wrapper.mjs';
import fs from 'node:fs';
const ws = new WebSocket('ws://127.0.0.1:57467/api/ws');
const sid = 'e30a77b8';
let id = 0;
const pending = new Map();
ws.on('message', raw => { for (const line of raw.toString().split('\n').filter(Boolean)) { const data = JSON.parse(line); if (pending.has(data.id)) { pending.get(data.id)(data); pending.delete(data.id); } } });
function rpc(method, params) { return new Promise(resolve => { const key = ++id; pending.set(key, resolve); ws.send(JSON.stringify({jsonrpc:'2.0',id:key,method,params})); }); }
const timer = setTimeout(() => { console.error('RPC timeout'); ws.terminate(); process.exitCode = 1; }, 20000);
ws.on('error', error => { console.error(error.message); clearTimeout(timer); process.exitCode = 1; });
ws.on('open', async () => {
 try {
  const before = await rpc('session.control.read', {session_id:sid});
  console.log('BEFORE', JSON.stringify(before));
  if (before.error) throw new Error('Session read rejected');
  if (process.argv.includes('--set')) {
   const goal = 'Livrer PromptShot V3 : captures flottantes et capture défilante verticale puis horizontale. Exécuter le mandat app/GOAL_V3.md dans C:/Users/<utilisateur>/Documents/PromptShot.\nverify: Candidat Windows identifié par chemin et SHA256 ; tests ciblés, build et parcours natifs réellement exécutés, rapport RAPPORT_V3.md avec preuves et limites puis validation finale I0I0III0I. Aucun inventaire ou rapport préparatoire ne vaut livraison.\nconstraints: Respecter intégralement app/GOAL_V3.md ; Astra uniquement orchestration. Sous-agents gpt-6.1-sol openai-codex : low inventaire, medium réalisation, high seulement difficulté démontrée. Décisions mesurées et tracées, missions courtes, deux agents par défaut. Distinguer produit, Windows/cible, banc et non vérifié. Pas de surprotection bloquant sans risque utilisateur. Préserver données et changements V1/V2 ; réserves acceptées non rouvertes sans dépendance directe.\nboundaries: Dossier mère PromptShot ; stack et design existants ; 100 % local ; pas de cloud/vidéo/V4, commit/push, remplacement application personnelle ou modification système.\nstop when: Arbitrage métier indispensable ou autorisation sensible manquante ; sinon avancer sur les tranches indépendantes. Après rapport final demander validation I0I0III0I.';
   const result = await rpc('command.dispatch', {session_id:sid,name:'goal',arg:goal});
   console.log('SET', JSON.stringify(result));
   if(result.error) throw new Error('Goal rejected');
   const after = await rpc('session.control.read',{session_id:sid});
   console.log('AFTER',JSON.stringify(after));
   fs.writeFileSync('C:/Users/<utilisateur>/Documents/PromptShot/app/V3_GOAL_SESSION_RECEIPT.json',JSON.stringify(after,null,2));
  }
 } catch (e) { console.error(e.message); process.exitCode=1; }
 finally {clearTimeout(timer);ws.close();}
});
