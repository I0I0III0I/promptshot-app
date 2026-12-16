#[path = "../../src-tauri/src/history_policy.rs"]
pub mod history_policy;
#[path = "../../src-tauri/src/history_store.rs"]
pub mod history_store;

#[cfg(test)]
mod acl_tests;
#[cfg(test)]
mod capacity_tests;
#[cfg(test)]
mod crash_tests;
#[cfg(test)]
mod purge_safety_tests;
#[cfg(test)]
mod purge_tests;
#[cfg(test)]
mod safety_tests;

#[cfg(test)]
pub(crate) mod tests {
    use super::history_store::*;
    use std::{
        fs,
        path::PathBuf,
        sync::atomic::{AtomicU64, Ordering},
    };
    static NEXT: AtomicU64 = AtomicU64::new(0);
    pub(crate) fn fixture(label: &str) -> PathBuf {
        let base = std::env::var_os("V2_PURGE_FIXTURES")
            .map(PathBuf::from)
            .unwrap_or_else(|| {
                PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                    .parent()
                    .unwrap()
                    .join("out/v2-history-store-capacity/fixtures")
            });
        fs::create_dir_all(&base).unwrap();
        let path = base.join(format!(
            "{}-{}-{}-{}",
            label,
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&path).unwrap();
        path
    }
    pub(crate) fn png() -> Vec<u8> {
        let mut bytes = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut bytes, 1, 1);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            encoder
                .write_header()
                .unwrap()
                .write_image_data(&[12, 34, 56, 255])
                .unwrap();
        }
        bytes
    }
    #[test]
    fn concurrent_store_open_is_excluded() {
        let parent = fixture("exclusive-open");
        let root = parent.join("store");
        drop(Store::create_new(&root).unwrap());
        let first = Store::open(&root).unwrap();
        assert!(
            Store::open(&root).is_err(),
            "independent writers must not bypass the mutex"
        );
        drop(first);
        assert!(Store::open(&root).is_ok());
    }
    #[test]
    fn exclusive_creation_roundtrip_and_directory_locks() {
        let parent = fixture("roundtrip");
        let root = parent.join("store");
        let store = Store::create_new(&root).unwrap();
        assert!(Store::create_new(&root).is_err());
        assert!(fs::rename(&root, parent.join("moved")).is_err());
        assert!(fs::rename(&parent, parent.with_extension("moved")).is_err());
        let image = png();
        let id = store.add(123, "area", &image, &image).unwrap();
        assert_eq!(store.list(10).unwrap().len(), 1);
        let entry = store.read(&id).unwrap();
        assert_eq!(entry.record.captured_at, 123);
        assert_eq!(entry.original, image);
        assert!(fs::rename(root.join("entries"), root.join("moved-entries")).is_err());
        drop(store);
        let reopened = Store::open(&root).unwrap();
        assert_eq!(reopened.read(&id).unwrap().original, image);
    }
}
