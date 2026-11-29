## Swipe through threads

Use swipe gestures on mobile Recent threads and parent rows in the built-in sidebar or BB Sidebar. Configure up to three actions in each direction, including Pin, Archive and Delete. BB Sidebar adds Settle, Park and configurable Snooze shortcuts.

## Clear thresholds and motion

Short gestures show a gray strip and spring back without changing the thread. Active thresholds animate the action's color, label and icon. Releasing fills the row in the swipe direction; archive and delete then fold the row away from bottom to top. Vertical scrolling and thread navigation keep working.

## Undo actions

A single dark notification appears as soon as the gesture is released and offers Undo for the latest supported action. A new swipe replaces its contents. Tapping Undo during animation or a server roundtrip waits for that action to finish. For Snooze, Undo wakes the thread; it restores prior pinning but does not restore released resources. Park has no Undo. Delete requires no extra confirmation: the thread is staged in the archive during the ten-second undo window and is permanently deleted afterward. Pending deletion survives refresh and plugin reload. Undo restores affected descendants too. Disabling the plugin pauses pending deletions; removing it leaves staged threads in the archive.

## Requirements

BB 0.45.0 or newer with Plugin SDK 0.6.16 or newer. No external account or service is required. This plugin enhances mobile thread-list DOM through a trusted content script, so compatibility should be checked after BB interface updates. Keyboard actions and reduced motion are supported.
