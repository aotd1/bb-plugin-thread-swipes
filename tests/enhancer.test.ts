// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountRecentSwipes, connectBridge, getSnapshot } from '../src/enhancer';
let dispose: () => void, disconnect: () => void, row: HTMLLIElement, link: HTMLAnchorElement;
const run = vi.fn(async (_id: string, _action: string, animation: Promise<boolean>) => { await animation; }), report = vi.fn();
function pointer(type: string, x: number, y = 20, target: Element = link, primary = true, pointerId = 1) {
  const event = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, button: 0 });
  Object.defineProperties(event, { pointerId: { value: pointerId }, isPrimary: { value: primary } });
  target.dispatchEvent(event); return event;
}
beforeEach(() => {
  vi.useFakeTimers(); run.mockClear(); report.mockClear();
  document.body.innerHTML = '<section data-root-compose-mobile-recents><ul><li style="padding-left:8px"><button aria-expanded="true">Children</button><a href="/threads/thr_one">A thread</a></li></ul></section><aside><li><a href="/threads/thr_other">Sidebar</a></li></aside>';
  row = document.querySelector('section li')!; link = row.querySelector('a')!;
  row.getBoundingClientRect = () => ({ width: 400, height: 60, top: 0, left: 0, right: 400, bottom: 60, x: 0, y: 0, toJSON() {} });
  dispose = mountRecentSwipes(new AbortController().signal);
  disconnect = connectBridge({ thread: () => ({ isPinned: false, displayTitle: 'A thread' }), run, report });
});
afterEach(() => { disconnect(); dispose(); vi.useRealTimers(); document.body.innerHTML = ''; });
describe('native recent row enhancement', () => {
  it('continues a touch swipe when implicit capture moves from a child to the row', async () => {
    pointer('pointerdown', 300); pointer('pointermove', 275);
    expect(row.dataset.rtsPhase).toBe('drag');
    expect(getSnapshot()[0]?.armed).toBe(false);
    pointer('lostpointercapture', 275, 20, link);
    expect(row.dataset.rtsPhase).toBe('drag');
    pointer('pointermove', 150, 20, row);
    expect(getSnapshot()[0]?.armed).toBe(true);
    expect(row.style.getPropertyValue('--rts-offset')).toBe('-150px');
    pointer('pointerup', 150, 20, row);
    await vi.advanceTimersByTimeAsync(490);
    expect(run).toHaveBeenCalledExactlyOnceWith('thr_one', 'archive', expect.any(Promise));
  });
  it('cancels a real loss of capture from the owning row', async () => {
    pointer('pointerdown', 300); pointer('pointermove', 150);
    pointer('lostpointercapture', 150, 20, row);
    expect(row.dataset.rtsPhase).toBe('spring');
    pointer('pointerup', 150, 20, row);
    await vi.advanceTimersByTimeAsync(500);
    expect(run).not.toHaveBeenCalled();
  });
  it('excludes Recent rows from BB panel gestures and restores original guards on disable', () => {
    expect(link.closest('[data-no-sidebar-swipe]')).toBe(row);
    expect(link.closest('[data-no-secondary-panel-swipe]')).toBe(row);
    expect(document.querySelector('aside [data-no-sidebar-swipe]')).toBeNull();
    dispose();
    expect(row.hasAttribute('data-no-sidebar-swipe')).toBe(false);
    expect(row.hasAttribute('data-no-secondary-panel-swipe')).toBe(false);
    row.setAttribute('data-no-sidebar-swipe', 'existing');
    dispose = mountRecentSwipes(new AbortController().signal);
    expect(row.getAttribute('data-no-sidebar-swipe')).toBe('');
    dispose();
    expect(row.getAttribute('data-no-sidebar-swipe')).toBe('existing');
  });

  it('springs gray gestures back without acting or opening the thread', async () => {
    pointer('pointerdown', 200); pointer('pointermove', 150);
    expect(getSnapshot()[0]?.armed).toBe(false);
    pointer('pointerup', 150);
    expect(row.dataset.rtsPhase).toBe('spring');
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 });
    link.dispatchEvent(click); expect(click.defaultPrevented).toBe(true);
    await vi.advanceTimersByTimeAsync(500); expect(run).not.toHaveBeenCalled();
    expect(row.dataset.rtsPhase).toBe('idle');
  });
  it('starts Undo at release while keeping fill and collapse before the mutation', async () => {
    pointer('pointerdown', 300); pointer('pointermove', 170); pointer('pointerup', 170); pointer('pointerup', 170);
    expect(row.dataset.rtsPhase).toBe('fill'); expect(row.style.getPropertyValue('--rts-offset')).toBe('-400px');
    expect(run).toHaveBeenCalledExactlyOnceWith('thr_one', 'archive', expect.any(Promise));
    let ready = false; void run.mock.calls[0]![2].then(value => { ready = value; });
    expect(ready).toBe(false);
    await vi.advanceTimersByTimeAsync(260); expect(row.dataset.rtsPhase).toBe('collapse');
    expect(ready).toBe(false);
    await vi.advanceTimersByTimeAsync(230); expect(ready).toBe(true);
    expect(row.dataset.rtsPhase).toBe('hidden');
  });
  it('deep swipe chooses delete; pin keeps its row', async () => {
    pointer('pointerdown', 300); pointer('pointermove', 50); pointer('pointerup', 50);
    await vi.advanceTimersByTimeAsync(490); expect(run).toHaveBeenCalledWith('thr_one', 'delete', expect.any(Promise));
    dispose(); dispose = mountRecentSwipes(new AbortController().signal);
    pointer('pointerdown', 60); pointer('pointermove', 220); pointer('pointerup', 220);
    await vi.advanceTimersByTimeAsync(260); expect(run).toHaveBeenCalledWith('thr_one', 'pin', expect.any(Promise));
    expect(row.dataset.rtsPhase).toBe('spring');
  });
  it('lets vertical scrolling, normal taps and child controls pass', async () => {
    pointer('pointerdown', 200); const move = pointer('pointermove', 205, 100);
    expect(move.defaultPrevented).toBe(false); pointer('pointerup', 205, 100);
    let blockedByPlugin = true;
    link.addEventListener('click', event => { blockedByPlugin = event.defaultPrevented; event.preventDefault(); }, { once: true });
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }); link.dispatchEvent(click);
    expect(blockedByPlugin).toBe(false);
    pointer('pointerdown', 200, 20, row.querySelector('button')!); pointer('pointermove', 20); pointer('pointerup', 20);
    await vi.advanceTimersByTimeAsync(500); expect(run).not.toHaveBeenCalled();
  });
  it('cancels pointer loss and multiple touches, and restores DOM on disable', async () => {
    pointer('pointerdown', 300); pointer('pointermove', 100); pointer('pointerdown', 100, 20, link, false, 2);
    await vi.advanceTimersByTimeAsync(500); expect(run).not.toHaveBeenCalled();
    pointer('pointerdown', 300); pointer('pointermove', 100); pointer('pointercancel', 100);
    await vi.advanceTimersByTimeAsync(500); expect(run).not.toHaveBeenCalled();
    dispose(); expect(row.classList.contains('rts-row')).toBe(false);
    expect(row.querySelector('.rts-layer')).toBeNull(); expect(row.style.cssText).toBe('padding-left: 8px;');
    expect(document.querySelector('aside li')?.className).toBe('');
  });
  it('signals animation cancellation after disposal so the bridge skips mutation', async () => {
    pointer('pointerdown', 300); pointer('pointermove', 170); pointer('pointerup', 170);
    dispose(); await vi.advanceTimersByTimeAsync(1000);
    expect(await run.mock.calls[0]![2]).toBe(false);
  });
  it('restores a failed action and reports the error', async () => {
    run.mockImplementationOnce(async (_id, _action, animation) => { await animation; throw new Error('Offline'); });
    pointer('pointerdown', 300); pointer('pointermove', 170); pointer('pointerup', 170);
    await vi.advanceTimersByTimeAsync(490); expect(row.dataset.rtsPhase).toBe('spring'); expect(report).toHaveBeenCalled();
  });
});
