// Inert on import. The broker owns original process HANDLEs, never taskkill(child.pid).
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { createConnection } from 'node:net';

export function assertEndpointClosed(port, {connectImpl = createConnection} = {}) {
  return new Promise((resolve, reject) => {
    const socket = connectImpl({host:'127.0.0.1',port});
    const finish = error => {socket.destroy();error ? reject(error) : resolve();};
    socket.on('connect', () => finish(new Error('owned debug endpoint still listening')));
    socket.on('timeout', () => finish(new Error('debug endpoint closure unproven: timeout')));
    socket.on('error', error => finish(error.code === 'ECONNREFUSED' ? null : error));
    socket.setTimeout(2000);
  });
}

export async function openOwner(mode, value, {env = process.env, spawnImpl = spawn, timeoutMs = 15000} = {}) {
  // Interpréteur : PROMPTSHOT_TEST_PYTHON, sinon PYTHON, sinon le python du PATH.
  const python = env.PROMPTSHOT_TEST_PYTHON ?? env.PYTHON ?? 'python';
  const child = spawnImpl(python, ['-X', 'utf8', '-B', resolve(import.meta.dirname, 'native_window_owner.py'), mode, String(value)],
    {env, stdio:['pipe','pipe','pipe']});
  let failure, exited = false, closed = false, stderr = '', pending, shutdownPromise;
  const messages = [], evidence = [];
  let finish;
  const completion = new Promise(resolve => { finish = resolve; });
  function rejectPending(error) {
    if (pending) { const p = pending; pending = null; clearTimeout(p.timer); p.reject(error); }
  }
  function fail(error) {
    failure ??= error;
    rejectPending(failure);
    // Includes malformed unsolicited output while no operation awaits a reply.
    void shutdown();
  }
  const onStderr = data => { stderr += data.toString(); };
  child.stderr.on('data', onStderr);
  for (const pipe of [child.stdin,child.stdout,child.stderr]) pipe.on('error', fail);
  const lines = createInterface({input:child.stdout});
  const onLine = line => {
    if (failure || shutdownPromise) return;
    try {
      const message = JSON.parse(line);
      if (!message || typeof message !== 'object' || Array.isArray(message)) throw new Error('malformed ownership broker message');
      if (pending) { const p = pending; pending = null; clearTimeout(p.timer); p.resolve(message); }
      else messages.push(message);
    } catch (error) { fail(error); }
  };
  lines.on('line', onLine);
  lines.on('error', fail);
  const onExit = () => { exited = true; };
  const onClose = (code, signal) => {
    exited = closed = true;
    const error = new Error(`ownership broker exited code=${code} signal=${signal}: ${stderr}`);
    finish(code === 0 ? null : error);
    if (code !== 0 || pending) failure ??= error;
    rejectPending(failure ?? error);
  };
  child.on('error', fail);
  child.on('exit', onExit);
  child.on('close', onClose);
  async function waitForClose() {
    let timer;
    try {
      return await Promise.race([completion, new Promise(resolve => {
        timer = setTimeout(() => resolve(new Error('ownership broker exit timeout: cleanup unproven')), timeoutMs);
      })]);
    } finally { clearTimeout(timer); }
  }
  function shutdown() {
    if (shutdownPromise) return shutdownPromise;
    // Defer so synchronous stream errors cannot start a second shutdown.
    shutdownPromise = Promise.resolve().then(async () => {
      let error;
      try {
        try { child.stdin.end(); } catch (cause) { failure ??= cause; }
        error = await waitForClose();
        if (!closed) {
          error = new Error('ownership broker exit timeout: cleanup unproven');
          if (!exited) {
            try {
              // Windows: ChildProcess.kill -> ProcessWrap -> uv_process_kill uses
              // the original retained process HANDLE, not uv_kill/OpenProcess(pid).
              // Success is NOT exit evidence: wait for exit/close below.
              if (!child.kill('SIGKILL')) error.message += '; broker kill refused';
            } catch (cause) { error.message += `; broker kill failed: ${cause.message}`; }
          }
          await waitForClose();
          if (!exited) error.message += '; broker exit unproven (may still be alive)';
        }
        if (error && failure && failure !== error) failure.message += `; ${error.message}`;
        return failure ?? error;
      } finally {
        rejectPending(failure ?? error ?? new Error('ownership broker closed'));
        messages.length = 0;
        lines.off('line', onLine); lines.close(); lines.off('error', fail);
        child.stderr.off('data', onStderr);
        for (const pipe of [child.stdin,child.stdout,child.stderr]) {
          pipe.destroy(); pipe.off('error', fail);
        }
        child.off('exit', onExit); child.off('close', onClose); child.off('error', fail);
        // Public API cannot close a living ProcessWrap. unref releases only the
        // event-loop obligation, NOT native HANDLE/job custody on kill refusal.
        if (!exited) child.unref?.();
      }
    });
    return shutdownPromise;
  }
  function receive() {
    if (failure) return Promise.reject(failure);
    if (messages.length) return Promise.resolve(messages.shift());
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => fail(new Error(`ownership broker response timeout: ${stderr}`)), timeoutMs);
      pending = {resolve,reject,timer};
    });
  }
  async function request(message) {
    if (exited || failure || shutdownPromise) {
      if (shutdownPromise) await shutdownPromise;
      throw failure ?? new Error('ownership broker unavailable');
    }
    if (pending) throw new Error('concurrent ownership operation forbidden');
    const response = receive();
    try { child.stdin.write(JSON.stringify(message)+'\n', error => { if (error) fail(error); }); }
    catch (error) { fail(error); }
    let result;
    try { result = await response; }
    catch (error) { await shutdown(); throw error; }
    if (!result.ok) throw new Error(result.error ?? 'ownership operation failed');
    if (result.ownership) evidence.push(result.ownership);
    return result;
  }
  try {
    const ready = await receive();
    if (!ready.ready || !Array.isArray(ready.root)) throw new Error('ownership identity missing');
    return {
      identity: ready.root,
      evidence,
      closeWindow: title => request({op:'close',title}),
      key: (title,vk) => request({op:'key',title,vk}),
      async stop() {
        let proof, operationError;
        try {
          if (exited) throw failure ?? new Error('ownership broker exited without cleanup attestation');
          proof = (await request({op:'stop'})).cleanup;
        } catch (error) { operationError = error; }
        const error = await shutdown();
        if (operationError) throw operationError;
        if (error) throw error;
        if (!proof || (mode === 'launch' && (!proof.app_exit_verified || !proof.owned_processes_exit_verified || !proof.job_empty_verified)))
          throw new Error('owned app/descendants exit unproven');
        return proof;
      },
    };
  } catch (error) { failure ??= error; await shutdown(); throw error; }
}
