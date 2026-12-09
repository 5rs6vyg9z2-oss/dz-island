// Firmware identity takes precedence over power supplies such as desktop UPS units.
pub fn classify(chassis: &[u16], system_type: Option<u16>) -> &'static str {
    if chassis.iter().any(|v| matches!(v, 8 | 9 | 10 | 11 | 14 | 30 | 31 | 32)) {
        "notebook"
    } else if chassis.iter().any(|v| matches!(v, 3 | 4 | 5 | 6 | 7 | 13 | 15 | 16 | 17 | 23 | 24 | 35 | 36)) {
        "desktop"
    } else {
        match system_type {
            Some(2) => "notebook",
            Some(1 | 3 | 4 | 5 | 6 | 7 | 8) => "desktop",
            _ => "unknown",
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn firmware_identity() {
        assert_eq!(classify(&[3], Some(2)), "desktop");
        assert_eq!(classify(&[10], Some(1)), "notebook");
        assert_eq!(classify(&[31], None), "notebook");
        assert_eq!(classify(&[], Some(2)), "notebook");
        assert_eq!(classify(&[2], Some(1)), "desktop");
        assert_eq!(classify(&[2], None), "unknown");
    }
}
