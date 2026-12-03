// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { configureSwipes, connectBridge, getSnapshot, mountRecentSwipes } from '../src/enhancer';
let dispose: () => void, disconnect: () => void;
const run = vi.fn(async (_id: string, _action: string, animation: Promise<boolean>) => { await animation; });
function pointer(type: string, x: number, target: Element) {
  const event = new MouseEvent(type, { clientX: x, clientY: 10, bubbles: true, cancelable: true, button: 0 });
  Object.defineProperties(event, { pointerId: { value: 1 }, isPrimary: { value: true } }); target.dispatchEvent(event); return event;
}
beforeEach(() => {
  vi.useFakeTimers(); run.mockClear();
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
  document.body.innerHTML = '<aside data-bb-sidebar-root><ul><li><div data-parent-card><a data-sidebar-thread-id="thr_parent" href="/threads/thr_parent">Parent</a><button>Control</button></div><ul><li><div data-child-thread-row><a data-child-thread-id="thr_child" href="/threads/thr_child">Child</a></div></li></ul></li></ul></aside><section data-root-compose-mobile-recents><ul><li><a href="/threads/thr_parent">Parent</a></li></ul></section><aside><div data-parent-card><a href="/threads/thr_other">Other</a></div></aside>';
  document.querySelectorAll<HTMLElement>('[data-parent-card], [data-child-thread-row], section li').forEach(el => { el.getBoundingClientRect = () => ({ width: 300, height: 32, top: 0, left: 0, right: 300, bottom: 32, x: 0, y: 0, toJSON() {} }); });
  dispose = mountRecentSwipes(new AbortController().signal);
  disconnect = connectBridge({ thread: () => ({ isPinned: false, displayTitle: 'Thread' }), run, report: vi.fn() });
});
afterEach(() => { configureSwipes({right: ['pin'], left: ['archive', 'delete']}, false); disconnect(); dispose(); vi.unstubAllGlobals(); vi.useRealTimers(); document.body.innerHTML = ''; });
it('enhances only BB Sidebar cards and keeps duplicate appearances distinct', () => {
  const parent = document.querySelector('[data-bb-sidebar-root] [data-parent-card]')!;
  const child = document.querySelector('[data-child-thread-row]')!;
  expect(parent.classList.contains('rts-row')).toBe(true); expect(child.classList.contains('rts-row')).toBe(false);
  expect(document.querySelector('aside:not([data-bb-sidebar-root]) [data-parent-card]')!.classList.contains('rts-row')).toBe(false);
  expect(new Set(getSnapshot().map(row => row.key)).size).toBe(2);
  expect(parent.hasAttribute('data-no-sidebar-swipe')).toBe(true);
});
it('swipes the parent and leaves child threads and controls untouched', async () => {
  const parent = document.querySelector('[data-bb-sidebar-root] [data-parent-card]')!;
  const child = document.querySelector('[data-child-thread-row]')!;
  pointer('pointerdown', 250, child.querySelector('a')!); pointer('pointermove', 30, child); pointer('pointerup', 30, child);
  pointer('pointerdown', 200, parent.querySelector('button')!); pointer('pointermove', 0, parent); pointer('pointerup', 0, parent);
  expect(run).not.toHaveBeenCalled();
  const link = parent.querySelector('a')!;
  pointer('pointerdown', 250, link); pointer('pointermove', 130, link); pointer('pointerup', 130, link);
  expect(run).toHaveBeenCalledExactlyOnceWith('thr_parent', 'archive', expect.any(Promise));
  expect(child.getAttribute('data-rts-phase')).toBeNull();
  await vi.advanceTimersByTimeAsync(500);
});
it('keeps a snoozed Recent row visible after the action', async () => {
  configureSwipes({ right: ['snooze_1h'], left: [] }, true);
  const row = document.querySelector<HTMLElement>('[data-root-compose-mobile-recents] li')!;
  const link = row.querySelector('a')!;
  pointer('pointerdown', 20, link); pointer('pointermove', 140, link); pointer('pointerup', 140, link);
  expect(run).toHaveBeenCalledExactlyOnceWith('thr_parent', 'snooze_1h', expect.any(Promise));
  await vi.advanceTimersByTimeAsync(260);
  expect(row.dataset.rtsPhase).toBe('spring');
  await vi.advanceTimersByTimeAsync(420);
  expect(row.dataset.rtsPhase).toBe('idle');
});
it('staggers the fill and collapse of descendants and restores them on disposal', async () => {
  const parent = document.querySelector('[data-bb-sidebar-root] [data-parent-card]')!;
  const first = document.querySelector<HTMLElement>('[data-child-thread-row]')!;
  const second = first.cloneNode(true) as HTMLElement; first.parentElement!.append(second);
  second.getBoundingClientRect = first.getBoundingClientRect;
  const link = parent.querySelector('a')!;
  pointer('pointerdown', 250, link); pointer('pointermove', 130, link); pointer('pointerup', 130, link);
  expect(first.dataset.rtsChain).toBe('ready'); expect(second.dataset.rtsChain).toBe('ready');
  expect(first.style.getPropertyValue('--rts-chain-color')).toBe('#26852e');
  await vi.advanceTimersByTimeAsync(80);
  expect(first.dataset.rtsChain).toBe('fill'); expect(second.dataset.rtsChain).toBe('ready');
  await vi.advanceTimersByTimeAsync(80);
  expect(second.dataset.rtsChain).toBe('fill');
  await vi.advanceTimersByTimeAsync(100);
  expect(parent.getAttribute('data-rts-phase')).toBe('collapse');
  expect(first.dataset.rtsChain).toBe('fill'); expect(second.dataset.rtsChain).toBe('fill');
  await vi.advanceTimersByTimeAsync(80);
  expect(first.dataset.rtsChain).toBe('collapse'); expect(second.dataset.rtsChain).toBe('fill');
  await vi.advanceTimersByTimeAsync(80);
  expect(second.dataset.rtsChain).toBe('collapse');
  dispose(); expect(first.hasAttribute('data-rts-chain')).toBe(false); expect(second.hasAttribute('data-rts-chain')).toBe(false);
  expect(await run.mock.calls[0]![2]).toBe(false);
});
it('cancels the sidebar long-press timer only after a swipe starts', () => {
  const parent = document.querySelector('[data-bb-sidebar-root] [data-parent-card]')!;
  const trigger = parent.closest('li')!; const link = parent.querySelector('a')!;
  let opens = 0; let timer: ReturnType<typeof setTimeout> | undefined;
  trigger.addEventListener('pointerdown', () => { timer = setTimeout(() => { opens++; }, 700); });
  trigger.addEventListener('pointercancel', () => clearTimeout(timer));
  pointer('pointerdown', 200, link); pointer('pointermove', 160, link);
  expect(parent.getAttribute('data-rts-phase')).toBe('drag');
  vi.advanceTimersByTime(800); expect(opens).toBe(0);
  const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
  trigger.dispatchEvent(menu); expect(menu.defaultPrevented).toBe(true);
  pointer('pointerup', 160, link);
  const after = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
  trigger.dispatchEvent(after); expect(after.defaultPrevented).toBe(true);
  vi.advanceTimersByTime(701);
  pointer('pointerdown', 200, link); vi.advanceTimersByTime(700); expect(opens).toBe(1);
  const normal = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
  trigger.dispatchEvent(normal); expect(normal.defaultPrevented).toBe(false);
});
it('leaves desktop BB Sidebar unchanged', () => {
  dispose(); vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
  dispose = mountRecentSwipes(new AbortController().signal);
  expect(document.querySelector('[data-bb-sidebar-root] .rts-row')).toBeNull();
  expect(document.querySelector('[data-root-compose-mobile-recents] .rts-row')).not.toBeNull();
});

it('removes owned rows and gesture guards when all assignments are cleared', () => {
  configureSwipes({right: [], left: []}, false);
  expect(document.querySelector('.rts-row')).toBeNull();
  expect(document.querySelector('[data-bb-sidebar-root] [data-parent-card]')!.hasAttribute('data-no-sidebar-swipe')).toBe(false);
});
