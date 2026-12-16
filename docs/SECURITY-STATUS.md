# Security maintenance — 1.19.4

The Windows dependency graph is queried against OSV before release. JavaScript
lockfiles for the app and the legacy installer are included. The check fails on
known vulnerability advisories and on incomplete/unavailable database responses.
Informational maintenance advisories are displayed separately, never reported
as fixed vulnerabilities.

## Resolved

- `serde_json` is constrained to 1.0.157 or newer in both Rust manifests.
- JavaScript overrides require patched `semver` and `source-map-js` versions;
  the legacy installer also requires Vite 7.3.8 or newer in the 7.x line.
- The unused AVIF encoder has been disabled, removing `ravif`, `rav1e` and
  `paste` from the Windows build. AVIF decoding was not enabled by the old
  `image` defaults. Other default image formats remain available.
- Automatic and manual update checks share a request lock and retry schedule.
  GitHub's numeric Retry-After and exhausted-rate-limit reset headers extend the
  exponential delay. Success clears failure history. UI confirmation and package
  SHA-256 verification remain in place.

## Informational dependencies still requiring migration

`chrono` and `chrono-tz` have unmaintained advisories, not patched-version
security advisories. They are used by calendar parsing/recurrence, and `chrono`
also enters through WMI. Updating their current release line cannot remove
these advisories. This security patch retains calendar compatibility and runs
the calendar tests rather than suppressing the warnings or removing features.
A coordinated migration of calendar recurrence and WMI dependencies is still
required. OSV prints these warnings on every release check.

## Signing

Release binaries are not Authenticode-signed without a trusted code-signing
certificate/service. Hash verification does not replace a trusted signature.
This release does not claim to fix Smart App Control reputation blocks. No
self-signed certificate is installed and no Windows protection is disabled.

Defender definition freshness is a property of each user's Windows installation;
the app does not change security policies on users' computers.
