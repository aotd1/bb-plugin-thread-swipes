import { activeActions, gestureAxis, swipeState, threadIdFromHref, type SwipeAction } from './gesture';
import { DEFAULT_CONFIG, snoozeColors, type SwipeConfig } from './config';
let swipeConfig: SwipeConfig = DEFAULT_CONFIG, settleAvailable = false;
let configuredPresets = '', activeKey = '';
export function configureSwipes(config: SwipeConfig, available: boolean, presets = '') {
  const key = JSON.stringify([config, available, presets, activeActions(config.left, available, presets), activeActions(config.right, available, presets)]);
  if (activeKey === key) return;
  activeKey = key; swipeConfig = config; settleAvailable = available; configuredPresets = presets; enhancer?.cancel(); enhancer?.refresh();
}
const PANEL_SWIPE_GUARDS = ['data-no-sidebar-swipe', 'data-no-secondary-panel-swipe'] as const;
export interface ThreadInfo { isPinned: boolean; displayTitle: string; parentThreadId?: string | null }
export interface ActionBridge {
  thread(id: string): ThreadInfo | undefined;
  run(id: string, action: SwipeAction, animation: Promise<boolean>): Promise<void>;
  report(error: unknown): void;
}
export type Phase = 'idle' | 'drag' | 'spring' | 'reveal' | 'fill' | 'collapse' | 'hidden';
export interface RowView {
  row: HTMLElement; target: HTMLDivElement; id: string; key: number;
  offset: number; action: SwipeAction; armed: boolean; revealed: boolean;
  busy: boolean; phase: Phase;
}
interface OwnedRow extends RowView {
  originalOffset: string; originalOffsetPriority: string;
  originalSwipeGuards: Map<string, string | null>;
  height: number; suppressedUntil: number; chain?: HTMLElement[]; timer?: ReturnType<typeof setTimeout>;
}
interface Drag {
  entry: OwnedRow; pointerId: number; startX: number; startY: number;
  axis: 'pending' | 'horizontal'; width: number;
}
const listeners = new Set<() => void>();
let nextRowKey = 0;
let views: readonly RowView[] = [], enhancer: RecentEnhancer | null = null, bridge: ActionBridge | null = null;
export const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const getSnapshot = () => views;
export function refreshSwipes() { enhancer?.refresh(); }
function publish(rows: Iterable<OwnedRow>) { views = Array.from(rows, row => ({ ...row })); listeners.forEach(fn => fn()); }
export function connectBridge(value: ActionBridge) {
  bridge = value; enhancer?.refresh();
  return () => { if (bridge === value) { bridge = null; enhancer?.cancel(); } };
}
export function activateRow(row: HTMLElement) { enhancer?.activate(row); }
export function mountRecentSwipes(signal: AbortSignal) {
  const current = new RecentEnhancer(signal); enhancer = current; current.start();
  return () => { current.dispose(); if (enhancer === current) enhancer = null; };
}
class RecentEnhancer {
  private rows = new Map<HTMLElement, OwnedRow>();
  private drag: Drag | null = null;
  private cancellingMenu = false;
  private observer: MutationObserver | null = null;
  private frame: number | null = null;
  private focusFrame: number | null = null;
  private disposed = false;
  private abort = new AbortController();
  constructor(signal: AbortSignal) { signal.addEventListener('abort', () => this.dispose(), { once: true }); }
  start() {
    const signal = this.abort.signal;
    document.addEventListener('pointerdown', this.down, { capture: true, signal });
    document.addEventListener('pointermove', this.move, { capture: true, passive: false, signal });
    document.addEventListener('pointerup', this.up, { capture: true, signal });
    document.addEventListener('pointercancel', this.pointerCancel, { capture: true, signal });
    document.addEventListener('lostpointercapture', this.lostCapture, { capture: true, signal });
    document.addEventListener('click', this.click, { capture: true, signal });
    document.addEventListener('contextmenu', this.contextMenu, { capture: true, signal });
    document.addEventListener('keydown', this.key, { capture: true, signal });
    document.addEventListener('visibilitychange', this.cancel, { signal });
    window.addEventListener('blur', this.cancel, { signal });
    window.addEventListener('resize', this.cancel, { signal });
    this.observer = new MutationObserver(records => {
      if (records.every(record => {
        if (!(record.target instanceof Element)) return false;
        if (record.target.closest('.rts-layer')) return true;
        if (record.type === 'attributes') {
          if (record.attributeName === 'class') return !this.rows.has(record.target as HTMLElement) || record.target.classList.contains('rts-row');
          return !record.target.closest('[data-root-compose-mobile-recents], [data-bb-sidebar-root], [data-sidebar="content"]');
        }
        return false;
      })) return;
      if (this.frame !== null) return;
      this.frame = requestAnimationFrame(() => { this.frame = null; this.refresh(); });
    });
    this.observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'href'] });
    this.refresh();
  }
  private emit() { publish(this.rows.values()); }
  refresh() {
    if (this.disposed) return;
    const found = new Set<HTMLElement>(); let changed = false;
    if (!activeActions(swipeConfig.left, settleAvailable, configuredPresets).length && !activeActions(swipeConfig.right, settleAvailable, configuredPresets).length) { for (const entry of this.rows.values()) this.remove(entry); this.emit(); return; }
    const sidebarRows = window.matchMedia?.('(max-width: 767px)').matches === true
      ? ', [data-bb-sidebar-root] [data-parent-card]:has(a[data-sidebar-thread-id]), [data-sidebar="content"] [data-sidebar-rename-row]:has(a[data-sidebar-thread-id])' : '';
    document.querySelectorAll<HTMLElement>('[data-root-compose-mobile-recents] > ul > li' + sidebarRows).forEach(row => {
      const link = row.querySelector<HTMLAnchorElement>('a[data-sidebar-thread-id], a[data-child-thread-id], a[href]');
      const id = link && threadIdFromHref(link.getAttribute('href')!);
      if (!id) return;
      if (row.matches('[data-sidebar-rename-row]') && (!bridge?.thread(id) || bridge.thread(id)?.parentThreadId !== null)) return;
      found.add(row);
      const existing = this.rows.get(row);
      if (existing && existing.id === id) {
        row.classList.add('rts-row');
        for (const guard of PANEL_SWIPE_GUARDS) row.setAttribute(guard, '');
        return;
      }
      if (existing) this.remove(existing);
      const target = document.createElement('div'); target.className = 'rts-layer';
      const entry: OwnedRow = {
        row, target, id, key: ++nextRowKey, offset: 0, action: 'archive', armed: false, revealed: false,
        busy: false, phase: 'idle', height: 0, suppressedUntil: 0,
        originalOffset: row.style.getPropertyValue('--rts-offset'), originalOffsetPriority: row.style.getPropertyPriority('--rts-offset'),
        originalSwipeGuards: new Map(PANEL_SWIPE_GUARDS.map(guard => [guard, row.getAttribute(guard)])),
      };
      // BB's own pointer and touch handlers consult these guards at gesture start.
      // Claim only Recent rows, without suppressing vertical browser scrolling.
      for (const guard of PANEL_SWIPE_GUARDS) row.setAttribute(guard, '');
      row.classList.add('rts-row'); row.append(target); this.rows.set(row, entry); changed = true;
    });
    for (const entry of this.rows.values()) if (!found.has(entry.row)) { this.remove(entry); changed = true; }
    if (changed) this.emit();
  }
  private clearChain(entry: OwnedRow) {
    for (const child of entry.chain ?? []) { child.removeAttribute('data-rts-chain'); child.removeAttribute('data-rts-chain-direction'); child.style.removeProperty('--rts-chain-height'); child.style.removeProperty('--rts-chain-color'); }
    entry.chain = undefined;
  }
  private remove(entry: OwnedRow) {
    this.clearChain(entry);
    if (this.drag?.entry === entry) this.releaseDrag();
    if (entry.timer) clearTimeout(entry.timer);
    entry.target.remove(); entry.row.classList.remove('rts-row');
    for (const [guard, original] of entry.originalSwipeGuards) {
      if (original === null) entry.row.removeAttribute(guard);
      else entry.row.setAttribute(guard, original);
    }
    entry.row.removeAttribute('data-rts-phase'); entry.row.removeAttribute('data-rts-direction');
    entry.row.style.removeProperty('--rts-height');
    if (entry.originalOffset) entry.row.style.setProperty('--rts-offset', entry.originalOffset, entry.originalOffsetPriority);
    else entry.row.style.removeProperty('--rts-offset');
    this.rows.delete(entry.row);
  }
  private entryFor(target: EventTarget | null) {
    if (!(target instanceof Element)) return undefined;
    const row = target.closest('.rts-row') as HTMLElement | null;
    return row ? this.rows.get(row) : undefined;
  }
  private setPhase(entry: OwnedRow, phase: Phase) { entry.phase = phase; entry.row.dataset.rtsPhase = phase; }
  private setOffset(entry: OwnedRow, dx: number) {
    entry.offset = dx; entry.row.style.setProperty('--rts-offset', `${dx}px`);
    if (dx) entry.row.dataset.rtsDirection = dx > 0 ? 'right' : 'left';
  }
  private reset(entry: OwnedRow) {
    this.clearChain(entry);
    if (entry.timer) clearTimeout(entry.timer);
    entry.revealed = false;
    // Keep the active color during successful pin's return. An abandoned drag
    // is gray immediately. The backdrop tracks the springing foreground.
    if (!entry.busy) entry.armed = false;
    this.setPhase(entry, 'spring'); this.setOffset(entry, 0);
    entry.timer = setTimeout(() => {
      entry.timer = undefined; this.setPhase(entry, 'idle'); entry.armed = false;
      entry.row.style.removeProperty('--rts-height'); this.emit();
    }, 420);
  }
  private releaseDrag() {
    const drag = this.drag; this.drag = null;
    if (drag?.entry.row.hasPointerCapture?.(drag.pointerId)) drag.entry.row.releasePointerCapture(drag.pointerId);
  }
  cancel = () => {
    const entry = this.drag?.entry;
    if (entry && this.drag?.axis === 'horizontal') entry.suppressedUntil = Date.now() + 700;
    this.releaseDrag(); let changed = false;
    for (const row of this.rows.values()) if (!row.busy && (row.offset !== 0 || row.revealed)) { this.reset(row); changed = true; }
    if (changed) this.emit();
  };
  private down = (event: PointerEvent) => {
    if (this.drag) { this.cancel(); return; }
    if (!event.isPrimary || event.button !== 0) return;
    const entry = this.entryFor(event.target);
    if (!entry || !bridge?.thread(entry.id) || entry.busy) return;
    if (event.target instanceof Element && event.target.closest('button, input, textarea, select, [contenteditable]')) return;
    this.cancel(); const width = entry.row.getBoundingClientRect().width;
    if (width <= 0) return;
    if (entry.timer) clearTimeout(entry.timer);
    this.drag = { entry, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, axis: 'pending', width };
  };
  private move = (event: PointerEvent) => {
    const drag = this.drag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.entry.row.isConnected || !bridge?.thread(drag.entry.id)) { this.cancel(); return; }
    const dx = event.clientX - drag.startX, dy = event.clientY - drag.startY;
    if (drag.axis === 'pending') {
      const axis = gestureAxis(dx, dy); if (axis === 'pending') return;
      if (axis === 'vertical' || !activeActions(dx > 0 ? swipeConfig.right : swipeConfig.left, settleAvailable, configuredPresets).length) { this.releaseDrag(); return; }
      drag.axis = 'horizontal';
      // Radix starts a long-press timer on its enclosing li. Since our
      // capture-phase pointermove is prevented, explicitly cancel that timer.
      const trigger = drag.entry.row.closest('[data-bb-sidebar-root] li') ?? (drag.entry.row.matches('[data-sidebar-rename-row]') ? drag.entry.row : null);
      if (trigger) {
        this.cancellingMenu = true;
        try {
          const cancelled = new Event('pointercancel', { bubbles: true, cancelable: true });
          Object.defineProperties(cancelled, { pointerId: { value: event.pointerId }, pointerType: { value: event.pointerType } });
          trigger.dispatchEvent(cancelled);
        } finally { this.cancellingMenu = false; }
      }
      try { drag.entry.row.setPointerCapture(event.pointerId); } catch { /* Synthetic input or lost pointer. */ }
    }
    event.preventDefault();
    const offset = Math.max(-drag.width * .85, Math.min(drag.width * .85, dx));
    const previous = drag.entry.offset * offset > 0 ? drag.entry.action : null;
    Object.assign(drag.entry, swipeState(offset, drag.width, previous, swipeConfig, settleAvailable, configuredPresets));
    this.setPhase(drag.entry, 'drag'); this.setOffset(drag.entry, offset); this.emit();
  };
  private up = (event: PointerEvent) => {
    const drag = this.drag; if (!drag || event.pointerId !== drag.pointerId) return;
    const horizontal = drag.axis === 'horizontal'; this.releaseDrag(); if (!horizontal) return;
    drag.entry.suppressedUntil = Date.now() + 700; event.preventDefault();
    if (drag.entry.armed) this.activate(drag.entry.row);
    else { this.reset(drag.entry); this.emit(); }
  };
  private pointerCancel = (event: PointerEvent) => { if (!this.cancellingMenu && this.drag?.pointerId === event.pointerId) this.cancel(); };
  private lostCapture = (event: PointerEvent) => {
    // Touch starts with implicit capture on the original nested target. Moving
    // capture to the row emits lostpointercapture from that descendant first;
    // it is a handoff, not the end of the finger's gesture.
    if (this.drag?.pointerId === event.pointerId && event.target === this.drag.entry.row) this.cancel();
  };
  private contextMenu = (event: MouseEvent) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const entry = this.entryFor(target) ?? Array.from(this.rows.values()).find(row => row.row.closest('[data-bb-sidebar-root] li') === target);
    if (entry && ((this.drag?.entry === entry && this.drag.axis === 'horizontal') || entry.suppressedUntil > Date.now())) {
      event.preventDefault(); event.stopImmediatePropagation();
    }
  };
  private click = (event: MouseEvent) => {
    const entry = this.entryFor(event.target);
    if (entry && event.detail !== 0 && entry.suppressedUntil > Date.now()) { event.preventDefault(); event.stopImmediatePropagation(); }
  };
  private key = (event: KeyboardEvent) => {
    if (event.key === 'Escape') { this.cancel(); return; }
    const entry = this.entryFor(event.target);
    if (!entry || !bridge?.thread(entry.id) || entry.busy || !event.altKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    if (!activeActions(event.key === 'ArrowRight' ? swipeConfig.right : swipeConfig.left, settleAvailable, configuredPresets).length) return;
    event.preventDefault(); event.stopPropagation(); this.cancel();
    const width = entry.row.getBoundingClientRect().width;
    const dx = width * (event.key === 'ArrowRight' ? .3 : event.shiftKey ? -.6 : -.3);
    Object.assign(entry, swipeState(dx, width, null, swipeConfig, settleAvailable, configuredPresets)); entry.revealed = true;
    this.setPhase(entry, 'reveal'); this.setOffset(entry, dx); this.emit();
    if (this.focusFrame !== null) cancelAnimationFrame(this.focusFrame);
    this.focusFrame = requestAnimationFrame(() => { this.focusFrame = null; if (!this.disposed && entry.revealed) entry.target.querySelector<HTMLButtonElement>('button')?.focus(); });
  };
  private wait(ms: number): Promise<boolean> {
    if (this.abort.signal.aborted) return Promise.resolve(false);
    return new Promise(resolve => {
      const done = (ok: boolean) => { clearTimeout(timer); this.abort.signal.removeEventListener('abort', aborted); resolve(ok); };
      const aborted = () => done(false), timer = setTimeout(() => done(true), ms);
      this.abort.signal.addEventListener('abort', aborted, { once: true });
    });
  }
  activate(row: HTMLElement) { void this.commit(row); }
  private animationActive(entry: OwnedRow, phase: Phase) {
    return entry.row.isConnected && !!bridge && entry.busy && entry.phase === phase;
  }
  private async finishAnimation(entry: OwnedRow, action: SwipeAction): Promise<boolean> {
    const descendants = (entry.chain ?? []).map(async (child, index) => {
      if (!await this.wait((index + 1) * 80) || !entry.row.isConnected || !bridge || !entry.busy) return false;
      child.dataset.rtsChain = 'fill';
      if (!await this.wait(260) || !entry.row.isConnected || !entry.busy) return false;
      child.dataset.rtsChain = 'collapse';
      return this.wait(230);
    });
    if (!await this.wait(260) || !this.animationActive(entry, 'fill')) return false;
    const stays = action === 'pin' || (action.startsWith('snooze_') && !!entry.row.closest('[data-root-compose-mobile-recents]'));
    if (!stays) {
      this.setPhase(entry, 'collapse'); this.emit();
      if (!await this.wait(230) || !this.animationActive(entry, 'collapse')) return false;
      this.setPhase(entry, 'hidden'); this.emit();
    }
    return (await Promise.all(descendants)).every(Boolean) && entry.row.isConnected && entry.busy;
  }
  private async commit(row: HTMLElement) {
    const entry = this.rows.get(row), currentBridge = bridge;
    if (!entry || entry.busy || !entry.armed || !currentBridge?.thread(entry.id)) return;
    const action = entry.action, sign = entry.offset > 0 ? 1 : -1;
    entry.busy = true; entry.revealed = false; entry.height = row.getBoundingClientRect().height;
    const children = row.matches('[data-parent-card]') && (action === 'archive' || action === 'delete' || action.startsWith('snooze_'))
      ? Array.from(row.closest('li')?.querySelectorAll<HTMLElement>('[data-child-thread-row]') ?? []).filter(child => child.getBoundingClientRect().height > 0) : [];
    entry.chain = children;
    for (const child of children) {
      child.style.setProperty('--rts-chain-height', `${child.getBoundingClientRect().height}px`);
      child.style.setProperty('--rts-chain-color', action === 'archive' ? '#26852e' : action === 'delete' ? '#e52632' : snoozeColors(action, configuredPresets)?.background ?? '#7955aa');
      child.dataset.rtsChainDirection = sign > 0 ? 'right' : 'left';
      child.dataset.rtsChain = 'ready';
    }
    if (children.length) void children[0]!.offsetHeight;
    row.style.setProperty('--rts-height', `${entry.height}px`);
    this.setPhase(entry, 'fill'); this.setOffset(entry, sign * row.getBoundingClientRect().width); this.emit();
    try {
      // The bridge shows Undo now; mutation waits until the row has animated.
      await currentBridge.run(entry.id, action, this.finishAnimation(entry, action));
      if (this.disposed || !this.rows.has(row)) return;
      if (action === 'pin' || (action.startsWith('snooze_') && !!row.closest('[data-root-compose-mobile-recents]'))) { this.reset(entry); entry.busy = false; this.emit(); }
      // A very fast Undo or interrupted realtime update can keep the same DOM
      // row alive. Never leave that row permanently collapsed.
      else entry.timer = setTimeout(() => {
        if (!this.disposed && this.rows.has(row)) { entry.busy = false; this.reset(entry); this.emit(); }
      }, 1200);
    } catch (error) {
      if (this.disposed || !this.rows.has(row)) return;
      entry.busy = false; this.reset(entry); this.emit(); currentBridge.report(error);
    }
  }
  dispose() {
    if (this.disposed) return; this.disposed = true; this.releaseDrag(); this.abort.abort(); this.observer?.disconnect();
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    if (this.focusFrame !== null) cancelAnimationFrame(this.focusFrame);
    for (const entry of this.rows.values()) this.remove(entry); this.emit();
  }
}
