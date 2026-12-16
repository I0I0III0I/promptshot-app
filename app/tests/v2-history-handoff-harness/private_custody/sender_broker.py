"""UI27 private sender-only custody. No GUI, snapshot or PID rediscovery.

Not a replacement for the shared interactive owner. Retain pre-identity resources
in this frame, including when Owner construction/imports/ready publication fail.
"""
import json
import os
from pathlib import Path
import subprocess
import sys
import base_owner as B

# Strong references for genuinely failed closes; never call those resources closed.
UNRELEASED = []


def run(api, command, publish, *, prepare=lambda: None,
        ready=lambda receipt: None, popen=subprocess.Popen):
    job = process = owner = None
    operation_error = None
    errors = []
    receipt = {'schema': 'UI27.sender-cleanup.v1', 'root': None,
               'identity_source': 'original HANDLE before Resume',
               'job_empty_verified': False, 'retained_handles_exited': False,
               'handles_closed': False, 'cleanup_ok': False,
               'operation_error': None, 'cleanup_errors': errors}
    def attempt(stage, action):
        try:
            action()
            return True
        except BaseException as error:
            errors.append({'stage': stage, 'error': repr(error)})
            return False
    try:
        job = api.create_job()
        process = popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL, creationflags=0x4)
        # The process reference exists BEFORE identity can raise.
        owner = B.Owner(api, process._handle)
        receipt['root'] = B.wire_identity(owner.initial_identity)
        api.assign_job(job, process._handle)
        owner.job = job
        api.resume(process._handle)
        prepare()
        ready(B.ready_receipt(owner))
        api.wait_dead(process._handle)  # original HANDLE, no post-exit image query
    except BaseException as error:
        operation_error = error
        receipt['operation_error'] = repr(error)
    finally:
        # Independent steps must still run after a prior failure. Job alone may
        # not contain the suspended process if assignment/identity failed.
        if job is not None:
            attempt('stop_job', lambda: api.stop_job(job))
            def check_empty():
                if api.job_active(job) != 0: raise RuntimeError('Job not empty')
            receipt['job_empty_verified'] = attempt('job_empty', check_empty)
        if process is not None:
            handle = process._handle
            # A process not yet assigned must be stopped via its original HANDLE.
            if owner is None or owner.job is None:
                attempt('stop_unassigned', lambda: api.terminate(handle) if api.alive(handle) else None)
            dead = attempt('wait_original_handle', lambda: api.wait_dead(handle))
            waited = attempt('popen_wait', lambda: process.wait(timeout=10))
            receipt['retained_handles_exited'] = dead and waited
            closed = attempt('close_original_handle', handle.Close)
            if not closed: UNRELEASED.append(process)
        else:
            closed = True
            receipt['retained_handles_exited'] = True  # none created
        if job is not None:
            job_closed = attempt('close_job', lambda: api.close(job))
            if not job_closed: UNRELEASED.append((api, job))
        else:
            job_closed = True
        still_owned = list(getattr(api, 'owned', ()))
        if still_owned:
            UNRELEASED.append(api)
            errors.append({'stage': 'retained_api_handles', 'error': repr(still_owned)})
        receipt['handles_closed'] = closed and job_closed and not still_owned
        receipt['cleanup_ok'] = (receipt['job_empty_verified'] and
                                 receipt['retained_handles_exited'] and
                                 receipt['handles_closed'] and not errors)
        # Exactly one final receipt attempt, after all cleanup, even on failure.
        publication_error = None
        try:
            publish(receipt)
        except BaseException as error:
            publication_error = error
        if operation_error is not None:
            for detail in errors: operation_error.add_note(str(detail))
            if publication_error is not None:
                operation_error.add_note('cleanup publication failed: ' + repr(publication_error))
            raise operation_error
        if publication_error is not None: raise publication_error
        if errors: raise RuntimeError('cleanup incomplete: ' + repr(errors))
    return receipt


def publish_file(path, receipt):
    """Exclusive durable bytes + exact readback; no claim on failed publication."""
    data = (json.dumps(receipt, indent=2) + '\n').encode('utf-8')
    with Path(path).open('xb') as stream:
        stream.write(data)
        stream.flush()
        os.fsync(stream.fileno())
    if Path(path).read_bytes() != data:
        raise RuntimeError('cleanup receipt exact-byte readback mismatch')


def main():
    # SYNTH-only CLI: never accepts an arbitrary executable or PromptShot args.
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument('--receipt', required=True)
    parser.add_argument('--fault', choices=['none', 'prepare', 'ready', 'identity', 'publication'], default='none')
    args = parser.parse_args()
    api = B.Win32()
    if args.fault == 'identity':
        def identity_fail(handle): raise OSError('injected identity failure')
        api.identity = identity_fail
    def prepare():
        # Force the sender to exit before ready, without imports touching GUI.
        if args.fault == 'prepare': raise ImportError('injected prepare import failure')
        api.wait_dead(current[0])
    current = []
    original_resume = api.resume
    def resume(handle):
        current.append(handle)
        original_resume(handle)
    api.resume = resume
    def ready(receipt):
        if args.fault == 'ready': raise BrokenPipeError('injected ready publication failure')
        print(json.dumps(receipt), flush=True)
    def publish(receipt):
        if args.fault == 'publication': raise OSError('injected cleanup publication failure')
        publish_file(args.receipt, receipt)
    run(api, [sys.executable, '-I', '-S', '-c', 'pass # SYNTH ephemeral sender'],
        publish, prepare=prepare, ready=ready)


def run_owned_inert(api, command, publish, *, env, inherited_handles,
                    before_resume, after_resume, timeout_s=15.0, popen=None):
    """Private extension: exact original HANDLE + verified Job before binding.

    Native adapter accepts ONLY its pinned private inert fixture. No app path.
    Publication runs after independently attempted cleanup, including failures.
    """
    import time
    from types import SimpleNamespace
    job = process = None
    error = None
    errors = []
    r = dict(schema='private.inert-custody.v1', native_authorized=False,
             generation=env.get('GENERATION'), original_handle_wait=False,
             job_assigned_before_resume=False, job_active=None, exit_code=None,
             cleanup_ok=False, cleanup_errors=errors, operation_error=None,
             close_results={},
             began_ns=time.perf_counter_ns())
    def attempt(stage, action):
        try:
            action()
            r['close_results'][stage] = True
            return True
        except BaseException as e:
            r['close_results'][stage] = False
            errors.append(dict(stage=stage, error=repr(e)))
            return False
    try:
        if not 0 < timeout_s <= 15: raise ValueError('bounded deadline required')
        api.authorize(command)
        api.validate(inherited_handles)
        job = api.create_job()
        process = (popen or api.spawn)(command, env=env,
                                      inherited_handles=inherited_handles)
        identity = tuple(api.identity(process._handle))
        if identity[0] != process.pid: raise RuntimeError('original HANDLE/PID disagreement')
        r.update(pid=identity[0], creation_filetime=identity[1], image=identity[2],
                 image_sha256=api.image_sha(identity[2]))
        api.close_child_duplicates()
        api.assign_job(job, process._handle)
        api.membership(job, process._handle)
        r['job_assigned_before_resume'] = True
        ctx = SimpleNamespace(process=process, identity=identity, job=job,
                              parent_identity=api.transport.parent_identity,
                              parent_original_handle=getattr(api.transport, 'parent_original_handle', None),
                              transport=api.transport, image_sha256=r['image_sha256'])
        before_resume(ctx)
        r['bound_ns'] = time.perf_counter_ns()
        api.resume_thread(process)
        r['resumed_ns'] = time.perf_counter_ns()
        after_resume(ctx)
        api.wait_dead(process._handle, timeout_s)
        r['original_handle_wait'] = True
        r['waited_ns'] = time.perf_counter_ns()
        r['exit_code'] = api.exit_code(process._handle)
        if r['exit_code'] != 0: raise RuntimeError('inert child nonzero exit')
        api.join_writer(timeout_s)
    except BaseException as e:
        error = e
        r['operation_error'] = repr(e)
    finally:
        if process is None: process = getattr(api, 'pending_process', None)
        if job is not None:
            attempt('stop_job', lambda: api.stop_job(job))
        if process is not None:
            # Always original HANDLE, even identity/assignment/callback failed.
            attempt('terminate_original_if_live', lambda: api.terminate(process._handle) if api.alive(process._handle) else None)
            attempt('wait_original', lambda: api.wait_dead(process._handle, timeout_s))
        if job is not None:
            def empty():
                r['job_active'] = api.job_active(job)
                if r['job_active'] != 0: raise RuntimeError('Job not empty')
            attempt('job_empty', empty)
        # Child dead BEFORE writer join, so no blocked anonymous pipe reader.
        attempt('join_writer', lambda: api.join_writer(timeout_s))
        if process is not None:
            attempt('close_thread', lambda: api.close_thread(process))
            attempt('close_process', lambda: api.close_process(process))
        if job is not None:
            attempt('close_job', lambda: api.close(job))
        attempt('close_transport', api.close_transport)
        if getattr(api, 'owned', ()):
            UNRELEASED.append(api)
            errors.append(dict(stage='retained_handles', error=repr(api.owned)))
        if errors: UNRELEASED.append((api, process, job))
        r['cleanup_ok'] = not errors
        r['closed_ns'] = time.perf_counter_ns()
        publication_error = None
        try: publish(r)
        except BaseException as e: publication_error = e
        if error is not None:
            for detail in errors: error.add_note(str(detail))
            if publication_error: error.add_note('publication: ' + repr(publication_error))
            raise error
        if publication_error: raise publication_error
        if errors: raise RuntimeError('cleanup incomplete: ' + repr(errors))
    return r


if __name__ == '__main__':
    raise SystemExit('Private inert-only API; legacy CLI disabled')
