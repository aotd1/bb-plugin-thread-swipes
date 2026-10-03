import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { definePluginApp, experimental_useSidebarThreads, useRpc, useRealtime } from '@get-bb/plugin-sdk/app';
import { toast } from 'sonner';
import type { rpcContract } from './server';
import { LatestUndo, type UndoNotice } from './src/undo';
import { activateRow, connectBridge, getSnapshot, mountRecentSwipes, subscribe, type RowView } from './src/enhancer';
import './src/swipes.css';

function ActionIcon({ action, unpin, visible }: { action: RowView['action']; unpin: boolean; visible: boolean }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" data-visible={visible}>
    {action === 'delete' ? <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7" /> :
     action === 'archive' ? <path d="M3 3h18v4H3zM5 7v14h14V7M9 11h6" /> :
     <><path d="M9 3h6M10 3v6l-4 5h12l-4-5V3M12 14v7" />{unpin && <path d="m3 3 18 18" />}</>}
  </svg>;
}
const UNDO_TOAST_ID = 'recent-thread-swipes-undo';
function UndoToast({ notice }: { notice: UndoNotice }) {
  const [busy, setBusy] = useState(false);
  return <div className="rts-undo" role="status">
    <span>{notice.label}</span>
    <button type="button" disabled={busy} onClick={() => { setBusy(true); void notice.undo().catch(error => { setBusy(false); toast.error(String(error)); }); }}>Отменить</button>
  </div>;
}
function SwipeOverlay() {
  const state = experimental_useSidebarThreads(), rpc = useRpc<typeof rpcContract>();
  const rows = useSyncExternalStore(subscribe, getSnapshot);
  const threads = useMemo(() => new Map(state.threads.filter(t => !t.isHidden && !t.isArchived).map(t => [t.id, t])), [state.threads]);
  const current = useRef({ threads, rpc }); current.current = { threads, rpc };
  const undo = useRef<LatestUndo | null>(null);
  const createUndo = () => new LatestUndo({
    apply: (threadId, action) => current.current.rpc.call('apply', { threadId, action }),
    undo: id => current.current.rpc.call('undo', { id }),
    show: notice => { toast.custom(() => <UndoToast key={notice.key} notice={notice} />, { id: UNDO_TOAST_ID, duration: Math.max(1, notice.expiresAt - Date.now()), position: 'bottom-center' }); },
    dismiss: () => toast.dismiss(UNDO_TOAST_ID),
  });
  if (!undo.current) undo.current = createUndo();
  useLayoutEffect(() => connectBridge({
    thread: id => current.current.threads.get(id),
    async run(id, action, animation) {
      const thread = current.current.threads.get(id);
      const label = action === 'pin' ? thread?.isPinned ? 'Откреплено' : 'Закреплено' : action === 'archive' ? 'Архивировано' : 'Удалено';
      await (undo.current ??= createUndo()).run(id, action, label, animation);
    },
    report(error) { toast.error(error instanceof Error ? error.message : 'Не удалось изменить тред'); },
  }), []);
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
    const label = row.action === 'pin' ? pinLabel : row.action === 'archive' ? 'Archive' : 'Delete';
    return createPortal(<>
      <button type="button" className="rts-action" data-action={row.action} data-armed={row.armed} data-interactive={row.revealed}
        aria-label={`${label} ${thread?.displayTitle ?? ''}`} aria-hidden={!row.revealed}
        tabIndex={row.revealed ? 0 : -1} disabled={row.busy}
        style={{ width: Math.abs(row.offset), visibility: row.phase === 'idle' ? 'hidden' : undefined }} onClick={() => activateRow(row.row)}>
        <span className="rts-action-content">
          <span className="rts-labels">
            <span data-visible={row.action === 'pin'}>{pinLabel}</span>
            <span data-visible={row.action === 'archive'}>Archive</span>
            <span data-visible={row.action === 'delete'}>Delete</span>
          </span>
          <span className="rts-icons">
            <ActionIcon action="pin" unpin={unpin} visible={row.action === 'pin'} />
            <ActionIcon action="archive" unpin={false} visible={row.action === 'archive'} />
            <ActionIcon action="delete" unpin={false} visible={row.action === 'delete'} />
          </span>
        </span>
      </button>
      <span className="rts-sr-only">Swipe right to pin or unpin. Swipe left to archive, farther to delete. Keyboard: Alt+Right, Alt+Left, Alt+Shift+Left; Escape cancels.</span>
    </>, row.target, row.id);
  })}</>;
}
export default definePluginApp(app => {
  app.contentScripts.register({ id: 'recent-swipes', mount: ({ signal }) => mountRecentSwipes(signal) });
  app.slots.experimental_appOverlay({ id: 'swipe-actions', component: SwipeOverlay });
});
