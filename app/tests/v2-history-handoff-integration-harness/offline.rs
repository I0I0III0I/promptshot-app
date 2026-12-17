use crate::{history_policy::RETENTION_MILLIS, history_store::Store};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs::{self, OpenOptions},
    io::{self, Write},
    path::{Component, Path, PathBuf},
    time::{Instant, SystemTime, UNIX_EPOCH},
};
fn refuse(s: &str) -> io::Error {
    io::Error::other(s.to_owned())
}
pub fn hash(b: &[u8]) -> String {
    format!("{:x}", Sha256::digest(b))
}
pub fn source() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).ancestors().nth(3).unwrap().to_owned()
}
fn now() -> io::Result<i64> {
    i64::try_from(
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(io::Error::other)?
            .as_millis(),
    )
    .map_err(io::Error::other)
}
pub fn sources() -> io::Result<BTreeMap<String, String>> {
    let mut names = [
        "lib.rs",
        "project.rs",
        "project_background.rs",
        "history_store.rs",
        "history_policy.rs",
        "history_purge.rs",
        "history_adapter.rs",
        "history_runtime.rs",
        "history_witness.rs",
        "test_webview_profile.rs",
        "test_diagnostic.rs",
        "test_history_handoff.rs",
    ]
    .map(|s| format!("app/src-tauri/src/{s}"))
    .to_vec();
    names.extend(
        [
            "lib.rs",
            "owner_process.rs",
            "Cargo.toml",
            "Cargo.lock",
            "prepare.ts",
            "controller.py",
            "controller_tests.py",
            "run.py",
        ]
        .map(|s| format!("app/tests/v2-history-handoff-harness/{s}")),
    );
    names.extend(["offline.rs", "core_tests.rs", "controller.py", "run.py", "integration_red.py"]
        .map(|s|format!("app/tests/v2-history-handoff-integration-harness/{s}")));
    names
        .into_iter()
        .map(|s| Ok((s.clone(), hash(&fs::read(source().join(&s))?))))
        .collect()
}
fn check_dir(p: &Path) -> io::Result<()> {
    use std::os::windows::fs::MetadataExt;
    let m = fs::symlink_metadata(p)?;
    if !m.is_dir() || m.file_type().is_symlink() || m.file_attributes() & 0x400 != 0 {
        return Err(refuse("reparse/non-directory"));
    }
    Ok(())
}
pub fn confined(p: &Path, anchor: &Path) -> io::Result<PathBuf> {
    let text = p.to_str().ok_or_else(|| refuse("unicode"))?;
    let b = text.as_bytes();
    if b.len() < 3 || !b[0].is_ascii_alphabetic() || b[1] != b':' || !matches!(b[2], b'/' | b'\\') {
        return Err(refuse("drive path"));
    }
    if text.split(['/', '\\']).skip(1).any(|x| {
        x.is_empty()
            || x == "."
            || x == ".."
            || x.ends_with(['.', ' '])
            || x.contains([':', '*', '?', '\0'])
            || !x.is_ascii()
    }) {
        return Err(refuse("ambiguous path"));
    }
    if p.strip_prefix(anchor)
        .map_err(|_| refuse("outside anchor"))?
        .as_os_str()
        .is_empty()
    {
        return Err(refuse("private descendant"));
    }
    let src = source();
    let relative = p.strip_prefix(&src).map_err(|_| refuse("outside source"))?;
    let mut checked = src.clone();
    check_dir(&checked)?;
    for c in relative.components() {
        if let Component::Normal(n) = c {
            checked.push(n);
            check_dir(&checked)?;
        } else {
            return Err(refuse("component"));
        }
    }
    let canonical = p.canonicalize()?;
    let text = canonical.to_string_lossy();
    Ok(PathBuf::from(text.strip_prefix(r"\\?\").unwrap_or(&text)))
}
fn publish(parent: &Path, name: &str, b: &[u8]) -> io::Result<()> {
    let dir = parent.join(name);
    fs::create_dir(&dir)?;
    let tmp = dir.join("receipt.tmp");
    let dst = dir.join("receipt.json");
    let mut f = OpenOptions::new().write(true).create_new(true).open(&tmp)?;
    f.write_all(b)?;
    f.sync_all()?;
    drop(f);
    fs::rename(&tmp, &dst)?;
    if fs::read(dst)? != b {
        return Err(refuse("readback"));
    }
    Ok(())
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Identity {
    pub path: String,
    pub volume: u32,
    pub index: u64,
    pub store_id: String,
}
fn observe(s: &Store) -> io::Result<Identity> {
    let (path, volume, index) = s.diagnostic_root()?;
    let ordinary = path.strip_prefix(r"\\?\").unwrap_or(&path);
    // The retained marker is share_mode(0); obtain its attested store_id through
    // Store's validated records, never reopen the locked marker by pathname.
    let store_id = s
        .list(1)?
        .first()
        .ok_or_else(|| refuse("seeded record required"))?
        .store_id
        .clone();
    Ok(Identity {
        path: ordinary.into(),
        volume,
        index,
        store_id,
    })
}
/// Invoked only by the owned isolated test child after source-relative confinement.
pub fn seed_child(run: &Path) -> io::Result<()> {
    confined(run, &source().join("app/tests/out"))?;
    let input = source().join("app/tests/out/v2-history-handoff-input-prepared");
    let png = fs::read(input.join("synthetic.png"))?;
    let pshot = fs::read(input.join("synthetic.pshot"))?;
    let t = now()?;
    let dates = [
        t.checked_sub(2 * RETENTION_MILLIS)
            .ok_or_else(|| refuse("underflow"))?,
        t,
        t.checked_add(RETENTION_MILLIS)
            .ok_or_else(|| refuse("overflow"))?,
    ];
    let root = run.join("shared-history/history-v1");
    let store = Store::create_new(&root)?;
    let mut ids = vec![];
    for at in dates {
        ids.push(store.add(at, "area", &png, &png)?);
    }
    let identity = observe(&store)?;
    for id in &ids {
        if store.read(id)?.original != png {
            return Err(refuse("child seed readback"));
        }
    }
    drop(store);
    let bytes = serde_json::to_vec(
        &serde_json::json!({"ids":ids,"dates":dates,"seed_now":t,"root":identity,"png_sha256":hash(&png),"pshot_sha256":hash(&pshot),"source":sources()?,"seeder_pid":std::process::id()}),
    )?;
    publish(run, "seed-output", &bytes)
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Receipt {
    pub version: u32,
    pub run: String,
    pub generation: String,
    pub trace: String,
    pub udf: String,
    pub nonce: String,
    pub issued_ms: i64,
    pub source: BTreeMap<String, String>,
    pub candidate_sha256: String,
    pub root: Identity,
    pub manifest_sha256: String,
    pub predecessor: String,
}
pub struct Seed {
    pub ids: Vec<String>,
    pub png: Vec<u8>,
}
#[cfg(test)]
mod contracts {
    use super::*;
    #[test]
    fn stale_profile_session_is_not_reassigned() {
        let mut c = seeded();
        let a = c.issue("A").unwrap();
        fs::write(
            c.run.join("A/diagnostic/owner-session/receipt.json"),
            b"old pid/session",
        )
        .unwrap();
        let before = snapshot(&c.run);
        assert!(
            c.admit("A", &a).is_err(),
            "stale profile session must refuse"
        );
        assert_eq!(before, snapshot(&c.run));
    }
    #[test]
    fn stale_campaign_is_not_rebased() {
        let mut c = seeded();
        let a = c.issue("A").unwrap();
        c.started = Instant::now() - std::time::Duration::from_secs(121);
        let before = snapshot(&c.run);
        assert!(c.admit("A", &a).is_err());
        assert_eq!(before, snapshot(&c.run));
    }

    fn seeded() -> Campaign {
        let mut c = Campaign::reserve().unwrap();
        c.seed().unwrap();
        c
    }
    fn snapshot(root: &Path) -> BTreeMap<String, String> {
        fn walk(p: &Path, out: &mut BTreeMap<String, String>) {
            for e in fs::read_dir(p).unwrap() {
                let p = e.unwrap().path();
                if p.is_dir() {
                    walk(&p, out)
                } else {
                    out.insert(
                        p.to_string_lossy().into_owned(),
                        hash(&fs::read(&p).unwrap()),
                    );
                }
            }
        }
        let mut out = BTreeMap::new();
        walk(root, &mut out);
        out
    }
    #[test]
    fn predecessor_exit_drift_refused_before_b() {
        let mut c = seeded();
        let a = c.issue("A").unwrap();
        drop(c.admit("A", &a).unwrap());
        c.complete("A").unwrap();
        fs::write(c.run.join("A/exit/receipt.json"), b"forged exit").unwrap();
        assert!(
            c.issue("B").is_err(),
            "must bind B to original retained completion, not mutable disk SHA"
        );
    }
    #[test]
    fn source_drift_refuses_without_data_mutation() {
        let mut c = seeded();
        let a = c.issue("A").unwrap();
        let before = snapshot(&c.run);
        c.sources.insert("drift".into(), "0".into());
        assert!(c.admit("A", &a).is_err());
        assert_eq!(before, snapshot(&c.run));
    }
    #[test]
    fn unsealed_payload_is_not_authority() {
        let mut c = seeded();
        let a = c.issue("A").unwrap();
        let before = snapshot(&c.run);
        let mut value: serde_json::Value = serde_json::from_slice(&a).unwrap();
        value["root"]["path"] = "C:/foreign".into();
        assert!(c.admit("A", &serde_json::to_vec(&value).unwrap()).is_err());
        assert_eq!(before, snapshot(&c.run));
    }
    #[test]
    fn exact_validation_rejects_bound_field_mutations() {
        let mut c = seeded();
        let a = c.issue("A").unwrap();
        for field in [
            "root",
            "trace",
            "udf",
            "generation",
            "source",
            "candidate_sha256",
            "manifest_sha256",
            "issued_ms",
            "version",
        ] {
            let mut v: serde_json::Value = serde_json::from_slice(&a).unwrap();
            match field {
                "root" => v["root"]["path"] = "C:/foreign".into(),
                "source" => v["source"] = serde_json::json!({}),
                "issued_ms" => v[field] = i64::MAX.into(),
                "version" => v[field] = 99.into(),
                _ => v[field] = "wrong".into(),
            }
            let b = serde_json::to_vec(&v).unwrap();
            c.seals.insert("A".into(), hash(&b));
            let before = snapshot(&c.run);
            assert!(c.admit("A", &b).is_err(), "{field}");
            assert_eq!(before, snapshot(&c.run));
        }
    }
    #[test]
    fn unfinished_owner_and_future_session_refuse() {
        let mut c = seeded();
        assert!(c.issue("B").is_err());
        assert!(c.issue("C").is_err());
        assert!(c.complete("A").is_err());
        assert!(c.admit("A", b"{}").is_err());
    }
    #[test]
    fn published_leaf_collision_preserves_prior_bytes() {
        let mut c = seeded();
        fs::create_dir(c.run.join("A/handoff")).unwrap();
        fs::write(c.run.join("A/handoff/receipt.json"), b"previous").unwrap();
        let before = snapshot(&c.run);
        assert!(c.issue("A").is_err());
        assert_eq!(before, snapshot(&c.run));
    }
    #[test]
    fn actor_publication_collision_burns_authority_without_erasing_data() {
        let mut c = seeded();
        let a = c.issue("A").unwrap();
        fs::create_dir(c.run.join("A/actor-witness")).unwrap();
        fs::write(c.run.join("A/actor-witness/receipt.json"), b"previous").unwrap();
        let before = snapshot(&c.root);
        assert!(c.admit("A", &a).is_err());
        assert!(c.run.join("A/consumed").exists());
        assert!(c.admit("A", &a).is_err());
        assert_eq!(before, snapshot(&c.root));
        assert_eq!(
            fs::read(c.run.join("A/actor-witness/receipt.json")).unwrap(),
            b"previous"
        );
    }
    #[test]
    fn outside_source_and_lexical_paths_refused() {
        let c = seeded();
        for p in [
            PathBuf::from("C:/outside"),
            c.run.join("../foreign"),
            c.run.join("A/./webview-data"),
            c.run.join("A."),
        ] {
            assert!(confined(&p, &c.run).is_err(), "{}", p.display());
        }
    }
    #[test]
    fn physical_foreign_store_substitution_preserves_previous_data() {
        let mut c = seeded();
        let a = c.issue("A").unwrap();
        let original = c.run.join("shared-history/previous-history-v1");
        fs::rename(&c.root, &original).unwrap();
        let before = snapshot(&original);
        let foreign = Store::create_new(&c.root).unwrap();
        let png = c.seed.as_ref().unwrap().png.clone();
        foreign.add(123, "area", &png, &png).unwrap();
        drop(foreign);
        assert!(
            c.admit("A", &a).is_err(),
            "HANDLE volume/index/store_id mismatch"
        );
        assert_eq!(before, snapshot(&original));
        assert!(!c.run.join("A/consumed").exists());
    }
    #[test]
    fn exclusive_store_guard_still_blocks_open_owner() {
        let mut c = seeded();
        let a = c.issue("A").unwrap();
        let held = Store::open(&c.root).unwrap();
        let before = snapshot(&c.run.join("sentinels"));
        assert!(c.admit("A", &a).is_err());
        drop(held);
        assert_eq!(before, snapshot(&c.run.join("sentinels")));
        assert!(c.admit("A", &a).is_ok());
    }
}
pub struct Campaign {
    pub run: PathBuf,
    root: PathBuf,
    sources: BTreeMap<String, String>,
    candidate: String,
    seed: Option<Seed>,
    identity: Option<Identity>,
    manifest: String,
    seals: BTreeMap<String, String>,
    completed: Vec<String>,
    completion_seals: BTreeMap<String, String>,
    sessions: BTreeMap<String, String>,
    started: Instant,
}
impl Campaign {
    pub fn reserve() -> io::Result<Self> {
        let anchor = source().join("app/tests/out");
        check_dir(&anchor)?;
        let run = anchor.join(format!(
            "v2-handoff-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map_err(io::Error::other)?
                .as_nanos()
        ));
        fs::create_dir(&run)?;
        confined(&run, &anchor)?;
        for g in ["A", "B"] {
            let trace = run.join(g);
            fs::create_dir(&trace)?;
            for d in ["diagnostic", "webview-data"] {
                fs::create_dir(trace.join(d))?;
            }
            publish(
                &trace.join("diagnostic"),
                "owner-session",
                &serde_json::to_vec(
                    &serde_json::json!({"run":run,"generation":g,"owner_pid":std::process::id()}),
                )?,
            )?;
        }
        let mut sessions = BTreeMap::new();
        for g in ["A", "B"] {
            sessions.insert(
                g.into(),
                hash(&fs::read(
                    run.join(g).join("diagnostic/owner-session/receipt.json"),
                )?),
            );
        }
        fs::create_dir(run.join("shared-history"))?;
        let root = run.join("shared-history/history-v1");
        Ok(Self {
            run,
            root,
            sources: sources()?,
            candidate: hash(&fs::read(std::env::current_exe()?)?),
            seed: None,
            identity: None,
            manifest: String::new(),
            seals: BTreeMap::new(),
            completed: vec![],
            completion_seals: BTreeMap::new(),
            sessions,
            started: Instant::now(),
        })
    }
    fn fresh(&self) -> io::Result<()> {
        if self.started.elapsed().as_secs() > 120
            || self.sources != sources()?
            || self.candidate != hash(&fs::read(std::env::current_exe()?)?)
        {
            return Err(refuse("stale campaign/source/candidate drift"));
        }
        confined(&self.run, &source().join("app/tests/out"))?;
        for g in ["A", "B"] {
            confined(
                &self.run.join(g).join("diagnostic/owner-session"),
                &self.run,
            )?;
            if self.sessions.get(g)
                != Some(&hash(&fs::read(
                    self.run
                        .join(g)
                        .join("diagnostic/owner-session/receipt.json"),
                )?))
            {
                return Err(refuse("stale profile session"));
            }
        }
        Ok(())
    }
    pub fn seed(&mut self) -> io::Result<Seed> {
        self.fresh()?;
        if self.seed.is_some() {
            return Err(refuse("seed replay"));
        }
        let input = source().join("app/tests/out/v2-history-handoff-input-prepared");
        let png = fs::read(input.join("synthetic.png"))?;
        let pshot = fs::read(input.join("synthetic.pshot"))?;
        fs::create_dir(self.run.join("sentinels"))?;
        fs::write(self.run.join("sentinels/synthetic.pshot"), &pshot)?;
        fs::write(self.run.join("sentinels/foreign.png"), &png)?;
        // Seeder is an original-HANDLE owned, suspended-before-Job synthetic child.
        // A cannot be issued until wait + empty Job and parent exclusive readback.
        let seeder_exit = super::owner_process::run(&self.run, "S")?;
        let output = fs::read(self.run.join("seed-output/receipt.json"))?;
        let v: serde_json::Value = serde_json::from_slice(&output)?;
        if v["seeder_pid"] != seeder_exit["pid"] {
            return Err(refuse("seeder original identity"));
        }
        let ids: Vec<String> = serde_json::from_value(v["ids"].clone())?;
        let dates: Vec<i64> = serde_json::from_value(v["dates"].clone())?;
        let expected: Identity = serde_json::from_value(v["root"].clone())?;
        let admitted: BTreeMap<String, String> = serde_json::from_value(v["source"].clone())?;
        let t = v["seed_now"].as_i64().ok_or_else(|| refuse("seed clock"))?;
        if ids.len() != 3
            || dates
                != [
                    t.checked_sub(2 * RETENTION_MILLIS)
                        .ok_or_else(|| refuse("underflow"))?,
                    t,
                    t.checked_add(RETENTION_MILLIS)
                        .ok_or_else(|| refuse("overflow"))?,
                ]
            || admitted != self.sources
            || v["png_sha256"] != hash(&png)
            || v["pshot_sha256"] != hash(&pshot)
        {
            return Err(refuse("seeder manifest binding"));
        }
        self.fresh()?;
        let store = Store::open(&self.root)?;
        if observe(&store)? != expected || store.list(10)?.len() != 3 {
            return Err(refuse("seeder identity/count"));
        }
        for (id, at) in ids.iter().zip(dates.iter()) {
            let entry = store.read(id)?;
            if entry.original != png || entry.thumbnail != png || entry.record.captured_at != *at {
                return Err(refuse("seed readback"));
            }
        }
        drop(store);
        self.identity = Some(expected);
        let mut manifest = v;
        manifest["seeder_exit"] = seeder_exit;
        manifest["closed_parent_readback"] = true.into();
        let bytes = serde_json::to_vec(&manifest)?;
        self.manifest = hash(&bytes);
        publish(&self.run, "seed-manifest", &bytes)?;
        self.seed = Some(Seed {
            ids: ids.clone(),
            png: png.clone(),
        });
        Ok(Seed { ids, png })
    }
    pub fn issue(&mut self, g: &str) -> io::Result<Vec<u8>> {
        self.fresh()?;
        if self.seed.is_none()
            || self.seals.contains_key(g)
            || !(g == "A" && self.completed.is_empty() || g == "B" && self.completed == ["A"])
        {
            return Err(refuse("unfinished owner/future session/replay"));
        }
        let trace = self.run.join(g);
        confined(&trace, &self.run)?;
        confined(&trace.join("webview-data"), &self.run)?;
        let predecessor = if g == "A" {
            self.manifest.clone()
        } else {
            let digest = hash(&fs::read(self.run.join("A/exit/receipt.json"))?);
            if self.completion_seals.get("A") != Some(&digest) {
                return Err(refuse("original completion drift"));
            }
            digest
        };
        let r = Receipt {
            version: 1,
            run: self.run.to_string_lossy().into(),
            generation: g.into(),
            trace: trace.to_string_lossy().into(),
            udf: trace.join("webview-data").to_string_lossy().into(),
            nonce: format!(
                "{}-{g}-{}",
                self.run.file_name().unwrap().to_string_lossy(),
                now()?
            ),
            issued_ms: now()?,
            source: self.sources.clone(),
            candidate_sha256: self.candidate.clone(),
            root: self.identity.clone().unwrap(),
            manifest_sha256: self.manifest.clone(),
            predecessor,
        };
        let bytes = serde_json::to_vec(&r)?;
        publish(&trace, "handoff", &bytes)?;
        self.seals.insert(g.into(), hash(&bytes));
        Ok(bytes)
    }
    pub fn admit(&self, g: &str, b: &[u8]) -> io::Result<Store> {
        self.fresh()?;
        if b.len() > 32768 || self.seals.get(g) != Some(&hash(b)) {
            return Err(refuse("unadmitted sealed hash"));
        }
        let r: Receipt = serde_json::from_slice(b)?;
        let trace = self.run.join(g);
        if !matches!(g, "A" | "B")
            || r.version != 1
            || r.run != self.run.to_string_lossy()
            || r.generation != g
            || r.trace != trace.to_string_lossy()
            || r.udf != trace.join("webview-data").to_string_lossy()
            || r.source != self.sources
            || r.candidate_sha256 != self.candidate
            || r.root != *self.identity.as_ref().unwrap()
            || r.manifest_sha256 != self.manifest
            || r.issued_ms > now()?
            || now()?
                .checked_sub(r.issued_ms)
                .filter(|age| *age <= 120_000)
                .is_none()
        {
            return Err(refuse("receipt binding/session mismatch"));
        }
        if g == "B" && self.completed != ["A"] {
            return Err(refuse("unfinished owner"));
        }
        confined(&trace, &self.run)?;
        confined(&trace.join("webview-data"), &self.run)?;
        confined(&self.root, &self.run.join("shared-history"))?;
        if hash(&fs::read(self.run.join("seed-manifest/receipt.json"))?) != self.manifest
            || fs::read(trace.join("handoff/receipt.json"))? != b
        {
            return Err(refuse("publication/manifest drift"));
        }
        let s = Store::open(&self.root)?;
        if observe(&s)? != r.root {
            return Err(refuse("root substitution"));
        }
        let mut f = OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(trace.join("consumed"))?;
        f.write_all(hash(b).as_bytes())?;
        f.sync_all()?;
        publish(
            &trace,
            "actor-witness",
            &serde_json::to_vec(
                &serde_json::json!({"generation":g,"run":self.run,"pid":std::process::id(),"observed":observe(&s)?,"boundary":"isolated Store admission, NOT Tauri actor"}),
            )?,
        )?;
        Ok(s)
    }
    pub fn complete(&mut self, g: &str) -> io::Result<()> {
        self.fresh()?;
        if !matches!(g, "A" | "B") {
            return Err(refuse("completion generation"));
        }
        let trace = self.run.join(g);
        if !trace.join("consumed").is_file() || self.completed.iter().any(|s| s == g) {
            return Err(refuse("unadmitted/replayed completion"));
        }
        let proof = super::owner_process::run(&self.run, g)?;
        let mut proof = proof;
        proof["campaign_waited_ns"] = self.started.elapsed().as_nanos().to_string().into();
        let bytes = serde_json::to_vec(&proof)?;
        publish(&trace, "exit", &bytes)?;
        self.completion_seals.insert(g.into(), hash(&bytes));
        self.completed.push(g.into());
        Ok(())
    }
    pub fn report(&self) -> io::Result<()> {
        self.fresh()?;
        let input = source().join("app/tests/out/v2-history-handoff-input-prepared");
        for n in ["synthetic.pshot", "foreign.png"] {
            if fs::read(self.run.join("sentinels").join(n))?
                != fs::read(input.join(if n == "foreign.png" {
                    "synthetic.png"
                } else {
                    n
                }))?
            {
                return Err(refuse("sentinel changed"));
            }
        }
        publish(
            &self.run,
            "result",
            &serde_json::to_vec_pretty(
                &serde_json::json!({"source":self.sources,"candidate_test_binary":self.candidate,"completed":self.completed,"identity":self.identity,"manifest_sha256":self.manifest,"profiles":[self.run.join("A/webview-data"),self.run.join("B/webview-data")],"native_app_qualified":false,"purge_or_tick_claimed":false}),
            )?,
        )
    }
}
