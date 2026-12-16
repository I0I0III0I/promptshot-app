# Offline WGC integration harness

Includes the **exact product** `window_wgc.rs` and `window_pixels.rs` source files. Unit tests never invoke OS capture, create windows or launch PromptShot. Compiling the module validates the effective cached windows-rs 0.62.2 APIs; it does **not** qualify real capture behavior.

From `app/`, using private directories (bash syntax on Windows):

```bash
export WGC_SYNTH_OUT='C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v2-window-wgc'
export TEMP="$WGC_SYNTH_OUT/tmp"
export TMP="$TEMP"
cargo test --offline --locked --manifest-path tests/v2-window-wgc-harness/Cargo.toml --target-dir tests/out/v2-window-wgc/target
cargo check --offline --locked --manifest-path src-tauri/Cargo.toml --target-dir tests/out/v2-window-wgc/product-target
cargo test --offline --locked --manifest-path src-tauri/Cargo.toml --target-dir tests/out/v2-window-wgc/product-target --lib window_
cargo test --offline --locked --manifest-path src-tauri/Cargo.toml --target-dir tests/out/v2-window-wgc/product-target --lib capture::all_in_one_tests
cargo test --offline --locked --manifest-path src-tauri/Cargo.toml --target-dir tests/out/v2-window-wgc/product-target --lib quick::editor_lifetime_tests
node node_modules/tsx/dist/cli.mjs tests/v2-window-wgc-project.ts tests/out/v2-window-wgc
python tests/v2-window-wgc-verify.py tests/out/v2-window-wgc
node node_modules/typescript/bin/tsc --noEmit
```

Use `C:/Users/<utilisateur>/Documents/PromptShot/app/tests/out/v2-window-wgc` as the actual private output path on this host. No package install, network or sync-ds lifecycle is needed. `WGC_SYNTH_OUT` is an opt-in test-only artifact sink; production does not read it.

See `../out/v2-window-wgc/summary.md` for the source baseline/delta, actual results, three-command future UI contract and explicit native limitations. The historical owned-window alpha/occlusion witness remains in `v2-window-alpha-spike`; it was not rerun here.
