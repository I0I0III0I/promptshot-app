#[path = "../src-tauri/src/history_policy.rs"]
mod history_policy;
use history_policy::*;

const STORE: &str = "11111111111111111111111111111111";
const ENTRY: &str = "22222222222222222222222222222222";
fn record() -> RecordInput<'static> {
    RecordInput {
        version: 1,
        store_id: STORE,
        entry_id: ENTRY,
        captured_at: TimestampInput::UnixMillis(0),
    }
}

#[test]
fn valid_record_keeps_original_capture_timestamp_across_assessments() {
    let original = record();
    let validated = validate_record(STORE, ENTRY, original).expect("valid metadata");
    assert_eq!(validated.store_id(), STORE);
    assert_eq!(validated.entry_id(), ENTRY);
    assert_eq!(validated.captured_at_millis(), 0);
    assert_eq!(
        assess_record(
            &RetentionPolicy::new(TimestampInput::UnixMillis(2_592_000_000)),
            STORE,
            ENTRY,
            original
        ),
        RecordDecision::Valid(RetentionDecision::Keep)
    );
    assert_eq!(
        assess_record(
            &RetentionPolicy::new(TimestampInput::UnixMillis(2_592_000_001)),
            STORE,
            ENTRY,
            original
        ),
        RecordDecision::Valid(RetentionDecision::Expired)
    );
    assert_eq!(validated.captured_at_millis(), 0);
    assert_eq!(original.captured_at, TimestampInput::UnixMillis(0));
}

#[test]
fn invalid_record_metadata_is_explicitly_kept() {
    let policy = RetentionPolicy::new(TimestampInput::UnixMillis(i64::MAX as i128));
    for (input, expected) in [
        (
            RecordInput {
                version: 0,
                ..record()
            },
            RecordError::UnsupportedVersion,
        ),
        (
            RecordInput {
                version: 2,
                ..record()
            },
            RecordError::UnsupportedVersion,
        ),
        (
            RecordInput {
                version: u32::MAX,
                ..record()
            },
            RecordError::UnsupportedVersion,
        ),
        (
            RecordInput {
                store_id: "../store",
                ..record()
            },
            RecordError::InvalidId,
        ),
        (
            RecordInput {
                entry_id: "id:stream",
                ..record()
            },
            RecordError::InvalidId,
        ),
        (
            RecordInput {
                store_id: ENTRY,
                ..record()
            },
            RecordError::StoreMismatch,
        ),
        (
            RecordInput {
                entry_id: STORE,
                ..record()
            },
            RecordError::EntryMismatch,
        ),
        (
            RecordInput {
                captured_at: TimestampInput::Invalid,
                ..record()
            },
            RecordError::InvalidCapture,
        ),
        (
            RecordInput {
                captured_at: TimestampInput::UnixMillis(-1),
                ..record()
            },
            RecordError::InvalidCapture,
        ),
        (
            RecordInput {
                captured_at: TimestampInput::UnixMillis(i128::MAX),
                ..record()
            },
            RecordError::InvalidCapture,
        ),
    ] {
        assert_eq!(validate_record(STORE, ENTRY, input), Err(expected));
        assert_eq!(
            assess_record(&policy, STORE, ENTRY, input),
            RecordDecision::KeepInvalidRecord(expected)
        );
    }
    for (store, entry) in [
        ("../store", ENTRY),
        (STORE, "%2e%2e"),
        ("1111111111111111111111111111111A", ENTRY),
    ] {
        assert_eq!(
            assess_record(&policy, store, entry, record()),
            RecordDecision::KeepInvalidRecord(RecordError::InvalidId)
        );
    }
}

#[test]
fn future_record_is_not_repaired_or_rejected_as_old() {
    let input = RecordInput {
        captured_at: TimestampInput::UnixMillis(1),
        ..record()
    };
    assert_eq!(
        validate_record(STORE, ENTRY, input)
            .unwrap()
            .captured_at_millis(),
        1
    );
    assert_eq!(
        assess_record(
            &RetentionPolicy::new(TimestampInput::UnixMillis(0)),
            STORE,
            ENTRY,
            input
        ),
        RecordDecision::Valid(RetentionDecision::KeepWithAnomaly(
            TimeAnomaly::FutureCapture
        ))
    );
    assert_eq!(
        assess_record(
            &RetentionPolicy::new(TimestampInput::UnixMillis(1)),
            STORE,
            ENTRY,
            input
        ),
        RecordDecision::Valid(RetentionDecision::Keep)
    );
}

#[test]
fn opaque_ids_accept_only_exact_lowercase_ascii_hex() {
    assert_eq!(validate_id("0123456789abcdef0123456789abcdef"), Ok(()));
    assert_eq!(validate_id("00000000000000000000000000000000"), Ok(()));
    assert_eq!(validate_id("ffffffffffffffffffffffffffffffff"), Ok(()));
    for bad in [
        "",
        ".",
        "..",
        "../capture",
        "..\\capture",
        "/absolute",
        "C:\\absolute",
        "C:relative",
        "\\\\server\\share",
        "\\\\?\\C:\\x",
        "\\\\.\\device",
        "id:stream",
        "%2e%2e",
        "%2f",
        "%5c",
        "%252e%252e",
        "CON",
        "NUL",
        "capture.pshot",
        "capture.PSHOT",
        "0123456789ABCDEF0123456789ABCDEF",
        "0123456789abcdef0123456789abcde",
        "0123456789abcdef0123456789abcdef0",
        "0123456789abcdef0123456789abcdeg",
        "0123456789abcdef0123456789abcdef ",
        "0123456789abcdef0123456789abcdef.",
        " 0123456789abcdef0123456789abcdef",
        "0123456789abcdef0123456789abcde\0",
        "０123456789abcdef0123456789abcdef",
        "0123456789abcdef0123456789abcde/",
        "0123456789abcdef0123456789abcde:",
        "0123456789abcdef0123456789abcde\\",
        "0123456789abcdef0123456789abcde\n",
    ] {
        assert_eq!(
            validate_id(bad),
            Err(IdError::NonCanonical),
            "accepted {bad:?}"
        );
    }
    // Every byte position must be checked; no prefix/suffix-only validation.
    for index in 0..32 {
        for invalid in [b'G', b'A', b'/', b'\\', b':', 0, b' ', b'.', b'%', 255] {
            let mut bytes = [b'a'; 32];
            bytes[index] = invalid;
            let text = String::from_utf8_lossy(&bytes);
            assert!(validate_id(&text).is_err(), "accepted {text:?}");
        }
    }
}

#[test]
fn anomalous_dates_are_kept_without_repair() {
    let policy = RetentionPolicy::new(TimestampInput::UnixMillis(10_000_000_000));
    for at in [
        TimestampInput::Invalid,
        TimestampInput::UnixMillis(-1),
        TimestampInput::UnixMillis(i128::MIN),
        TimestampInput::UnixMillis(i128::MAX),
        TimestampInput::UnixMillis(i64::MAX as i128 + 1),
    ] {
        assert_eq!(
            policy.evaluate(at),
            RetentionDecision::KeepWithAnomaly(TimeAnomaly::InvalidCapture)
        );
    }
    assert_eq!(
        policy.evaluate(TimestampInput::UnixMillis(10_000_000_001)),
        RetentionDecision::KeepWithAnomaly(TimeAnomaly::FutureCapture)
    );
    assert_eq!(
        policy.evaluate(TimestampInput::UnixMillis(i64::MAX as i128)),
        RetentionDecision::KeepWithAnomaly(TimeAnomaly::FutureCapture)
    );
}

#[test]
fn invalid_clock_keeps_even_old_entries() {
    for now in [
        TimestampInput::Invalid,
        TimestampInput::UnixMillis(-1),
        TimestampInput::UnixMillis(i128::MIN),
        TimestampInput::UnixMillis(i128::MAX),
        TimestampInput::UnixMillis(i64::MAX as i128 + 1),
    ] {
        assert_eq!(
            RetentionPolicy::new(now).evaluate(TimestampInput::UnixMillis(0)),
            RetentionDecision::KeepWithAnomaly(TimeAnomaly::InvalidNow)
        );
    }
}

#[test]
fn epoch_integer_limits_and_injected_batch_time_do_not_wrap() {
    let epoch = RetentionPolicy::new(TimestampInput::UnixMillis(0));
    assert_eq!(
        epoch.evaluate(TimestampInput::UnixMillis(0)),
        RetentionDecision::Keep
    );
    assert_eq!(
        epoch.evaluate(TimestampInput::UnixMillis(1)),
        RetentionDecision::KeepWithAnomaly(TimeAnomaly::FutureCapture)
    );
    let limit = RetentionPolicy::new(TimestampInput::UnixMillis(i64::MAX as i128));
    assert_eq!(
        limit.evaluate(TimestampInput::UnixMillis(0)),
        RetentionDecision::Expired
    );
    assert_eq!(
        limit.evaluate(TimestampInput::UnixMillis(i64::MAX as i128)),
        RetentionDecision::Keep
    );
    let captured = TimestampInput::UnixMillis(0);
    let batch = RetentionPolicy::new(TimestampInput::UnixMillis(2_592_000_000));
    for _ in 0..100 {
        assert_eq!(batch.evaluate(captured), RetentionDecision::Keep);
    }
    assert_eq!(
        RetentionPolicy::new(TimestampInput::UnixMillis(2_592_000_001)).evaluate(captured),
        RetentionDecision::Expired
    );
}

#[test]
fn rolling_boundary_is_inclusive_only_through_exactly_thirty_days() {
    let now = 10_000_000_000i128;
    let policy = RetentionPolicy::new(TimestampInput::UnixMillis(now));
    for (offset, expected) in [
        (-1, RetentionDecision::Keep),
        (0, RetentionDecision::Keep),
        (1, RetentionDecision::Expired),
    ] {
        assert_eq!(
            policy.evaluate(TimestampInput::UnixMillis(now - 2_592_000_000 - offset)),
            expected
        );
    }
}
