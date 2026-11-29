# Thread Swipes

Configure swipe actions for mobile Recent rows and parent threads in the built-in sidebar or BB Sidebar.

Restored from the original BB thread history on October 3, 2026. The original icon was recovered during restoration; the original demonstration video and publication screenshots were not recovered. See [recovery and verification notes](RECOVERY.md).

- Right: Pin or Unpin.
- Left: Archive at 22% of the row width, Delete at 50%.
- Before 22%: gray background; releasing springs the row back without a mutation.
- Threshold changes animate the color, text and icon. Release in an active zone fills the row in the gesture direction. Archive and Delete then collapse it from bottom to top.
- A single dark toast with **Undo** appears at release, alongside the row animation. Each new action replaces its contents and targets only the latest gesture. The server grants a 10-second undo window once the action is applied; an earlier Undo tap waits for that action's ticket.

Delete has no confirmation dialog. It first archives the thread and its descendants, then permanently deletes them after the undo window. Undo restores only threads archived by this action, with owners restored before descendants. Pending deletes persist in the plugin's database and survive page refresh or plugin reload. Disabling the plugin pauses pending deletion; enabling it resumes expired jobs. Removing the plugin discards the jobs and leaves the staged threads recoverable in BB's Archive list.

Archive/Delete follow BB's recursive thread behavior. BB's own environment and running-agent lifecycle rules still apply to archiving. Unarchiving elsewhere before the deadline cancels a staged delete. Failed deletion leaves the thread archived and offers restoration rather than retrying destructive deletion.

The plugin uses BB's trusted content scripts and `experimental_appOverlay` to decorate `[data-root-compose-mobile-recents]` and supported sidebar rows; it does not replace the lists. Pin state and actions use the public Plugin SDK. Desktop sidebar rows are unaffected. Unknown DOM structures are skipped. Compatibility verified against BB 0.45.0 / SDK 0.6.16; the Recent DOM contract must be checked after BB updates.

## Keyboard

Focus a supported thread link. Alt+Right and Alt+Left reveal configured actions; Alt+Shift+Left reveals the second available left action. Tab/Enter activates the revealed button; Escape cancels. Vertical scrolling, pinch zoom and child disclosure controls retain their normal behavior. Reduced motion is respected.

## Development

```sh
npm ci
npm run typecheck
npm test
bb plugin build .
bb plugin install . --yes
```

SDK 0.6.16 is supplied by `vendor-sdk/get-bb-plugin-sdk-0.6.16.tgz`, packed from the source tree used for the installed BB build. This version was not available on npm during recovery. Keep the local dependency until the corresponding package is published. `bb plugin types .` can replace it with an unavailable registry version; when updating BB, explicitly refresh the SDK archive or switch to a published matching version before installing dependencies.

Sources: `app.tsx` owns SDK access, portals and undo toasts; `src/enhancer.ts` owns gestures and DOM cleanup; `src/gesture.ts` owns thresholds; `server.ts` owns serialized actions and durable undo tickets. Reload or disable cleans up every listener, observer, portal, timer and owned CSS property.

`src/undo.ts` keeps the latest notification and prevents older RPC responses or realtime snapshots from replacing it. On reload only the newest pending action is presented. Older tickets remain on the server for their original undo/deletion deadlines.

`tests/mobile-browser-check.js` runs in a BB Browser Automation session with a touch-enabled mobile viewport (390×844). It uses trusted CDP touch input to exercise implicit pointer-capture handoff, gray/Archive/Delete thresholds, right swipe without opening BB's sidebar, Pin/Undo and vertical gestures. Archive/Delete are cancelled before release; Pin is immediately undone. Recent rows carry BB's panel-swipe exclusion attributes; their previous values are restored during cleanup.

`tests/mobile-undo-browser-check.js` measures notification timing at native touch release, commits two overlapping Pin gestures, checks that only one notification exists, and verifies Undo targets the last gesture. Temporary Pin changes are restored afterward.

## License

MIT. The action icons include Hugeicons artwork; see `HUGEICONS-LICENSE`.

On iPhone standalone web apps, the plugin also handles right swipes beginning within 24 px of the left edge to open the sidebar without navigating back. It ignores interactive controls and opens after release; vertical scrolling beginning in that narrow strip may be affected.

On mobile, when BB Sidebar is active, the same gestures are available on its parent thread cards. Child thread rows are not enhanced. Root threads in the built-in mobile sidebar are also supported.

The plugin settings page configures up to three consecutive actions per direction (22%, 50%, 70%). Assignments are saved across reloads; removing a step shifts later steps. An empty direction is disabled. When BB Sidebar is stopped, its unavailable actions are skipped while the saved assignments are retained. Settle may release resources; Undo restores the shelf state, not closed terminals.

BB Sidebar adds Settle, Park and Snooze shortcuts configured in BB Sidebar. Calendar times follow the selecting device’s local timezone and Sidebar’s configured presets. Undo for Snooze wakes the thread through BB Sidebar; it restores prior pinning but does not restore released resources. Park has no Undo. Existing assignments remain intact while BB Sidebar is unavailable.
