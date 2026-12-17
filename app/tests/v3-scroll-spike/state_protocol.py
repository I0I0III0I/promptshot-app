"""S00-only immutable state snapshots; no reader opens the writer's temporary file."""
import json
import time

def publish_state(out, data, sequence):
    final = out / f'state-{sequence:06d}.json'
    temporary = out / f'state-{sequence:06d}.tmp'
    with temporary.open('x', encoding='utf-8') as stream:
        json.dump(data, stream)
    # Unique destination: no replacement of a file concurrently opened by a reader.
    temporary.rename(final)
    return final

def read_state(out, observations=None, timeout=1.0):
    deadline = time.perf_counter() + timeout
    attempts = 0
    while True:
        try:
            paths = sorted(out.glob('state-*.json'))
            if not paths:
                raise FileNotFoundError('no completed state snapshot')
            result = json.loads(paths[-1].read_text(encoding='utf-8'))
            if attempts and observations is not None:
                observations.append({'event':'state_available', 'retries':attempts})
            return result
        except (FileNotFoundError, PermissionError) as error:
            attempts += 1
            if observations is not None:
                observations.append({'event':'state_unavailable', 'attempt':attempts, 'error':repr(error)})
            if time.perf_counter() >= deadline:
                raise TimeoutError(f'state unavailable after {attempts} attempts: {error!r}') from error
            time.sleep(.01)

def close_popen(process):
    # Populate returncode while the original CreateProcess HANDLE is still valid.
    code = process.wait(timeout=3)
    assert process.poll() == code
    process._handle.Close()
    # __del__ must now use cached returncode, never the closed HANDLE.
    return code
