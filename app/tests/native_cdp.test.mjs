import test from 'node:test';
import assert from 'node:assert/strict';
import { connect } from './native_cdp.mjs';
import { getEventListeners } from 'node:events';

// No network: only the WebSocket boundary and timeout scheduler are replaced.
// Events and promise continuations still run on Node's actual event loop.
const tick = () => new Promise(resolve => setImmediate(resolve));
async function boundary(run) {
  const original = { WebSocket: globalThis.WebSocket, setTimeout, clearTimeout };
  const timers = new Map();
  let next = 0;
  class Socket extends EventTarget {
    static instances = [];
    readyState = 0;
    sent = [];
    closes = 0;
    constructor() { super(); Socket.instances.push(this); }
    emit(type, data) {
      if (type === 'open') this.readyState = 1;
      if (type === 'close') this.readyState = 3;
      const event = new Event(type);
      if (data !== undefined) event.data = JSON.stringify(data);
      this.dispatchEvent(event);
    }
    send(value) { if (this.sendError) throw new Error('send failed'); this.sent.push(JSON.parse(value)); }
    close() { this.closes++; this.readyState = 2; setImmediate(() => this.emit('close')); }
  }
  globalThis.WebSocket = Socket;
  globalThis.setTimeout = (fn, ms) => { const id = ++next; timers.set(id, { fn, ms }); return id; };
  globalThis.clearTimeout = id => timers.delete(id);
  const fire = ms => {
    for (const [id, timer] of [...timers]) if (timer.ms === ms) { timers.delete(id); timer.fn(); }
  };
  try {
    await run({ Socket, timers, fire, async opened() {
      const promise = connect({ webSocketDebuggerUrl: 'ws://unused.invalid' });
      const ws = Socket.instances.at(-1);
      setImmediate(() => ws.emit('open'));
      return { client: await promise, ws };
    } });
    await tick();
    assert.equal(timers.size, 0, 'all timeout handles are cleared');
    for (const ws of Socket.instances) {
      assert.equal(ws.readyState, 3, 'no socket left open or connecting');
      for (const type of ['open', 'message', 'error', 'close']) {
        assert.equal(getEventListeners(ws, type).length, 0, `no orphan ${type} listener`);
      }
    }
  } finally { Object.assign(globalThis, original); }
}

test('call/evaluate preserve response, error and timeout behavior', () => boundary(async ({ opened, timers, fire }) => {
  const { client, ws } = await opened();
  const reply = (request, body) => setImmediate(() => ws.emit('message', { id: request.id, ...body }));
  const value = client.evaluate('1 + 1');
  assert.deepEqual(ws.sent.at(-1), { id: 1, method: 'Runtime.evaluate', params: { expression: '1 + 1', returnByValue: true, awaitPromise: true } });
  reply(ws.sent.at(-1), { result: { result: { value: 2 } } });
  assert.equal(await value, 2);
  assert.equal(timers.size, 0);
  const protocolError = assert.rejects(client.call('bad'), /protocol failure/);
  reply(ws.sent.at(-1), { error: { message: 'protocol failure' } });
  await protocolError;
  const scriptError = assert.rejects(client.evaluate('throw 0'), /script failure/);
  reply(ws.sent.at(-1), { result: { exceptionDetails: { text: 'script failure' } } });
  await scriptError;
  const timeout = assert.rejects(client.call('slow'), /CDP timeout: slow/);
  fire(10000);
  await timeout;
  assert.equal(timers.size, 0);
  // Late responses must not revive timed-out requests.
  ws.emit('message', { id: ws.sent.at(-1).id, result: {} });
  client.close();
  await tick();
  assert.equal(timers.size, 0);
}));

for (const reason of ['remote', 'local', 'error']) {
  test(`${reason} termination rejects all pending and refuses later calls`, () => boundary(async ({ opened, timers, fire }) => {
    const { client, ws } = await opened();
    const errors = [];
    const requests = ['A', 'B'].map(method => client.call(method).catch(error => errors.push(error)));
    assert.equal(timers.size, 2);
    setImmediate(() => reason === 'local' ? client.close() : ws.emit(reason === 'remote' ? 'close' : 'error'));
    await tick();
    assert.equal(errors.length, 2, 'reject all requests without waiting for request timeout');
    await Promise.all(requests);
    assert.equal(timers.size, 0);
    let later;
    client.call('C').catch(error => { later = error; });
    await tick();
    assert.ok(later instanceof Error, 'post-close call must reject immediately');
    assert.equal(ws.sent.length, 2, 'post-close must not send');
    assert.equal(timers.size, 0);
    client.close(); client.close();
    assert.equal(ws.closes, reason === 'remote' ? 0 : 1, 'close is idempotent');
    fire(10000);
  }));
}

test('send failure clears its request timer', () => boundary(async ({ opened, timers }) => {
  const { client, ws } = await opened();
  ws.sendError = true;
  await assert.rejects(client.call('broken'), /send failed/);
  assert.equal(timers.size, 0);
  client.close();
}));

for (const reason of ['error', 'timeout', 'close']) {
  test(`opening ${reason} closes socket and clears timers`, () => boundary(async ({ Socket, timers, fire }) => {
    let error;
    const pending = connect({ webSocketDebuggerUrl: 'ws://unused.invalid' }).catch(e => { error = e; });
    const ws = Socket.instances.at(-1);
    setImmediate(() => reason === 'timeout' ? fire(5000) : ws.emit(reason));
    await tick();
    assert.ok(error instanceof Error, 'opening must reject immediately');
    await pending;
    assert.equal(ws.closes, reason === 'close' ? 0 : 1, 'failed opening must dispose socket');
    assert.equal(timers.size, 0, 'no orphan opening timer');
    await tick();
  }));
}
