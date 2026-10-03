# Recent Thread Swipes

Swipe existing Recent rows on BB's mobile home screen.

[Watch the mobile browser demonstration](media/swipes-demo.mp4). The recording shows the installed plugin in BB; thread names and workspace labels are anonymized only in the recording browser. Temporary thread actions are undone afterward.

- Right: Pin or Unpin.
- Left: Archive at 25% of the row width, Delete at 55%.
- Before 25%: gray background; releasing springs the row back without a mutation.
- Threshold changes animate the color, text and icon. Release in an active zone fills the row in the gesture direction. Archive and Delete then collapse it from bottom to top.
- A single dark toast with **Отменить** appears at release, alongside the row animation. Each new action replaces its contents and targets only the latest gesture. The server grants a 10-second undo window once the action is applied; an earlier Undo tap waits for that action's ticket.

Delete has no confirmation dialog. It first archives the thread and its descendants, then permanently deletes them after the undo window. Undo restores only threads archived by this action, with owners restored before descendants. Pending deletes persist in the plugin's database and survive page refresh or plugin reload. Disabling the plugin pauses pending deletion; enabling it resumes expired jobs. Removing the plugin discards the jobs and leaves the staged threads recoverable in BB's Archive list.

Archive/Delete follow BB's recursive thread behavior. BB's own environment and running-agent lifecycle rules still apply to archiving. Unarchiving elsewhere before the deadline cancels a staged delete. Failed deletion leaves the thread archived and offers restoration rather than retrying destructive deletion.

The plugin uses BB's trusted content scripts and `experimental_appOverlay` to decorate `[data-root-compose-mobile-recents]`; it does not replace the list or mutate React-owned children. Pin state and actions use the public Plugin SDK. Desktop sidebar rows are unaffected. Unknown DOM structures are skipped. Compatibility verified against BB 0.44.0 / SDK 0.5.29; the Recent DOM contract must be checked after BB updates.

## Keyboard

Focus a Recent thread link. Alt+Right reveals Pin/Unpin, Alt+Left reveals Archive, Alt+Shift+Left reveals Delete. Tab/Enter activates the revealed button; Escape cancels. Vertical scrolling, pinch zoom and child disclosure controls retain their normal behavior. Reduced motion is respected.

## Development

```sh
npm ci
bb plugin types .
npm run typecheck
npm test
bb plugin build .
bb plugin install . --yes
```

Sources: `app.tsx` owns SDK access, portals and undo toasts; `src/enhancer.ts` owns gestures and DOM cleanup; `src/gesture.ts` owns thresholds; `server.ts` owns serialized actions and durable undo tickets. Reload or disable cleans up every listener, observer, portal, timer and owned CSS property.

`src/undo.ts` keeps the latest notification and prevents older RPC responses or realtime snapshots from replacing it. On reload only the newest pending action is presented. Older tickets remain on the server for their original undo/deletion deadlines.

`tests/mobile-browser-check.js` runs in a BB Browser Automation session with a touch-enabled mobile viewport (390×844). It uses trusted CDP touch input to exercise implicit pointer-capture handoff, gray/Archive/Delete thresholds, right swipe without opening BB's sidebar, Pin/Undo and vertical gestures. Archive/Delete are cancelled before release; Pin is immediately undone. Recent rows carry BB's panel-swipe exclusion attributes; their previous values are restored during cleanup.

`tests/mobile-undo-browser-check.js` measures notification timing at native touch release, commits two overlapping Pin gestures, checks that only one notification exists, and verifies Undo targets the last gesture. Temporary Pin changes are restored afterward.

## License

MIT. The icon was generated with the built-in image generation tool; its prompt is recorded in `docs/icon-prompt.md`.
