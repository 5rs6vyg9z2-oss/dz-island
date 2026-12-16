//! Pure scheduling policy, shared by automatic and manual update checks.
pub fn delay_seconds(failures: u32, retry_after: Option<u64>, reset: Option<u64>, now: u64) -> u64 {
    let backoff = (60u64 << failures.saturating_sub(1).min(6)).min(3600);
    backoff.max(retry_after.unwrap_or(0)).max(reset.map(|at| at.saturating_sub(now).saturating_add(1)).unwrap_or(0))
}

#[derive(Default)]
pub struct RetrySchedule {
    failures: u32,
    until: Option<std::time::Instant>,
}

impl RetrySchedule {
    pub fn remaining(&self) -> Option<std::time::Duration> {
        self.until.and_then(|at| at.checked_duration_since(std::time::Instant::now()))
    }
    pub fn failed(&mut self, retry_after: Option<u64>, reset: Option<u64>, now: u64) {
        self.failures = self.failures.saturating_add(1);
        let delay = delay_seconds(self.failures, retry_after, reset, now);
        // Invalid headers must not overflow Instant or permanently disable checks.
        self.until = std::time::Instant::now().checked_add(std::time::Duration::from_secs(delay));
        if self.until.is_none() {
            self.until = std::time::Instant::now().checked_add(std::time::Duration::from_secs(3600));
        }
    }
    pub fn succeeded(&mut self) { *self = Self::default(); }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn failures_back_off_until_an_hour() {
        assert_eq!(delay_seconds(1, None, None, 0), 60);
        assert_eq!(delay_seconds(2, None, None, 0), 120);
        assert_eq!(delay_seconds(3, None, None, 0), 240);
        assert_eq!(delay_seconds(u32::MAX, None, None, 0), 3600);
    }
    #[test]
    fn github_headers_cannot_shorten_backoff() {
        assert_eq!(delay_seconds(1, Some(600), None, 1000), 600);
        assert_eq!(delay_seconds(1, Some(30), Some(4600), 1000), 3601);
        assert_eq!(delay_seconds(3, Some(1), Some(900), 1000), 240);
    }
    #[test]
    fn success_resets_retry_state() {
        let mut schedule = RetrySchedule::default();
        schedule.failed(Some(600), None, 0);
        assert!(schedule.remaining().unwrap().as_secs() >= 599);
        schedule.succeeded();
        assert!(schedule.remaining().is_none());
        assert_eq!(schedule.failures, 0);
    }
    #[test]
    fn oversized_headers_do_not_panic_or_remove_the_wait() {
        let mut schedule = RetrySchedule::default();
        schedule.failed(Some(u64::MAX), Some(u64::MAX), 0);
        assert!(schedule.remaining().is_some());
    }
}
