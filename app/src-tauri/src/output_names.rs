//! User-visible output names; internal stores and diagnostics keep opaque identities.
use std::time::{SystemTime, UNIX_EPOCH};
use windows_sys::Win32::{
    Foundation::{FILETIME, SYSTEMTIME},
    System::Time::{FileTimeToSystemTime, SystemTimeToTzSpecificLocalTime},
};

pub(crate) fn file_name(at: SystemTime, ext: &str) -> Result<String, String> {
    file_name_in(at, ext, std::ptr::null())
}
// A null zone means the Windows user's configured local zone, not UTC.
fn file_name_in(
    at: SystemTime,
    ext: &str,
    zone: *const windows_sys::Win32::System::Time::TIME_ZONE_INFORMATION,
) -> Result<String, String> {
    let t = at
        .duration_since(UNIX_EPOCH)
        .map_err(|_| "Date avant 1970 non prise en charge")?;
    let ticks = u64::try_from(t.as_nanos() / 100)
        .ok()
        .and_then(|v| v.checked_add(116_444_736_000_000_000))
        .ok_or("Date hors limites")?;
    let ft = FILETIME {
        dwLowDateTime: ticks as u32,
        dwHighDateTime: (ticks >> 32) as u32,
    };
    let (mut utc, mut local): (SYSTEMTIME, SYSTEMTIME) =
        unsafe { (std::mem::zeroed(), std::mem::zeroed()) };
    if unsafe { FileTimeToSystemTime(&ft, &mut utc) } == 0
        || unsafe { SystemTimeToTzSpecificLocalTime(zone, &utc, &mut local) } == 0
    {
        return Err("Conversion heure locale impossible".into());
    }
    format_local(&local, ext)
}
fn format_local(local: &SYSTEMTIME, ext: &str) -> Result<String, String> {
    if ext.is_empty() || !ext.bytes().all(|b| b.is_ascii_alphanumeric()) {
        return Err("Extension de sortie invalide".into());
    }
    Ok(format!(
        "PromptShot - {:04}-{:02}-{:02} {:02}-{:02}-{:02}.{ext}",
        local.wYear, local.wMonth, local.wDay, local.wHour, local.wMinute, local.wSecond
    ))
}
/// Persist a newly generated user output. This is NOT Save on an existing project.
pub(crate) fn write_unique(
    dir: &std::path::Path,
    name: &str,
    bytes: &[u8],
) -> Result<std::path::PathBuf, String> {
    use std::io::Write;
    if name.is_empty()
        || name
            .chars()
            .any(|c| c.is_control() || "<>:\"/\\|?*".contains(c))
    {
        return Err("Nom de sortie invalide".into());
    }
    let (stem, ext) = name.rsplit_once('.').ok_or("Extension absente")?;
    let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(|e| e.to_string())?;
    tmp.write_all(bytes)
        .and_then(|_| tmp.as_file().sync_all())
        .map_err(|e| e.to_string())?;
    for n in 1..=10000 {
        let path = dir.join(if n == 1 {
            name.to_owned()
        } else {
            format!("{stem} ({n}).{ext}")
        });
        match tmp.persist_noclobber(&path) {
            Ok(_) => return Ok(path),
            Err(e) if e.error.kind() == std::io::ErrorKind::AlreadyExists => tmp = e.file,
            Err(e) => return Err(e.error.to_string()),
        }
    }
    Err("Trop de collisions de noms".into())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn injected_timezones_cross_calendar_boundaries_without_changing_global_zone() {
        use windows_sys::Win32::System::Time::TIME_ZONE_INFORMATION;
        let east = TIME_ZONE_INFORMATION {
            Bias: -60,
            ..unsafe { std::mem::zeroed() }
        };
        let west = TIME_ZONE_INFORMATION {
            Bias: 60,
            ..unsafe { std::mem::zeroed() }
        };
        assert_eq!(
            file_name_in(UNIX_EPOCH, "png", &east).unwrap(),
            "PromptShot - 1970-01-01 01-00-00.png"
        );
        assert_eq!(
            file_name_in(UNIX_EPOCH, "pshot", &west).unwrap(),
            "PromptShot - 1969-12-31 23-00-00.pshot"
        );
        assert!(file_name(UNIX_EPOCH - std::time::Duration::from_secs(1), "png").is_err());
        assert!(file_name(SystemTime::now(), "jpg")
            .unwrap()
            .ends_with(".jpg"));
    }
    #[test]
    fn same_second_concurrent_outputs_never_overwrite() {
        let dir = tempfile::tempdir().unwrap();
        let barrier = std::sync::Barrier::new(24);
        let paths = std::thread::scope(|scope| {
            let jobs = (0..24)
                .map(|n| {
                    let barrier = &barrier;
                    let dir = dir.path();
                    scope.spawn(move || {
                        barrier.wait();
                        let path = write_unique(dir, "PromptShot - 2026-11-04 10-45-32.png", &[n])
                            .unwrap();
                        (path, n)
                    })
                })
                .collect::<Vec<_>>();
            jobs.into_iter()
                .map(|j| j.join().unwrap())
                .collect::<Vec<_>>()
        });
        assert_eq!(
            paths
                .iter()
                .map(|(p, _)| p)
                .collect::<std::collections::HashSet<_>>()
                .len(),
            24
        );
        for (p, n) in paths {
            assert_eq!(std::fs::read(p).unwrap(), vec![n]);
        }
    }
    #[test]
    fn invalid_extensions_are_refused_without_path_interpretation() {
        let local: SYSTEMTIME = unsafe { std::mem::zeroed() };
        for ext in [
            "",
            ".png",
            "../png",
            "png:secret",
            "png/child",
            "png\\child",
        ] {
            assert!(format_local(&local, ext).is_err(), "{ext}");
        }
    }
    #[test]
    fn injected_local_second_and_extensions_are_windows_safe() {
        let local = SYSTEMTIME {
            wYear: 2026,
            wMonth: 11,
            wDay: 4,
            wHour: 10,
            wMinute: 45,
            wSecond: 32,
            ..unsafe { std::mem::zeroed() }
        };
        for ext in ["png", "jpg", "pshot", "txt", "csv", "webp"] {
            assert_eq!(
                format_local(&local, ext).unwrap(),
                format!("PromptShot - 2026-11-04 10-45-32.{ext}")
            );
        }
    }
}
