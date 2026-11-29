// @vitest-environment jsdom
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { mountEdgeFix } from '../src/ios-sidebar-edge';
let controller: AbortController;
beforeEach(() => {
  Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'iPhone' });
  Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
  document.body.innerHTML = '<button data-sidebar="trigger" aria-expanded="false"></button><main data-sidebar="inset"><div id="target"></div></main>';
  controller = new AbortController(); mountEdgeFix(controller.signal);
});
afterEach(() => controller.abort());
function touch(type: string, x: number, y: number, end = false) {
 const event = new Event(type, { bubbles: true, cancelable: true });
 const point = { identifier: 1, clientX: x, clientY: y };
 Object.defineProperties(event, { touches: { value: end ? [] : [point] }, changedTouches: { value: end ? [point] : [] } });
 document.querySelector('#target')!.dispatchEvent(event); return event;
}
it('opens sidebar on a right swipe from the edge', () => {
 const click = vi.fn(); document.querySelector('button')!.addEventListener('click', click);
 expect(touch('touchstart', 5, 50).defaultPrevented).toBe(true);
 touch('touchmove', 80, 51); touch('touchend', 90, 51, true); expect(click).toHaveBeenCalledOnce();
});
it('leaves normal area and vertical swipes alone', () => {
 const click = vi.fn(); document.querySelector('button')!.addEventListener('click', click);
 expect(touch('touchstart', 30, 50).defaultPrevented).toBe(false); touch('touchend', 100, 50, true);
 touch('touchstart', 5, 50); touch('touchmove', 7, 100); touch('touchend', 80, 100, true);
 expect(click).not.toHaveBeenCalled();
});
