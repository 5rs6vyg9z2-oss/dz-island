# Importing new Windows taskbar pins

The dock previously imported Windows pins only when `taskbar_pins_synced` was
absent. After that initial import, it loaded `pinned_apps.json` and did not
observe changes to the Windows taskbar.

The native watcher now reads the taskbar Favorites registry value and shortcut
metadata every two seconds. It waits for two equal observations before resolving
shortcuts, so unchanged polls do not create processes or repeat COM resolution.
Changed shortcut metadata also invalidates the custom shortcut-icon cache.

New Windows pins are appended to the saved dock list. Existing order, custom
launchers and icons are preserved; removing a pin in Windows does not remove a
custom dock item. Paths are compared case-insensitively, launcher arguments stay
distinct, and Squirrel version directories do not create duplicate entries.

`data/taskbar-pin-source.json` records the previous Windows identities. Removing
an imported item manually in the dock is respected across restarts; removing and
pinning it again in Windows makes it a new source pin. On the first migration,
current Windows pins missing from the dock are imported once.

Pin writes use a shared lock and atomic replacement. All dock windows subscribe
to `pinned-apps-changed`, including manual pin/reorder changes. Synchronization
reads Windows state only; it never pins applications into Windows itself.

Regression tests in `pin_sync.rs` cover new additions, custom order, manual dock
removal, Windows repinning, distinct arguments, path case and Squirrel updates.
