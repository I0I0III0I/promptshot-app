// Optional versioned dressing: validate before any raster decode.
fn validate_background_document(d: &serde_json::Value) -> Result<(), String> {
    use base64::Engine;
    fn fields(v: &serde_json::Value, names: &[&str]) -> Result<(), String> {
        let o = v.as_object().ok_or("Invalid background object")?;
        if o.len() != names.len() || names.iter().any(|n| !o.contains_key(*n)) {
            return Err("Invalid background fields".into());
        }
        Ok(())
    }
    fn dim(w: f64, h: f64) -> Result<(), String> {
        if w < 1.0 || h < 1.0 || w > 16384.0 || h > 16384.0 || w * h > 67108864.0 {
            return Err("Invalid background output dimensions".into());
        }
        Ok(())
    }
    let shadow = match d.get("presentationShadow") {
        None => false,
        Some(v) => v.as_bool().ok_or("Invalid presentation shadow")?,
    };
    // Optional tuning; bounded so the reserved shadow footprint never changes.
    if let Some(style) = d.get("presentationShadowStyle") {
        fields(style, &["opacity", "blur", "offset"])?;
        let opacity = style["opacity"].as_f64().ok_or("Invalid shadow opacity")?;
        let blur = style["blur"].as_u64().ok_or("Invalid shadow blur")?;
        let offset = style["offset"].as_u64().ok_or("Invalid shadow offset")?;
        if !(0.0..=1.0).contains(&opacity) || !(1..=17).contains(&blur) || offset > 30 {
            return Err("Invalid presentation shadow style".into());
        }
    }
    let fallback = serde_json::json!({"version":1,"padding":0,"ratio":"auto","alignment":"center","fill":{"type":"solid","color":"#000000"}});
    let b = match d.get("background") {
        Some(b) => b,
        None if shadow => &fallback,
        None => return Ok(()),
    };
    let mut names = vec!["version", "padding", "ratio", "alignment", "fill"];
    if let Some(v) = b.get("autoBalance") {
        v.as_bool().ok_or("Invalid Auto Balance")?;
        names.push("autoBalance");
    }
    if let Some(v) = b.get("radius") {
        v.as_u64().filter(|r| *r <= 256).ok_or("Invalid background radius")?;
        names.push("radius");
    }
    if let Some(v) = b.get("angle") {
        v.as_u64().filter(|a| *a <= 359).ok_or("Invalid background angle")?;
        names.push("angle");
    }
    fields(b, &names)?;
    if b["version"] != 1 {
        return Err("Unsupported background version".into());
    }
    let p = b["padding"]
        .as_u64()
        .filter(|p| *p <= 16384)
        .ok_or("Invalid background padding")? as f64;
    let ratio = match b["ratio"].as_str() {
        Some("auto") => None,
        Some("1:1") => Some((1.0, 1.0)),
        Some("4:3") => Some((4.0, 3.0)),
        Some("16:9") => Some((16.0, 9.0)),
        Some("9:16") => Some((9.0, 16.0)),
        _ => return Err("Invalid background ratio".into()),
    };
    if !matches!(
        b["alignment"].as_str(),
        Some(
            "top-left"
                | "top"
                | "top-right"
                | "left"
                | "center"
                | "right"
                | "bottom-left"
                | "bottom"
                | "bottom-right"
        )
    ) {
        return Err("Invalid background alignment".into());
    }
    let fill = &b["fill"];
    match fill["type"].as_str() {
        Some("solid") => {
            fields(fill, &["type", "color"])?;
            let c = fill["color"].as_str().ok_or("Invalid background color")?;
            if c.len() != 7
                || !c.starts_with('#')
                || !c.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
            {
                return Err("Invalid background color".into());
            }
        }
        Some("preset") => {
            fields(fill, &["type", "id"])?;
            if !matches!(
                fill["id"].as_str(),
                Some(
                    "tide"
                        | "signal"
                        | "ember"
                        | "dawn"
                        | "lagoon"
                        | "iris"
                        | "flare"
                        | "mint"
                        | "graphite"
                        | "paper"
                        | "noir"
                        | "nuit-bleue"
                        | "nuit-rose"
                        | "braise"
                        | "glacier"
                        | "aube"
                        | "citron"
                        | "ocean"
                        | "prisme"
                        | "halo"
                )
            ) {
                return Err("Unknown background preset".into());
            }
        }
        Some("image") => {
            fields(fill, &["type", "w", "h", "ref", "fit"])?;
            let w = fill["w"].as_u64().ok_or("Invalid background width")?;
            let h = fill["h"].as_u64().ok_or("Invalid background height")?;
            dim(w as f64, h as f64)?;
            if w * h > 16777216 || !matches!(fill["fit"].as_str(), Some("cover" | "contain")) {
                return Err("Invalid background image policy".into());
            }
            let r = fill["ref"]
                .as_str()
                .filter(|r| r.len() <= 24 * 1024 * 1024)
                .ok_or("Invalid background bytes")?;
            let encoded = r
                .strip_prefix("data:image/png;base64,")
                .ok_or("Local background PNG required")?;
            let padding = if encoded.ends_with("==") {
                2
            } else if encoded.ends_with('=') {
                1
            } else {
                0
            };
            if encoded.len() % 4 != 0 || encoded.len() / 4 * 3 - padding > 16 * 1024 * 1024 {
                return Err("Background bytes exceed 16 MiB".into());
            }
            let bytes = base64::prelude::BASE64_STANDARD
                .decode(encoded)
                .map_err(|e| e.to_string())?;
            if bytes.len() > 16 * 1024 * 1024
                || base64::prelude::BASE64_STANDARD.encode(&bytes) != encoded
                || !bytes.starts_with(b"\x89PNG\r\n\x1a\n")
            {
                return Err("Invalid background PNG".into());
            }
            let mut offset = 8;
            let mut header = false;
            let mut data = false;
            let mut ended = false;
            while offset + 12 <= bytes.len() {
                let length =
                    u32::from_be_bytes(bytes[offset..offset + 4].try_into().unwrap()) as usize;
                let end = offset + 8 + length;
                let kind = &bytes[offset + 4..offset + 8];
                if end + 4 > bytes.len()
                    || !kind.iter().all(u8::is_ascii_alphabetic)
                    || kind == b"acTL"
                {
                    return Err("Invalid/animated background PNG".into());
                }
                let mut crc = 0xffffffffu32;
                for byte in &bytes[offset + 4..end] {
                    crc ^= *byte as u32;
                    for _ in 0..8 {
                        crc = if crc & 1 != 0 {
                            0xedb88320 ^ (crc >> 1)
                        } else {
                            crc >> 1
                        };
                    }
                }
                if crc ^ 0xffffffff != u32::from_be_bytes(bytes[end..end + 4].try_into().unwrap()) {
                    return Err("Invalid background PNG checksum".into());
                }
                if !header {
                    if kind != b"IHDR"
                        || length != 13
                        || u32::from_be_bytes(bytes[offset + 8..offset + 12].try_into().unwrap())
                            as u64
                            != w
                        || u32::from_be_bytes(bytes[offset + 12..offset + 16].try_into().unwrap())
                            as u64
                            != h
                    {
                        return Err("Invalid background PNG dimensions".into());
                    }
                    header = true;
                } else if kind == b"IHDR" {
                    return Err("Duplicate background PNG header".into());
                }
                if kind == b"IDAT" {
                    data = true;
                }
                offset = end + 4;
                if kind == b"IEND" {
                    if length != 0 || offset != bytes.len() {
                        return Err("Invalid background PNG end".into());
                    }
                    ended = true;
                    break;
                }
            }
            if !header || !data || !ended {
                return Err("Incomplete background PNG".into());
            }
        }
        _ => return Err("Invalid background fill".into()),
    }
    let dw = d["w"].as_u64().ok_or("Invalid canvas")? as f64;
    let dh = d["h"].as_u64().ok_or("Invalid canvas")? as f64;
    let (w, h) = if d["crop"].is_null() {
        (dw, dh)
    } else {
        let c = &d["crop"];
        fields(c, &["x", "y", "w", "h"])?;
        let x = c["x"].as_f64().ok_or("Invalid crop")?;
        let y = c["y"].as_f64().ok_or("Invalid crop")?;
        let w = c["w"].as_f64().ok_or("Invalid crop")?;
        let h = c["h"].as_f64().ok_or("Invalid crop")?;
        if w <= 0.0 || h <= 0.0 || (d.get("workspace").is_none() && (x < 0.0 || y < 0.0 || x + w > dw || y + h > dh)) {
            return Err("Invalid background crop".into());
        }
        ((x + w).floor() - x.ceil(), (y + h).floor() - y.ceil())
    };
    dim(w, h)?;
    let (sx, sy) = if shadow {
        (
            102.0,
            if d.get("background").is_some() {
                162.0
            } else {
                102.0
            },
        )
    } else {
        (0.0, 0.0)
    };
    let (mut ow, mut oh) = (w + sx + 2.0 * p, h + sy + 2.0 * p);
    if let Some((rw, rh)) = ratio {
        let k = (ow / rw).ceil().max((oh / rh).ceil());
        ow = k * rw;
        oh = k * rh;
    }
    dim(ow, oh)
}
