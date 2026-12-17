# Scoped local copy of drag 2.1.1

Source: crates.io drag 2.1.1, as installed in Cargo's registry. Original MIT and Apache-2.0 licenses retained. This directory contains its manifest, licenses and complete library sources; upstream development artifacts/examples are not required by PromptShot. Final newlines/formatting may be normalized.

## Windows accepted-drop result

Upstream reports `DragResult::Dropped` whenever `DoDragDrop` returns `DRAGDROP_S_DROP`, ignoring the final `out_dropeffect`. A native rejecting OLE target reproduces a false success: no `Drop` callback and no received file, but PromptShot displays Image déposée.

The two Windows call paths now share `drop_succeeded`: successful HRESULT **and nonzero final drop effect** are both required. Otherwise the existing Cancel result is returned. This fixes both editor exports and Quick Access without inferring acceptance from cursor coordinates or changing the registry cache.

Regression: `outcome_tests::rejected_target_is_not_a_successful_drop`, demonstrated RED with the upstream predicate, GREEN with the effect guard. Native `tests/export_harness.py` separately checks acceptance, refusal and Escape on the rebuilt executable.

Run from app:

    cargo test --manifest-path src-tauri/vendor/drag/Cargo.toml --target-dir src-tauri/target --lib outcome_tests

Do not overwrite this copy during dependency upgrades without replaying the negative native gate. Other platform implementations are retained, not newly qualified.
