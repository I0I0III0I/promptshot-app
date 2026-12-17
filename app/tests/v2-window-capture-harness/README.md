# V2 window capture: pure matte/composite slice

## Status

**Module-level CPU qualification only.** `src-tauri/src/window_capture.rs` is deliberately not registered in `lib.rs`, commands or UI. The isolated crate includes that exact production-path source. No real window/desktop capture, app launch, HWND enumeration, input, personal data, system setting or network is used.

The V1 capture is a frozen desktop GDI `BitBlt`, cropped to DWM bounds; it is already composited and has no recoverable source alpha. Its PNG encoder drops the fourth byte and emits RGB. It must never be relabelled as transparent capture. No chroma-key deletion or corner-mask guess is implemented.

Reference inventory: `../out/v2-window-capture/inventory.md` (ignored local evidence). The supplied Prototype window toolbar contains Ombre and Arrière-plan toggles (source lines 719–731); Parcours window resource `45e474a9-412e-4bf5-9e76-8dc0ed727d1f` imports it. Toggle booleans, mock gradients and CSS box-shadows do not define native alpha acquisition or a portable raster-shadow kernel. The prototype defaults to shadow on/background off, but those are not evidence that the current backend can provide either.

## Contract

- Input: uncontaminated, top-down tightly packed **straight sRGB RGBA**, explicit alpha evidence and physical bounds. `DesktopComposite` is refused, regardless of its fourth-byte values. `IsolatedStraightRgba` is a caller attestation, not a capability detector; a future adapter must prove it. `SyntheticFixture` labels CPU fixtures only. Premultiplied/BGRA input requires a separately tested conversion before admission; it is not accepted by this straight-RGBA contract.
- Output: same source pixels at integer physical coordinates on an expanded canvas, with source-over compositing (nearest-byte rounding). Never scales or clips source or shadow. Negative origins are valid; DPI is nonzero metadata, not a resampling instruction. Arithmetic uses wide intermediates and rejects coordinate endpoint overflow.
- Background: supplied full-output-size RGBA raster from existing `backgroundGeometry` and `paintBackground`; no duplicate preset/color/image fitting implementation. The fixture bridge invokes those exact functions for solid, image cover and image contain backgrounds. Live IPC/Editor integration is **not** implemented.
- Optional shadow: `Omit` or `Include(Some(independent_layer))`, composited between background and window. `Include(None)` returns `ShadowUnavailable`. No invented opacity/blur/spread/offset default, no silent shadow clipping, no claim that the synthetic supplied layer matches DWM.
- Admission: 16384 px side / 64 Mpx (existing Background core budget), exact buffer lengths, output/background dimensions, source/bounds match, full containment, checked allocation. RGB under zero alpha is cleared throughout output. Allocation refusal is handled but real allocator exhaustion is not injected/tested.

## Tests / fixtures

`fixtures/window-straight.png` has transparent hidden RGB, partial alpha 1/127/128/254, opaque detail and the same green in content and transparent corners. Deleting a uniform color would fail. `shadow-layer.png` is an explicit independent SYNTH raster, not an OS response. Their generator uses Python stdlib PNG chunk/CRC/zlib construction; tests decode the real PNG bytes using cached `png`.

`background_fixtures.ts` runs the real existing Background core under local `@napi-rs/canvas`, not UI. It checks exact 4×3 → 8×6 geometry at (2,1), then generates/verifies permanent solid/cover/contain PNG fixtures. Rust tests compare every output pixel against an independent floating-point source-over oracle plus direct opaque-detail and shadow samples. Metadata DPI 96/120/144/192 cannot change the source raster. No fake Win32 responses are used.

From repository `app/` (no npm lifecycle/DS synchronization):

```sh
./node_modules/.bin/tsx tests/v2-window-capture-harness/background_fixtures.ts --check
cargo test --offline --locked --manifest-path tests/v2-window-capture-harness/Cargo.toml --target-dir tests/out/v2-window-capture/cargo-target
cargo check --offline --locked --all-targets --manifest-path tests/v2-window-capture-harness/Cargo.toml --target-dir tests/out/v2-window-capture/cargo-target
cargo clippy --offline --locked --all-targets --manifest-path tests/v2-window-capture-harness/Cargo.toml --target-dir tests/out/v2-window-capture/cargo-target -- -D warnings
./node_modules/.bin/vitest run src/editor/model/background.test.ts src/editor/backgroundImage.test.ts src/editor/backgroundPrivacy.test.ts
```

Fixture refresh is deliberate, not part of tests: run `make_synthetic_fixtures.py` with the installed `python`, then run the TS bridge without `--check`. Do not refresh to hide a regression. Permanent fixtures/harness are outside ignored `tests/out`; evidence logs/decoded references/build target are inside it.

## Evidence and next gate

Five successive RED→GREEN tracer bullets: alpha admission, RGBA preservation, real-core background raster placement/composite, optional shadow layer, bounded validation. All five final Rust tests pass; offline all-target check and strict Clippy pass. Three existing Background core files pass 22 tests. A Clippy failure and subsequent array-reference compile correction are preserved separately in logs; final verified logs supersede neither historical failure.

No product Cargo manifest/lock, entrypoint, existing capture source, editor, OCR/history, BackgroundPanel or preset file was modified. No full product build or native qualification is inferred from the isolated harness.

Next: obtain authorization for one isolated owned-window acquisition experiment, evaluate WGC/D3D11/WinRT using cached bindings and establish genuine alpha/occlusion/DPI bounds. Bindings exist locally but capture/D3D features are not enabled in the product dependency; no feasibility claim from cache presence alone. Separately resolve preserved native shadow vs generated shadow parameters/canvas extents. Then review and wire an alpha-aware PNG/Quick/background seam; do not expose toggles until those capabilities are real. Wallpaper access, arbitrary/occluded/offscreen window types, native shadows, mixed-DPI hardware and export integration remain unqualified.
