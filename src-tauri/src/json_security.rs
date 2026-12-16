//! Regression checks for JSON handling; never send malformed input to the live app.
#[cfg(test)]
mod tests {
    use serde::Deserialize;
    use serde_json::{Map, Value, value::RawValue};

    #[test]
    fn raw_value_from_map_cannot_inject_extra_fields() {
        let input = r#"{"$serde_json::private::RawValue":"1,\"role\":\"admin\""}"#;
        let map: Map<String, Value> = serde_json::from_str(input).unwrap();
        let raw = <&RawValue>::deserialize(&map);
        assert!(raw.is_err());
    }

    #[test]
    fn unicode_boolean_map_key_has_valid_utf8_error() {
        let error = serde_json::from_str::<std::collections::HashMap<bool, i32>>(r#"{"éx":1}"#).unwrap_err().to_string();
        assert!(std::str::from_utf8(error.as_bytes()).is_ok());
    }

    #[test]
    fn deeply_nested_external_json_is_rejected() {
        let input = format!("{}0{}", "[".repeat(512), "]".repeat(512));
        assert!(serde_json::from_str::<Value>(&input).is_err());
    }
}
