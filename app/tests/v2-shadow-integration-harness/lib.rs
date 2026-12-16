#![allow(dead_code)]
use serde::Serialize;
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::{SystemTime, UNIX_EPOCH},
};
#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Area,
    Window,
}
impl Mode {
    fn parse(s: &str) -> Option<Self> {
        match s {
            "area" => Some(Self::Area),
            "window" => Some(Self::Window),
            _ => None,
        }
    }
}
#[derive(Clone)]
pub struct Monitor {
    index: usize,
    name: String,
    primary: bool,
    x: i32,
    y: i32,
    w: i32,
    h: i32,
    scale: f64,
}
impl Monitor {
    fn contains(&self, x: i32, y: i32) -> bool {
        x >= self.x && y >= self.y && x < self.x + self.w && y < self.y + self.h
    }
}
mod history_store {
    pub struct Record {
        pub mode: String,
        pub captured_at: i64,
        pub width: u32,
        pub height: u32,
    }
    pub struct Entry {
        pub record: Record,
        pub original: Vec<u8>,
        pub thumbnail: Vec<u8>,
    }
}
include!(concat!(env!("OUT_DIR"), "/exact_quick.rs"));
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_metadata_and_bytes_survive_close_restore_pin_and_eviction() {
        for shadow in [None, Some(false), Some(true)] {
            let st = QuickState::default();
            let mut capture = item(7);
            capture.presentation_shadow = shadow;
            let original = capture.png.clone();
            let thumb = capture.thumb.clone();
            let mon = capture.monitor.clone();
            st.items.lock().unwrap().push(capture);
            let info = serde_json::to_value(st.info(7).unwrap()).unwrap();
            assert_eq!(
                info.get("presentationShadow"),
                shadow.map(serde_json::Value::Bool).as_ref()
            );
            st.pin_editor("editor-1", st.editor_snapshot(7).unwrap());
            let capture = st.items.lock().unwrap().pop().unwrap();
            remember_closed(&st, capture);
            assert!(restore_closed(&st, &[mon], (0, 0)).unwrap());
            assert_eq!(serde_json::to_value(st.info(7).unwrap()).unwrap(), info);
            assert!(Arc::ptr_eq(&st.items.lock().unwrap()[0].png, &original));
            assert!(Arc::ptr_eq(&st.items.lock().unwrap()[0].thumb, &thumb));
            st.items.lock().unwrap().clear();
            st.closed.lock().unwrap().clear();
            assert_eq!(serde_json::to_value(st.info(7).unwrap()).unwrap(), info);
            assert_eq!(st.editor_original("editor-1").unwrap(), *original);
            assert_eq!(st.image(7, false).unwrap(), *thumb);
            st.forget_editor("editor-1");
            assert!(st.info(7).is_none());
        }
    }
    #[test]
    fn disk_history_restore_is_original_only_not_a_new_window_ui_default() {
        let st = QuickState::default();
        let id = restore_history_snapshot(
            &st,
            history_store::Entry {
                record: history_store::Record {
                    mode: "window".into(),
                    captured_at: 1000,
                    width: 4,
                    height: 3,
                },
                original: vec![7; 12],
                thumbnail: vec![7; 3],
            },
            &[item(1).monitor],
            (0, 0),
        )
        .unwrap();
        assert!(serde_json::to_value(st.info(id).unwrap())
            .unwrap()
            .get("presentationShadow")
            .is_none());
        assert_eq!(st.image(id, true).unwrap(), vec![7; 12]);
    }
}
