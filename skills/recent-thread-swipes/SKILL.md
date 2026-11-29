---
name: recent-thread-swipes
description: Explain or troubleshoot the Thread Swipes BB plugin's mobile gestures, thresholds and ten-second undo.
---

Thread Swipes enhances the mobile home screen Recent list and, when BB Sidebar is active, its parent thread cards on mobile. Child thread rows are not enhanced.
By default right is Pin/Unpin; left is Archive at 22% and Delete at 50%. Settings permit up to three contiguous actions per direction at 22%, 50%, and 70%. Empty directions are inactive; if both are empty rows are not intercepted. Settle requires running BB Sidebar, remains assigned but inactive when unavailable, and uses BB Sidebar’s own undo token. Settle can close terminals or release runtime resources, which Undo does not restart. Under 22% the strip is gray and release cancels with a spring animation. An active release fills the row; Archive/Delete then collapse it from bottom to top.

A single Undo toast appears at gesture release, without waiting for the row animation or server. A newer gesture replaces its contents; Undo always targets that gesture, even when tapped before its server response. Older responses cannot replace the newer toast, and older notifications do not reappear after Undo. Reload displays only the latest pending ticket. The server grants ten seconds after applying the action. Delete has no confirmation: the backend archives first and permanently deletes after ten seconds. Undo removes delete intent before restoring owners and affected descendants. Pending deletes persist through reload. Disable pauses processing; re-enable resumes expired jobs. Removal leaves staged threads archived.

Use `bb plugin logs recent-thread-swipes` for server errors. `bb plugin rpc call recent-thread-swipes pending --json` lists current undo tickets. To undo a known ticket use the plugin's `undo` RPC with `{ "id": "<ticket-uuid>" }`. Do not invoke `apply` unless the user has authorized the specific thread action; Delete cascades to child threads.

For missing gestures, verify the plugin is running and the mobile Recent section has `[data-root-compose-mobile-recents]` with direct `ul > li` rows and thread links. The plugin intentionally skips unsupported DOM instead of guessing. Do not extend it to other surfaces without a user request.

On iPhone standalone web apps, a right swipe from the leftmost 24 px opens the sidebar on release instead of navigating back. It ignores interactive controls; scrolling starting in that narrow strip may be affected.

For BB Sidebar, verify `[data-bb-sidebar-root] [data-parent-card]` includes `a[data-sidebar-thread-id]`. Other sidebars and desktop rows are not enhanced.

Park and Snooze require running BB Sidebar and an idle thread; the available Snooze choices follow BB Sidebar shortcuts, including custom durations and labels, and calendar wake times use the selecting device timezone. Existing assignments keep their previously selected wake time if a shortcut is later removed. Snooze Undo uses BB Sidebar's wake action; it restores prior pinning but does not restore released resources. Park has no Undo. All Sidebar actions remain assigned but inactive when BB Sidebar is unavailable.

On mobile the configured swipes also work on root threads in BB's built-in sidebar. Child rows are excluded.

Evening shortcuts are skipped after their local cutoff and become available again after midnight. Saved assignments remain in place; other actions move to earlier thresholds temporarily.
