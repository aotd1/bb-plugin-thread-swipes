---
name: recent-thread-swipes
description: Explain or troubleshoot the Recent Thread Swipes BB plugin's mobile gestures, thresholds and ten-second undo.
---

Recent Thread Swipes enhances only the mobile home screen's existing Recent list.
Right is Pin/Unpin. Left is Archive at 25%, Delete at 55%. Under 25% the strip is gray and release cancels with a spring animation. An active release fills the row; Archive/Delete then collapse it from bottom to top.

A single Отменить toast appears at gesture release, without waiting for the row animation or server. A newer gesture replaces its contents; Undo always targets that gesture, even when tapped before its server response. Older responses cannot replace the newer toast, and older notifications do not reappear after Undo. Reload displays only the latest pending ticket. The server grants ten seconds after applying the action. Delete has no confirmation: the backend archives first and permanently deletes after ten seconds. Undo removes delete intent before restoring owners and affected descendants. Pending deletes persist through reload. Disable pauses processing; re-enable resumes expired jobs. Removal leaves staged threads archived.

Use `bb plugin logs recent-thread-swipes` for server errors. `bb plugin rpc call recent-thread-swipes pending --json` lists current undo tickets. To undo a known ticket use the plugin's `undo` RPC with `{ "id": "<ticket-uuid>" }`. Do not invoke `apply` unless the user has authorized the specific thread action; Delete cascades to child threads.

For missing gestures, verify the plugin is running and the mobile Recent section has `[data-root-compose-mobile-recents]` with direct `ul > li` rows and thread links. The plugin intentionally skips unsupported DOM instead of guessing. Do not extend it to other surfaces without a user request.
