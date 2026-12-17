pub fn unpack(
    data: &[u8],
    width: usize,
    height: usize,
    pitch: usize,
) -> Result<Vec<u8>, &'static str> {
    let row = width.checked_mul(4).ok_or("overflow")?;
    if pitch < row || data.len() < pitch.checked_mul(height).ok_or("overflow")? {
        return Err("short layout");
    }
    let mut result = Vec::with_capacity(row.checked_mul(height).ok_or("overflow")?);
    for y in 0..height {
        for x in 0..width {
            let p = &data[y * pitch + x * 4..][..4];
            let q = if p[3] == 0 {
                [0, 0, 0, 0]
            } else {
                [p[2], p[1], p[0], p[3]]
            };
            result.extend_from_slice(&q);
        }
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pitched_bgra_and_transparent_rgb() {
        let source = [
            10, 20, 30, 255, 91, 82, 73, 0, 99, 99, 99, 99, 5, 6, 7, 128, 8, 9, 10, 255, 88, 88,
            88, 88,
        ];
        assert_eq!(
            unpack(&source, 2, 2, 12).unwrap(),
            vec![30, 20, 10, 255, 0, 0, 0, 0, 7, 6, 5, 128, 10, 9, 8, 255]
        );
    }
}
