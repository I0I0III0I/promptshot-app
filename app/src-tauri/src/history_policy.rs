//! Pure history metadata policy. No IO, ownership attestation or deletion authority.

/// Untrusted minimal envelope, not the final on-disk record schema.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct RecordInput<'a> {
    pub version: u32,
    pub store_id: &'a str,
    pub entry_id: &'a str,
    pub captured_at: TimestampInput,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RecordError {
    UnsupportedVersion,
    InvalidId,
    StoreMismatch,
    EntryMismatch,
    InvalidCapture,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ValidatedRecord<'a> {
    store_id: &'a str,
    entry_id: &'a str,
    captured_at: i64,
}
impl<'a> ValidatedRecord<'a> {
    pub fn store_id(&self) -> &'a str {
        self.store_id
    }
    pub fn entry_id(&self) -> &'a str {
        self.entry_id
    }
    pub fn captured_at_millis(&self) -> i64 {
        self.captured_at
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RecordDecision {
    Valid(RetentionDecision),
    KeepInvalidRecord(RecordError),
}

/// Validate the minimal metadata envelope only, not assets or filesystem ownership.
/// Expected identities are injected by the future storage adapter, never inferred
/// from a caller path. Unknown versions and malformed records remain preserved.
pub fn validate_record<'a>(
    store: &str,
    entry: &str,
    input: RecordInput<'a>,
) -> Result<ValidatedRecord<'a>, RecordError> {
    if input.version != 1 {
        return Err(RecordError::UnsupportedVersion);
    }
    for id in [store, entry, input.store_id, input.entry_id] {
        validate_id(id).map_err(|_| RecordError::InvalidId)?;
    }
    if input.store_id != store {
        return Err(RecordError::StoreMismatch);
    }
    if input.entry_id != entry {
        return Err(RecordError::EntryMismatch);
    }
    let captured_at = valid_millis(input.captured_at).ok_or(RecordError::InvalidCapture)?;
    Ok(ValidatedRecord {
        store_id: input.store_id,
        entry_id: input.entry_id,
        captured_at,
    })
}
pub fn assess_record(
    policy: &RetentionPolicy,
    store: &str,
    entry: &str,
    input: RecordInput<'_>,
) -> RecordDecision {
    match validate_record(store, entry, input) {
        Ok(record) => RecordDecision::Valid(
            policy.evaluate(TimestampInput::UnixMillis(record.captured_at as i128)),
        ),
        Err(error) => RecordDecision::KeepInvalidRecord(error),
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum IdError {
    NonCanonical,
}

/// Strict canonical token validation only: no trim, decode or case repair.
pub fn validate_id(id: &str) -> Result<(), IdError> {
    if id.len() == 32
        && id
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    {
        Ok(())
    } else {
        Err(IdError::NonCanonical)
    }
}

/// Decoder boundary: integer UTC Unix milliseconds, with supported domain
/// 0..=i64::MAX. Missing/fractional/nonfinite/string values and integers that
/// cannot be represented in i128 must map to Invalid without repair.
/// This module deliberately does not implement JSON parsing.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TimestampInput {
    UnixMillis(i128),
    Invalid,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RetentionDecision {
    Keep,
    Expired,
    KeepWithAnomaly(TimeAnomaly),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TimeAnomaly {
    InvalidNow,
    InvalidCapture,
    FutureCapture,
    ArithmeticOverflow,
}

/// Fixed 30 durations of 24 hours, independent of DST or calendar months.
pub const RETENTION_MILLIS: i64 = 2_592_000_000;

// Supported domain is exactly nonnegative i64 Unix milliseconds.
fn valid_millis(input: TimestampInput) -> Option<i64> {
    match input {
        TimestampInput::UnixMillis(value) => i64::try_from(value).ok().filter(|v| *v >= 0),
        TimestampInput::Invalid => None,
    }
}

/// One immutable injected instant per batch; no host clock is consulted.
pub struct RetentionPolicy {
    now: Option<i64>,
}
impl RetentionPolicy {
    pub fn new(now: TimestampInput) -> Self {
        Self {
            now: valid_millis(now),
        }
    }
    /// Age classification only: Expired does not authorize any deletion.
    pub fn evaluate(&self, captured_at: TimestampInput) -> RetentionDecision {
        let Some(now) = self.now else {
            return RetentionDecision::KeepWithAnomaly(TimeAnomaly::InvalidNow);
        };
        let Some(at) = valid_millis(captured_at) else {
            return RetentionDecision::KeepWithAnomaly(TimeAnomaly::InvalidCapture);
        };
        if at > now {
            return RetentionDecision::KeepWithAnomaly(TimeAnomaly::FutureCapture);
        }
        match now.checked_sub(at) {
            Some(age) if age > RETENTION_MILLIS => RetentionDecision::Expired,
            Some(_) => RetentionDecision::Keep,
            None => RetentionDecision::KeepWithAnomaly(TimeAnomaly::ArithmeticOverflow),
        }
    }
}
