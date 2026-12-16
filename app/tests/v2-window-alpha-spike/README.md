# Verdict: VALIDATED (owned layered-window path only)

Actual Windows Graphics Capture + D3D11 preserved transparent and semitransparent pixels of an owned `UpdateLayeredWindow` SYNTH window on this host. This is standalone acquisition evidence, **not PromptShot integration, arbitrary-window support, a PNG/straight-alpha export, or a shadow algorithm**.

## Reproduce without network or product changes

From an authorized serialized desktop session, use Windows `python` and cached Rust dependencies:

```bash
export CARGO_TARGET_DIR=C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v2-window-alpha-spike/target
export TEMP=C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v2-window-alpha-spike/private-temp
export TMP="$TEMP"
cargo test --offline --locked --manifest-path C:/Users/<utilisateur>/Documents/PromptShot/app/tests/v2-window-alpha-spike/Cargo.toml
cargo build --offline --locked --manifest-path C:/Users/<utilisateur>/Documents/PromptShot/app/tests/v2-window-alpha-spike/Cargo.toml
python C:/Users/<utilisateur>/Documents/PromptShot/app/tests/v2-window-alpha-spike/run_owned.py --preflight
# Launch only with fresh explicit screen-test authorization; leaf must not exist:
python C:/Users/<utilisateur>/Documents/PromptShot/app/tests/v2-window-alpha-spike/run_owned.py campaign-NEW
# Offline replay of retained campaign-02, does not touch the desktop:
python C:/Users/<utilisateur>/Documents/PromptShot/app/tests/v2-window-alpha-spike/verify_evidence.py
```

Cancellation is a `CANCEL` file in the current campaign leaf. The broker polls at 100 ms, terminates only the retained owned process HANDLE, and bounds exit and Job drain. No global keyboard hook, cursor injection, or system changes. This cancellation branch is implemented but was not invoked during the successful campaign.

## Independent oracle

The producer is Rust; the checker is Python and never imports or calls the producer. Four 48x96 vertical regions in a 192x96 borderless layered HWND contain **premultiplied BGRA**:

| Region | B | G | R | A |
|---|---:|---:|---:|---:|
| opaque | 24 | 80 | 200 | 255 |
| semitransparent | 20 | 60 | 100 | 128 |
| low alpha | 50 | 25 | 10 | 64 |
| fully transparent | 0 | 0 | 0 | 0 |

Every pixel, not just four samples, is checked byte-exactly. Raw mapped row pitch is used; GPU padding is not persisted. A separate `.sanitized.rgba` channel-swizzle preserves premultiplication and zeros RGB whenever A=0. It is **not straight RGBA**; do not feed it as straight-alpha PNG without a separately tested unpremultiplication step. The sanitizer's padded-row test includes deliberately dirty transparent RGB, while actual WGC transparent pixels already contained zero RGB.

An owned opaque backdrop extends 24 physical pixels beyond the target. No monitor/desktop pixels are acquired. A second owned opaque magenta occluder covers the target. `WindowFromPoint` confirms that occluder at the target interior; then the target receives a fresh 4x4 marker while retaining its Z-order. The independent occluded-frame oracle requires the changed marker plus the unchanged full target, distinguishing a current window frame from a stale baseline or a desktop crop.

## Observed results

- `campaign-02`: native exit 0; independent oracle PASS for baseline and occluded frames.
- Both frames: content/texture 192x96, DXGI format 87 (`B8G8R8A8_UNORM`), actual D3D mapped RowPitch 768, DepthPitch 73728.
- Each frame: 18,432 checked pixels, zero alpha/color/sanitization mismatches; alpha 0/64/128/255 each occurs in 4,608 pixels.
- Occluded frame contains the fresh marker; only its 16 pixels differ from baseline, all other pixels byte-identical.
- Main target origin (48,48), DPI 96, thread PMv2. Topology contains two monitors with nonnegative rectangles; no fully visible negative placement is available. No topology or DPI-setting changes were made. Mixed-DPI / second-monitor placement remains unqualified.
- Root PID 25900, creation FILETIME 134381299750281983, original process HANDLE 504, Job HANDLE 320, target HWND 2296318. Handle values are historical process-local evidence, not reusable identifiers.
- Three owned HWNDs explicitly destroyed and verified absent; each DIB/DC explicitly restored/deleted. Frame, session and pool Close returned success. Native COM/D3D objects are scoped RAII; original root HANDLE exit is observed. The Job briefly reported one incidental descendant after root exit, then naturally reached ActiveProcesses=0 before handle closure; its image identity was not collected, so no claim is made about that descendant's role. Thread/process/Job handles closed successfully. Cursor and monitor rectangles unchanged. No broad process-name cleanup.

## Preserved failed attempt, not reclassified

`campaign-01` remains FAILED. Cached `windows` 0.61.3 projects `TryGetNextFrame` as a nonnullable return; its core `Type::from_abi` turns an S_OK/null no-frame result into `Err(Error::empty())`, whose HRESULT is 0. The first harness incorrectly treated this as a terminal error immediately after StartCapture, before reading any pixels. Local cached binding/core inspection confirmed the ABI behavior; the single corrected retry treats HRESULT 0/null as an empty poll, with the same fixed timeout. It does not ignore any negative capability HRESULT or change permissions.

The first receipt also sampled Job activity too early and closed the kill-on-close Job without an explicit zero-active readback. Its cleanup receipt remains false; the corrected retry bounds Job draining and verifies zero before close. Historical first-run executable hash is in its preflight; its executable/source version was not separately archived and must not be confused with the final version in the SHA manifest.

## Capability, threading, timeout, lifecycle

Cached `windows` 0.61.3 WGC/D3D11/interop bindings were inspected before the native harness was written; `cached-api-inspection.json` retains hashed excerpts, including null ABI semantics examined after the failed attempt. The standalone Cargo manifest has `[workspace]` and its own lock/target/temp; no product manifest or source was changed.

- One native MTA thread calls `RoInitialize(RO_INIT_MULTITHREADED)`; `CreateFreeThreaded` frame pool (2 buffers) avoids a DispatcherQueue dependency. The owning thread pumps Win32 messages while polling; no frame-arrived callback exists to race teardown.
- `GraphicsCaptureSession.IsSupported`, hardware D3D11 BGRA device, DXGI-to-WinRT device, `IGraphicsCaptureItemInterop::CreateForWindow(exact owned HWND)`, pool/session construction, cursor-capture disable, and StartCapture all succeeded.
- No picker, `CreateForMonitor`, display duplication, GDI screen/window capture, chroma-key recovery, access-policy change, borderless-access request, elevated execution, install, download, registry access, or PromptShot launch.
- No capture permission prompt or denied-capability HRESULT occurred here. Unsupported, E_ACCESSDENIED, RPC/apartment errors and other negative HRESULTs are terminal, recorded with stage and hex HRESULT; permission prompts remain user-controlled. Prompt/denial paths are not empirically qualified.
- Frame wait is bounded at 6 seconds; staging Map uses DO_NOT_WAIT, retrying only DXGI_ERROR_WAS_STILL_DRAWING up to 2 seconds. Outer retained-HANDLE broker has a 22-second operation bound, 5-second root-exit wait, and bounded 2+3-second Job drain. Window extent/texture format mismatch fails before pixel persistence.
- Frames close before sessions; sessions close before pools; D3D objects release through scoped COM RAII. HWNDs destroy on their creator thread; the private thread DPI context and COM initialization balance on return. Root exit plus zero active Job membership gives the final resource boundary. Global window class is process-local and reclaims at process exit; there is no cross-process registry/class cleanup.

## Business choices / limits

1. **Transparent supported path:** WGC is a viable candidate for a tested layered per-window source; retain meaningful alpha, premultiplied color semantics, transparent-RGB sanitization, and explicit failures. Integration still requires separate permission/lifecycle/resize/minimize/protected-content/application-class coverage and DPI qualification.
2. **Unavailable/opaque source:** do not infer alpha from composited RGB or call an opaque frame transparent. Default to an explicit unsupported/failed transparent-capture result. This spike does not prove every application's compositor surface has meaningful alpha.
3. **Optional honest fallback:** product may offer a clearly labeled opaque per-window image (alpha forced to 255 only by explicit policy, not advertised as preserved alpha), or restrict transparent output to supported/cooperating source surfaces. A GDI/PrintWindow/desktop fallback is not proven here and is not a reliable alpha-recovery technique.
4. **No automatic chroma key / two-background reconstruction:** no universal reliable original alpha recovery from one opaque composited image. Source cooperation/original RGBA is reliable when available; otherwise the product must choose explicit failure or opaque output. No such fallback or shadow code was implemented.

Evidence is in `../out/v2-window-alpha-spike/`: preserved campaign receipts/logs/raw owned-SYNTH frames, independent oracle reports, RED/GREEN logs, replay/mutation checks, summary, cached binding excerpts, and `SHA256SUMS.txt`.
