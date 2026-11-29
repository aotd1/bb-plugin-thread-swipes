import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { definePluginApp, experimental_useSidebarThreads, useRpc, useRealtime } from '@get-bb/plugin-sdk/app';
import { toast } from 'sonner';
import type { rpcContract } from './server';
import { LatestUndo, type UndoNotice } from './src/undo';
import { activateRow, configureSwipes, connectBridge, getSnapshot, mountRecentSwipes, refreshSwipes, subscribe, type RowView } from './src/enhancer';
import { mountEdgeFix } from './src/ios-sidebar-edge';
import { SwipeSettings } from './src/settings';
import { ActionIcon } from './src/action-icon';
import { actionName, snoozeUntil, snoozeColors } from './src/config';
import { applyInput } from './src/apply-input';
import './src/swipes.css';

const UNDO_TOAST_ID = 'recent-thread-swipes-undo';
function UndoToast({ notice }: { notice: UndoNotice }) {
  const [busy, setBusy] = useState(false);
  return <div className="rts-undo" role="status">
    <span>{notice.label}</span>
    <button type="button" disabled={busy} onClick={() => { setBusy(true); void notice.undo().catch(error => { setBusy(false); toast.error(String(error)); }); }}>Undo</button>
  </div>;
}
function SwipeOverlay() {
  const state = experimental_useSidebarThreads(), rpc = useRpc<typeof rpcContract>();
  const rows = useSyncExternalStore(subscribe, getSnapshot);
  const threads = useMemo(() => new Map(state.threads.filter(t => !t.isHidden && !t.isArchived).map(t => [t.id, t])), [state.threads]);
  const current = useRef({ threads, rpc }); current.current = { threads, rpc };
  useEffect(() => { refreshSwipes(); }, [threads]);
  const undo = useRef<LatestUndo | null>(null);
  const presets = useRef('');
  const createUndo = () => new LatestUndo({
    apply: (threadId, action, snoozedUntil) => current.current.rpc.call('apply', applyInput(threadId, action, snoozedUntil)),
    undo: id => current.current.rpc.call('undo', { id }),
    show: notice => { toast.custom(() => <UndoToast key={notice.key} notice={notice} />, { id: UNDO_TOAST_ID, duration: Math.max(1, notice.expiresAt - Date.now()), position: 'bottom-center' }); },
    dismiss: () => toast.dismiss(UNDO_TOAST_ID),
    inform: label => { toast.success(label, { id: UNDO_TOAST_ID, duration: 3000, position: 'bottom-center' }); },
  });
  if (!undo.current) undo.current = createUndo();
  useLayoutEffect(() => connectBridge({
    thread: id => current.current.threads.get(id),
    async run(id, action, animation) {
      const thread = current.current.threads.get(id);
      const label = action === 'pin' ? thread?.isPinned ? 'Unpinned' : 'Pinned' : action === 'archive' ? 'Archived' : action === 'settle' ? 'Settled' : action === 'park' ? 'Parked' : action.startsWith('snooze_') ? 'Snoozed' : 'Deleted';
      await (undo.current ??= createUndo()).run(id, action, label, animation, snoozeUntil(action, presets.current));
    },
    report(error) { toast.error(error instanceof Error ? error.message : 'Could not update thread'); },
  }), []);
  const refreshConfig = () => { void rpc.call('getConfig', null).then(({ config, settleAvailable, snoozePresets }) => { presets.current = snoozePresets ?? ''; configureSwipes(config, settleAvailable, presets.current); }).catch(console.error); };
  useRealtime('swipe-config-changed', refreshConfig);
  useEffect(() => { refreshConfig(); const interval = setInterval(refreshConfig, 5000); return () => clearInterval(interval); }, []);
  const refreshToasts = () => {
    const manager = undo.current ??= createUndo(), version = manager.version;
    void rpc.call('pending', null).then(tickets => {
      manager.refresh(tickets, version);
    }).catch(error => { console.warn('[recent-thread-swipes] Pending actions unavailable', error); });
  };
  useRealtime('undo-changed', refreshToasts);
  useEffect(() => {
    const manager = undo.current ??= createUndo();
    refreshToasts();
    return () => { manager.dispose(); if (undo.current === manager) undo.current = null; };
  }, []);
  return <>{rows.map(row => {
    const thread = threads.get(row.id);
    // Keep the visual layer until the collapse finishes, even if an unrelated
    // realtime update refreshes the SDK view.
    const unpin = thread?.isPinned ?? false, pinLabel = unpin ? 'Unpin' : 'Pin';
    const label = row.action === 'pin' ? pinLabel : actionName(row.action, presets.current);
    const colors = snoozeColors(row.action, presets.current);
    return createPortal(<>
      <button type="button" className="rts-action" data-action={row.action} data-armed={row.armed} data-interactive={row.revealed}
        aria-label={`${label} ${thread?.displayTitle ?? ''}`} aria-hidden={!row.revealed}
        tabIndex={row.revealed ? 0 : -1} disabled={row.busy}
        style={{ width: Math.abs(row.offset), visibility: row.phase === 'idle' ? 'hidden' : undefined, '--rts-snooze-bg': colors?.background, '--rts-snooze-fg': colors?.foreground } as React.CSSProperties} onClick={() => activateRow(row.row)}>
        <span className="rts-action-content">
          <span className="rts-labels"><span data-visible="true">{label}</span></span>
          <span className="rts-icons"><ActionIcon action={row.action} unpin={unpin} visible={true} /></span>
        </span>
      </button>
      <span className="rts-sr-only">Swipe to perform the configured action. Keyboard: Alt+Right, Alt+Left, Alt+Shift+Left; Escape cancels.</span>
    </>, row.target, row.key);
  })}</>;
}
export default definePluginApp(app => {
  app.contentScripts.register({ id: 'recent-swipes', mount: ({ signal }) => {
    configureSwipes({ right: [], left: [] }, false);
    const edgeController = new AbortController();
    signal.addEventListener('abort', () => edgeController.abort(), { once: true });
    mountEdgeFix(edgeController.signal);
    const dispose = mountRecentSwipes(signal);
    return () => { edgeController.abort(); dispose(); };
  } });
  app.slots.settingsSection({ id: 'swipe-settings', component: SwipeSettings });
  app.slots.experimental_appOverlay({ id: 'swipe-actions', component: SwipeOverlay });
});
