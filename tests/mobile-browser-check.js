// Run inside an explicitly opened BB browser-automation session with --script-file.
// Uses Chrome's trusted touch input, never synthetic DOM PointerEvents.
// Archive/Delete are held then cancelled; Pin is completed and immediately undone.
const p = await browser.getPage('main');
const viewport = await p.evaluate(() => ({ width: innerWidth, coarse: matchMedia('(pointer: coarse)').matches, touches: navigator.maxTouchPoints }));
if (viewport.width >= 768 || !viewport.coarse || !viewport.touches) throw new Error('Requires a mobile viewport with touch emulation.');
await p.waitForFunction(() => !!document.querySelector('li.rts-row[data-no-sidebar-swipe]'));
await p.evaluate(() => {
  const button = [...document.querySelectorAll('button')].find(e => e.getAttribute('aria-label')?.startsWith('Toggle sidebar'));
  if (button?.getAttribute('aria-expanded') === 'true') button.click();
});
await p.waitForFunction(() => document.querySelector('li.rts-row').getBoundingClientRect().left < 25);
const c = await p.createCDPSession();
const pause = () => new Promise(resolve => setTimeout(resolve, 45));
const send = (type, x, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y }] });
const rowState = () => p.evaluate(() => {
  const row = document.querySelector('li.rts-row'), action = row.querySelector('.rts-action');
  return { phase: row.dataset.rtsPhase, offset: Number.parseFloat(row.style.getPropertyValue('--rts-offset')), action: action.dataset.action, armed: action.dataset.armed,
    sidebar: [...document.querySelectorAll('button')].find(e => e.getAttribute('aria-label')?.startsWith('Toggle sidebar'))?.getAttribute('aria-expanded') };
});
const rect = await p.evaluate(() => document.querySelector('li.rts-row').getBoundingClientRect().toJSON());
const y = rect.top + rect.height / 2;
const checks = [];
try {
  await send('touchStart', 310, y);
  await send('touchMove', 290, y); await pause();
  const gray = await rowState();
  if (gray.phase !== 'drag' || gray.armed !== 'false') throw new Error('Short touch swipe was cancelled instead of staying gray.');
  for (const x of [260, 230, 200, 175]) { await send('touchMove', x, y); await pause(); }
  const archive = await rowState();
  if (archive.phase !== 'drag' || archive.action !== 'archive' || archive.armed !== 'true') throw new Error('Touch could not reach Archive.');
  await p.waitForFunction(() => getComputedStyle(document.querySelector('li.rts-row .rts-action')).backgroundColor === 'rgb(38, 133, 46)');
  await p.shot({ type: 'jpeg', maxEdge: 960, quality: 80 });
  for (const x of [145, 115, 80]) { await send('touchMove', x, y); await pause(); }
  const deep = await rowState();
  if (deep.phase !== 'drag' || deep.action !== 'delete' || deep.armed !== 'true') throw new Error('Touch could not reach Delete.');
  await p.waitForFunction(() => getComputedStyle(document.querySelector('li.rts-row .rts-action')).backgroundColor === 'rgb(229, 38, 50)');
  await p.shot({ type: 'jpeg', maxEdge: 960, quality: 80 });
  await send('touchCancel');
  await p.waitForFunction(() => document.querySelector('li.rts-row').dataset.rtsPhase === 'idle');
  checks.push({ gray, archive, deep });

  await send('touchStart', 80, y);
  for (const x of [100, 125, 155, 185, 220]) { await send('touchMove', x, y); await pause(); }
  const right = await rowState();
  if (right.phase !== 'drag' || right.action !== 'pin' || right.armed !== 'true' || right.sidebar !== 'false') throw new Error('Right touch swipe opened sidebar or did not reach Pin.');
  await send('touchEnd');
  await p.waitForFunction(() => !!document.querySelector('.rts-undo'));
  const undo = await p.evaluate(() => {
    const button = document.querySelector('.rts-undo button'), r = button.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, label: button.textContent };
  });
  // Wait until Sonner's entry transition has completed before tapping its button.
  await p.waitForFunction(() => document.querySelector('.rts-undo').getBoundingClientRect().bottom < innerHeight - 12);
  const undoPosition = await p.evaluate(() => { const r = document.querySelector('.rts-undo button').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await send('touchStart', undoPosition.x, undoPosition.y); await send('touchEnd');
  await p.waitForFunction(() => !document.querySelector('.rts-undo'));
  checks.push({ right, undoLabel: undo.label });

  await send('touchStart', 260, y); await send('touchMove', 230, y); await pause(); await send('touchEnd');
  await p.waitForFunction(() => document.querySelector('li.rts-row').dataset.rtsPhase === 'idle');
  checks.push({ grayRelease: await rowState() });

  await send('touchStart', 200, y);
  for (const dy of [15, 35, 65, 100]) { await send('touchMove', 202, y - dy); await pause(); }
  const vertical = await rowState(); await send('touchEnd');
  if (vertical.phase === 'drag' || vertical.sidebar !== 'false') throw new Error('Vertical touch scroll was claimed as a swipe.');
  checks.push({ vertical });
} finally {
  // Chrome rejects cancellation if the preceding touchEnd already ended input.
  await send('touchCancel').catch(() => {});
  await c.detach();
}
({ viewport, checks });
