export function mountEdgeFix(signal: AbortSignal) {
  const nav = navigator as Navigator & { standalone?: boolean };
  if (!/iPhone|iPod/.test(nav.userAgent) || nav.standalone !== true) return;
  let start: { id: number; x: number; y: number; horizontal: boolean } | null = null;
  const find = (list: TouchList, id: number) => Array.from(list).find(t => t.identifier === id);
  const onStart = (event: TouchEvent) => {
    if (event.touches.length !== 1 || start || !event.cancelable) return;
    const touch = event.touches[0], target = event.target;
    if (touch.clientX >= 24 || !(target instanceof Element) || !target.closest('[data-sidebar="inset"]') || target.closest('a,button,input,textarea,select,[contenteditable="true"],[data-no-sidebar-swipe],[data-sidebar="panel"]')) return;
    if (document.querySelector('[data-sidebar="panel"][data-state="open"]')) return;
    const toggle = document.querySelector<HTMLButtonElement>('button[data-sidebar="trigger"]');
    if (!toggle || toggle.getAttribute('aria-expanded') === 'true') return;
    start = { id: touch.identifier, x: touch.clientX, y: touch.clientY, horizontal: false };
    event.preventDefault();
  };
  const onMove = (event: TouchEvent) => {
    if (!start) return;
    const touch = find(event.touches, start.id);
    if (!touch) { start = null; return; }
    const dx = touch.clientX - start.x, dy = touch.clientY - start.y;
    if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { start = null; return; }
    if (dx > 12 && dx > Math.abs(dy) * 1.25) start.horizontal = true;
    if (start.horizontal && event.cancelable) event.preventDefault();
  };
  const onEnd = (event: TouchEvent) => {
    if (!start) return;
    const touch = find(event.changedTouches, start.id), current = start;
    start = null;
    if (!touch || !current.horizontal || touch.clientX - current.x < 60) return;
    document.querySelector<HTMLButtonElement>('button[data-sidebar="trigger"][aria-expanded="false"]')?.click();
  };
  const onCancel = () => { start = null; };
  window.addEventListener('touchstart', onStart, { capture: true, passive: false, signal });
  window.addEventListener('touchmove', onMove, { capture: true, passive: false, signal });
  window.addEventListener('touchend', onEnd, { capture: true, signal });
  window.addEventListener('touchcancel', onCancel, { capture: true, signal });
}
