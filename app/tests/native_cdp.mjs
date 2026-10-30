// Local, explicitly debug-enabled test WebViews only; no browser profile access.
export async function targets(port) {
  const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(3000) });
  return response.json();
}
export async function connect(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      ws.removeEventListener('open', opened);
      ws.removeEventListener('error', failed);
      ws.removeEventListener('close', closed);
    };
    const opened = () => { cleanup(); resolve(); };
    const fail = (message, dispose = true) => {
      cleanup();
      if (dispose) ws.close();
      reject(new Error(message));
    };
    const failed = () => fail('CDP connection failed');
    const closed = () => fail('CDP connection closed', false);
    const timer = setTimeout(() => fail('CDP connection timeout'), 5000);
    ws.addEventListener('open', opened);
    ws.addEventListener('error', failed);
    ws.addEventListener('close', closed);
  });
  let id = 0;
  let closed = false;
  const pending = new Map();
  const onMessage = event => {
    const message = JSON.parse(String(event.data));
    const request = pending.get(message.id);
    if (request) {
      pending.delete(message.id);
      clearTimeout(request.timer);
      if (message.error) request.reject(new Error(JSON.stringify(message.error)));
      else request.resolve(message.result);
    }
  };
  function terminate(dispose = true) {
    if (closed) return;
    closed = true;
    ws.removeEventListener('message', onMessage);
    ws.removeEventListener('close', onClose);
    ws.removeEventListener('error', onError);
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(new Error('CDP connection closed'));
    }
    pending.clear();
    if (dispose) ws.close();
  }
  const onClose = () => terminate(false);
  const onError = () => terminate();
  ws.addEventListener('message', onMessage);
  ws.addEventListener('close', onClose);
  ws.addEventListener('error', onError);
  function call(method, params = {}) {
    return new Promise((resolve, reject) => {
      if (closed || ws.readyState !== 1) {
        reject(new Error('CDP connection closed'));
        return;
      }
      const request = ++id;
      const timer = setTimeout(() => { pending.delete(request); reject(new Error(`CDP timeout: ${method}`)); }, 10000);
      pending.set(request, { timer, resolve, reject });
      try { ws.send(JSON.stringify({ id: request, method, params })); }
      catch (error) {
        pending.delete(request);
        clearTimeout(timer);
        reject(error);
      }
    });
  }
  return { call, close: () => terminate(), async evaluate(expression) {
    const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result?.value;
  } };
}
