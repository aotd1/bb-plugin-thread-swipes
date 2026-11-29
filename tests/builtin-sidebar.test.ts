// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { connectBridge, mountRecentSwipes, refreshSwipes } from '../src/enhancer';

it('adds mobile swipe only to root rows in the built-in sidebar and restores guards on cleanup', () => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
  document.body.innerHTML = `<aside data-sidebar="content"><div data-sidebar-rename-row><span><a data-sidebar-thread-id="thr_root" href="/projects/proj_a/threads/thr_root">Root</a></span></div><div data-sidebar-rename-row><span><a data-sidebar-thread-id="thr_child" href="/projects/proj_a/threads/thr_child">Child</a></span></div></aside>`;
  const rows = document.querySelectorAll<HTMLElement>('[data-sidebar-rename-row]');
  rows.forEach(row => { row.getBoundingClientRect = () => ({ width: 300, height: 40 } as DOMRect); });
  const run = vi.fn(async (_id, _action, _animation) => {});
  const dispose = mountRecentSwipes(new AbortController().signal);
  const disconnect = connectBridge({ thread: id => ({ isPinned: false, displayTitle: id, parentThreadId: id === 'thr_child' ? 'thr_root' : null }), run, report: vi.fn() });
  expect(rows[0]!.classList.contains('rts-row')).toBe(true);
  expect(rows[1]!.classList.contains('rts-row')).toBe(false);
  const pointer = (type: string, x: number, target: Element) => { const e = new MouseEvent(type, { clientX: x, clientY: 10, button: 0, bubbles: true, cancelable: true }); Object.defineProperties(e, { pointerId: { value: 1 }, isPrimary: { value: true } }); target.dispatchEvent(e); };
  const link = rows[0]!.querySelector('a')!;
  pointer('pointerdown', 250, link); pointer('pointermove', 130, link); pointer('pointerup', 130, link);
  expect(run).toHaveBeenCalledWith('thr_root', 'archive', expect.any(Promise));
  refreshSwipes();
  disconnect(); dispose();
  expect(rows[0]!.hasAttribute('data-no-sidebar-swipe')).toBe(false);
  vi.unstubAllGlobals(); document.body.innerHTML = '';
});
