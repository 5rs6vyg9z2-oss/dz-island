# Desktop and notebook controls

The island reads `Win32_SystemEnclosure.ChassisTypes` and falls back to
`Win32_ComputerSystem.PCSystemType`. Firmware identification is cached for the
process lifetime. A desktop UPS does not change the computer classification.
If the firmware cannot identify the computer, existing power controls remain.

On desktops the battery saver action opens audio input/output controls. On
notebooks battery saver remains available. Existing button order and visibility
preferences are preserved.

The audio panel enumerates active Windows render/capture endpoints, highlights
the console default and changes the selected endpoint for console, multimedia
and communications roles. Input and output selections are independent. Device
lists refresh every six seconds while the panel is visible; application volume
controls are loaded only on the output tab. No microphone stream is opened.

Validation: standalone `computer_kind.rs` tests cover conflicting firmware,
portable/tablet chassis, system-type fallback and unknown identity. Real notebook
hardware still requires validation; the local desktop reports chassis 3 and
PCSystemType 1.
