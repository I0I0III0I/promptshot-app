"""Hash this isolated OCR slice and attest protected files; no app launch."""
from pathlib import Path
import hashlib
import json
import subprocess

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / "app/tests/out/v2-ocr"
BASELINE = json.loads((OUT / "baseline-hashes.json").read_text())


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


protected = {
    name: {"before": before, "after": sha(ROOT / name)}
    for name, before in BASELINE.items()
}
assert all(item["before"] == item["after"] for item in protected.values())
sources = [ROOT / "app/src-tauri/src/ocr.rs", *sorted(Path(__file__).parent.glob("*"))]
sources = [path for path in sources if path.is_file()]
evidence = sorted(path for path in OUT.rglob("*") if path.is_file() and "target" not in path.parts and path.name not in {"hashes.json", "summary.md", "evidence-check.log"})
cache = Path.home() / ".cargo/registry/src"
api = []
for crate in cache.glob("*/windows-0.62.2"):
    api.extend(crate / name for name in ["Cargo.toml", "src/Windows/Media/Ocr/mod.rs", "src/Windows/Graphics/Imaging/mod.rs", "src/Windows/Storage/Streams/mod.rs"])
record = {
    "protected_files_unchanged": protected,
    "source_sha256": {str(p.relative_to(ROOT)).replace("\\", "/"): sha(p) for p in sources},
    "evidence_sha256": {str(p.relative_to(ROOT)).replace("\\", "/"): sha(p) for p in evidence},
    "cached_api_sha256": {str(p): sha(p) for p in api},
    "test_executable_sha256": {str(p.relative_to(ROOT)).replace("\\", "/"): sha(p) for p in (OUT / "target/debug/deps").glob("ocr-*.exe")},
    "toolchain": {name: subprocess.check_output([name, "--version"], text=True).strip() for name in ["rustc", "cargo"]},
    "branch": subprocess.check_output(["git", "branch", "--show-current"], cwd=ROOT, text=True).strip(),
}
(OUT / "hashes.json").write_text(json.dumps(record, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
print(json.dumps(record, indent=2, ensure_ascii=False))
