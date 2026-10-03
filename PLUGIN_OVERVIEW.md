## Manage Recent with swipes

Add touch gestures to the existing Recent threads on BB's mobile home screen. Swipe right to pin or unpin. Swipe left to archive, or farther left to delete.

## Clear thresholds and motion

Short gestures show a gray strip and spring back without changing the thread. Active thresholds animate the action's color, label and icon. Releasing fills the row in the swipe direction; archive and delete then fold the row away from bottom to top. Vertical scrolling and thread navigation keep working.

## Undo every action

A single dark notification appears as soon as the gesture is released and offers Отменить for the latest action. A new swipe replaces its contents. Tapping Undo during animation or a server roundtrip waits for that action to finish, then restores it. Delete requires no extra confirmation: the thread is staged in the archive during the ten-second undo window and is permanently deleted afterward. Pending deletion survives refresh and plugin reload. Undo restores affected descendants too. Disabling the plugin pauses pending deletions; removing it leaves staged threads in the archive.

## Requirements

BB 0.44.0 or newer with Plugin SDK 0.5.29 or newer. No external account or service is required. This plugin enhances the mobile Recent DOM through a trusted content script, so compatibility should be checked after BB interface updates. Keyboard actions and reduced motion are supported.
