"""Offline OCR-only verification; private target and bounded child processes."""
from pathlib import Path
import hashlib
import json
import re
import subprocess

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / "app/tests/out/v2-ocr-fix"
OUT.mkdir(parents=True, exist_ok=True)
MANIFEST = "app/tests/native-ocr/Cargo.toml"
TARGET = "app/tests/out/v2-ocr-fix/target"
SOURCE_PATHS = [
    "app/src-tauri/src/ocr.rs", "app/tests/native-ocr/ocr.rs",
    "app/tests/native-ocr/worker_tests.rs", "app/tests/native-ocr/verify_fix.py",
    "app/tests/native-ocr/Cargo.toml", "app/tests/native-ocr/Cargo.lock",
]
PROTECTED = [
    "app/src-tauri/Cargo.toml", "app/src-tauri/Cargo.lock",
    "app/src-tauri/src/lib.rs", "app/src-tauri/src/editor.rs",
    "app/src-tauri/src/screen.rs", "app/src/editor/Editor.tsx",
    "app/archive/v1/DECISIONS_V1.md", "app/archive/v1/RAPPORT_V1.md", "app/archive/v1/RECETTE_REGLAGES_V1.md",
    "app/archive/v1/RECETTE_UI_UX_V1.md",
]

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def protected():
    files = {p: digest(ROOT / p) for p in PROTECTED}
    index = subprocess.check_output(["git", "diff", "--cached", "--binary"], cwd=ROOT)
    files["git_diff_cached_binary"] = hashlib.sha256(index).hexdigest()
    return files

records = []
before = protected()

def run(name, args, expected_count=None):
    result = subprocess.run(args, cwd=ROOT, stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, timeout=120)
    log = OUT / name
    log.write_bytes(result.stdout)
    text = result.stdout.decode("utf-8", errors="replace")
    counts = re.findall(r"test result: ok\. (\d+) passed; (\d+) failed; (\d+) ignored", text)
    record = {"log": name, "command": args, "exit_code": result.returncode,
              "sha256": digest(log)}
    if expected_count is not None:
        assert len(counts) == 1, text
        passed, failed, ignored = map(int, counts[0])
        record.update(passed=passed, failed=failed, ignored=ignored)
        assert (passed, failed, ignored) == (expected_count, 0, 0), text
    records.append(record)
    print(name, result.returncode, counts, flush=True)
    assert result.returncode == 0, text
    return text

base = ["--offline", "--locked", "--manifest-path", MANIFEST, "--target-dir", TARGET]
run("cargo-test.log", ["cargo", "test", *base, "--", "--nocapture"], 12)
executables = list((OUT / "target/debug/deps").glob("ocr-*.exe"))
assert len(executables) == 1, executables
exe = executables[0]
run("serial-test.log", [str(exe), "--nocapture", "--test-threads=1"], 12)
for iteration in range(10):
    run(f"repeat-{iteration+1:02}.log", [str(exe), "--nocapture"], 12)
run("clippy.log", ["cargo", "clippy", *base, "--tests", "--", "-D", "warnings"])
run("rustfmt.log", ["rustfmt", "--edition", "2021", "--check",
                    "app/src-tauri/src/ocr.rs", "app/tests/native-ocr/ocr.rs",
                    "app/tests/native-ocr/worker_tests.rs"])
run("toolchain.log", ["rustc", "--version", "--verbose"])
after = protected()
assert before == after, "Protected source/index changed during OCR verification"
evidence = {
    "scope": "isolated OCR native harness; no application/UI qualification",
    "records": records,
    "source_sha256": {p: digest(ROOT / p) for p in SOURCE_PATHS},
    "fixture_sha256": {str(p.relative_to(ROOT)): digest(p)
                       for p in sorted((ROOT / "app/tests/out/v2-ocr/fixtures").glob("*")) if p.is_file()},
    "executable": str(exe.relative_to(ROOT)), "executable_sha256": digest(exe),
    "protected_before": before, "protected_after": after,
    "test_pass_total": sum(r.get("passed", 0) for r in records),
    "tdd_logs": {p.name: digest(p) for p in sorted(OUT.glob("*spawn.log"))},
}
(OUT / "verification.json").write_text(json.dumps(evidence, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
print(json.dumps({"test_pass_total": evidence["test_pass_total"],
                  "protected_unchanged": before == after,
                  "source_sha256": evidence["source_sha256"]}, indent=2), flush=True)
