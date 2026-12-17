import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough, Writable } from 'node:stream';
import { spawnSync } from 'node:child_process';

async function boundary({mode='editor', stopResult={ok:true,cleanup:{released_only:true}}, exitOnStop=true, timeoutMs=15000}={}) {
  const { openOwner } = await import('./native_window_owner.mjs');
  const child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
  const requests = [];
  child.stdin = new Writable({ write(chunk, encoding, callback) {
    const request = JSON.parse(chunk); requests.push(request);
    queueMicrotask(() => {
      child.stdout.write(JSON.stringify(request.op === 'close' ? {ok:false,error:'foreign HWND rejected'} : stopResult)+'\n');
      if (request.op === 'stop' && exitOnStop) queueMicrotask(() => {child.emit('exit', 0, null);child.emit('close', 0, null);});
    }); callback();
  }});
  const opening = openOwner(mode, '123', {timeoutMs,spawnImpl: () => {
    queueMicrotask(() => child.stdout.write('{"ready":true,"root":[10,100,"app.exe"]}\n'));
    return child;
  }});
  return {owner: await opening, child, requests};
}
// All faults exercise the real openOwner boundary; only the spawned process is inert.
async function stalledBroker({ready=false, reply, killResult=true, exitAfterKill=true, exitOnEof=false}={}) {
  const {openOwner}=await import('./native_window_owner.mjs');
  const child=new EventEmitter(), events=[];
  child.stdout=new PassThrough(); child.stderr=new PassThrough();
  const exit=()=>{events.push('exit');child.emit('exit',1,null);events.push('close');child.emit('close',1,null);};
  child.stdin=new Writable({write(chunk,encoding,done){
    events.push(JSON.parse(chunk).op);
    if(reply) queueMicrotask(()=>child.stdout.write(reply+'\n'));
    done();
  },final(done){events.push('eof');if(exitOnEof)setTimeout(exit,2);done();}});
  child.kill=function(signal){
    assert.equal(this,child);assert.equal(signal,'SIGKILL');events.push('kill');
    if(exitAfterKill)setTimeout(exit,5);
    return killResult;
  };
  child.unref=()=>events.push('unref');
  // Any accidental numeric-identity access is a test failure, not a cleanup fallback.
  Object.defineProperty(child,'pid',{get(){throw new Error('PID access forbidden');}});
  const opening=openOwner('launch','inert.exe',{timeoutMs:15,spawnImpl:()=>{
    if(ready)queueMicrotask(()=>child.stdout.write('{"ready":true,"root":[10,"100","app.exe"]}\n'));
    return child;
  }});
  return {child,events,opening};
}
function released(child) {
  for(const pipe of [child.stdin,child.stdout,child.stderr])assert.equal(pipe.destroyed,true);
  for(const event of ['exit','close','error'])assert.equal(child.listenerCount(event),0);
  assert.equal(child.stdout.listenerCount('data'),0);
  assert.equal(child.stderr.listenerCount('data'),0);
}
test('missing ready waits for EOF grace, original-handle escalation and broker reap', async () => {
  const {child,events,opening}=await stalledBroker();
  await assert.rejects(opening,/response timeout/);
  assert.deepEqual(events,['eof','kill','exit','close']);
  released(child);
});
test('stop without reply waits for escalation and reap without inventing cleanup proof', async () => {
  const {child,events,opening}=await stalledBroker({ready:true});
  const owner=await opening;
  await assert.rejects(owner.stop(),/response timeout/);
  assert.deepEqual(events,['stop','eof','kill','exit','close']);
  assert.deepEqual(owner.evidence,[]); released(child);
});
test('ack with complete app proof but no exit remains failed after broker escalation', async () => {
  const reply=JSON.stringify({ok:true,cleanup:{app_exit_verified:true,owned_processes_exit_verified:true,job_empty_verified:true}});
  const {child,events,opening}=await stalledBroker({ready:true,reply});
  const owner=await opening;
  await assert.rejects(owner.stop(),/exit timeout.*unproven/);
  assert.deepEqual(events,['stop','eof','kill','exit','close']); released(child);
});
for (const reply of ['not json','null','[]']) test(`malformed stream ${reply} shuts down and reaps before rejecting`, async () => {
  const {child,events,opening}=await stalledBroker({ready:true,reply});
  const owner=await opening;
  await assert.rejects(owner.key('Editor',9),/JSON|Unexpected|malformed/);
  assert.deepEqual(events,['key','eof','kill','exit','close']);
  await assert.rejects(owner.stop(),/JSON|Unexpected|malformed/); released(child);
});
test('EOF cooperative exit needs no escalation and retains initial timeout', async () => {
  const {child,events,opening}=await stalledBroker({exitOnEof:true});
  await assert.rejects(opening,/response timeout/);
  assert.deepEqual(events,['eof','exit','close']); released(child);
});
test('kill refused with living broker stays visible, frees pipes and unreferences process', async () => {
  const {child,events,opening}=await stalledBroker({killResult:false,exitAfterKill:false});
  await assert.rejects(opening,/response timeout.*kill refused.*exit unproven/);
  assert.deepEqual(events,['eof','kill','unref']); released(child);
});
test('kill accepted without exit is not reaping evidence', async () => {
  const {child,events,opening}=await stalledBroker({exitAfterKill:false});
  await assert.rejects(opening,/response timeout.*exit unproven/);
  assert.deepEqual(events,['eof','kill','unref']); released(child);
});
test('malformed output after stop ack cannot become green on later normal exit', async () => {
  const proof={app_exit_verified:true,owned_processes_exit_verified:true,job_empty_verified:true};
  const {child,opening}=await stalledBroker({ready:true,reply:JSON.stringify({ok:true,cleanup:proof})+'\nnot json'});
  child.stdin.once('finish',()=>queueMicrotask(()=>{child.emit('exit',0,null);child.emit('close',0,null);}));
  const owner=await opening;
  await assert.rejects(owner.stop(),/JSON|Unexpected/); released(child);
});
test('kill error event preserves initial failure rather than treating error as exit', async () => {
  const {child,events,opening}=await stalledBroker();
  child.kill=function(){events.push('kill');this.emit('error',new Error('EPERM broker'));return false;};
  await assert.rejects(opening,/response timeout.*kill refused.*exit unproven/);
  assert.deepEqual(events,['eof','kill','unref']); released(child);
});
test('unsolicited malformed output triggers shutdown without a pending request', async () => {
  const {child,events,opening}=await stalledBroker({ready:true});
  const owner=await opening;
  child.stdout.write('not json\n');
  await assert.rejects(owner.stop(),/JSON|Unexpected/);
  assert.deepEqual(events,['eof','kill','exit','close']); released(child);
});
test('observed exit without pipe close never escalates against a stale identity', async () => {
  const {child,events,opening}=await stalledBroker();
  child.stdin.once('finish',()=>{events.push('exit');child.emit('exit',1,null);});
  await assert.rejects(opening,/response timeout.*exit timeout/);
  assert.deepEqual(events,['eof','exit']); released(child);
});
test('kill refusal cannot hang Node; fault timers and listeners are reclaimed', () => {
  // Isolated Node only, never the Python broker or application. The interval
  // models a live referenced process handle and really keeps this Node alive
  // unless shutdown calls unref. The outer deadline detects resource leaks.
  const fixture=stalledBroker.toString().replace("'./native_window_owner.mjs'",JSON.stringify(new URL('./native_window_owner.mjs',import.meta.url).href));
  const script=`
    import assert from 'node:assert/strict';
    import {EventEmitter} from 'node:events';
    import {PassThrough,Writable} from 'node:stream';
    const active=new Set(), originalSet=globalThis.setTimeout, originalClear=globalThis.clearTimeout;
    globalThis.setTimeout=(fn,ms,...args)=>{
      let timer=originalSet(()=>{active.delete(timer);fn(...args);},ms);active.add(timer);return timer;
    };
    globalThis.clearTimeout=timer=>{active.delete(timer);originalClear(timer);};
    const stalledBroker=${fixture};
    const released=${released.toString()};
    const {child,events,opening}=await stalledBroker({killResult:false,exitAfterKill:false});
    const reference=setInterval(()=>{},1000);
    child.unref=()=>{events.push('unref');reference.unref();};
    let eofAt,killAt;
    child.stdin.once('finish',()=>{eofAt=performance.now();});
    const kill=child.kill;
    child.kill=function(signal){killAt=performance.now();return kill.call(this,signal);};
    await assert.rejects(opening,/response timeout.*kill refused.*exit unproven/);
    assert.ok(killAt-eofAt>=10,'EOF must have a real grace period before escalation');
    assert.deepEqual(events,['eof','kill','unref']);released(child);
    assert.equal(active.size,0,'no response/grace/reap timers remain');
    console.log('bounded refusal verified');
  `;
  const result=spawnSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8',timeout:2000,windowsHide:true});
  assert.equal(result.error,undefined,result.error?.message);
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/bounded refusal verified/);
});
test('stdout transport error preserves its cause and completes bounded reap', async () => {
  const {child,events,opening}=await stalledBroker({ready:true});
  const owner=await opening;
  const operation=owner.key('Editor',9);
  child.stdout.emit('error',new Error('broken broker stdout'));
  await assert.rejects(operation,/broken broker stdout/);
  assert.deepEqual(events,['key','eof','kill','exit','close']); released(child);
});
test('broker rejection remains visible; stop releases without PID taskkill', async () => {
  const {owner, requests} = await boundary();
  await assert.rejects(owner.closeWindow('Settings'), /foreign HWND rejected/);
  await owner.stop();
  assert.deepEqual(requests, [{op:'close',title:'Settings'}, {op:'stop'}]);
});
test('broker exit invalidates retained pid rather than sending another request', async () => {
  const {owner, child, requests} = await boundary();
  child.stderr.write('identity probe failed'); child.emit('exit', 7, null);child.emit('close', 7, null);
  await assert.rejects(owner.key('Editor', 9), /identity probe failed/);
  await assert.rejects(owner.stop(), /7/);
  assert.deepEqual(requests, []);
});
test('launch cleanup requires exit attestation for app and every job descendant', async () => {
  const proof={app_exit_verified:true,owned_processes_exit_verified:true,job_empty_verified:true};
  const good=await boundary({mode:'launch',stopResult:{ok:true,cleanup:proof}});
  assert.deepEqual(await good.owner.stop(),proof);
  const missing=await boundary({mode:'launch',stopResult:{ok:true}});
  await assert.rejects(missing.owner.stop(),/exit unproven/);
  const refused=await boundary({mode:'launch',stopResult:{ok:false,error:'kill refused'}});
  await assert.rejects(refused.owner.stop(),/kill refused/);
});
test('acknowledgment without broker exit times out as unproven', async () => {
  const {owner}=await boundary({exitOnStop:false,timeoutMs:10});
  await assert.rejects(owner.stop(),/exit.*timeout/);
});
test('spawn error stays visible without a PID cleanup fallback', async () => {
  const {openOwner}=await import('./native_window_owner.mjs');
  await assert.rejects(openOwner('launch','missing.exe',{timeoutMs:10,spawnImpl:()=>{
    const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.stdin=new PassThrough();
    queueMicrotask(()=>child.emit('error',new Error('launch error')));return child;
  }}),/launch error/);
});
test('closed debug endpoint must be proved, not timeout or surviving listener', async () => {
  const { assertEndpointClosed } = await import('./native_window_owner.mjs');
  const connectImpl = outcome => () => {
    const socket = new EventEmitter(); socket.destroy = () => {}; socket.setTimeout = () => {};
    queueMicrotask(() => outcome === 'refused' ? socket.emit('error', Object.assign(new Error('refused'),{code:'ECONNREFUSED'})) : socket.emit(outcome));
    return socket;
  };
  await assertEndpointClosed(123, {connectImpl:connectImpl('refused')});
  await assert.rejects(assertEndpointClosed(123,{connectImpl:connectImpl('connect')}), /still listening/);
  await assert.rejects(assertEndpointClosed(123,{connectImpl:connectImpl('timeout')}), /unproven/);
});
