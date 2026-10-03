// Trusted mobile touch check; temporary Pin changes are restored in finally.
const p = await browser.getPage('main');
const mobile = await p.evaluate(() => innerWidth < 768 && navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches);
if (!mobile) throw new Error('Requires touch-enabled mobile emulation.');
await p.waitForFunction(() => document.querySelectorAll('li.rts-row').length >= 2);
const rpc = (method, input) => p.evaluate(async (method, input) => {
  const r = await fetch(`/api/v1/plugins/recent-thread-swipes/rpc/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
  const body = await r.json(); if (!body.ok) throw new Error(JSON.stringify(body)); return body.result;
}, method, input);
const baseline = new Set((await rpc('pending', null)).map(t => t.id));
const hrefs = await p.evaluate(() => [...document.querySelectorAll('li.rts-row')].slice(0, 2).map(e => e.querySelector('a').getAttribute('href')));
await p.evaluate(() => {
  window.__undoTiming = { up: 0, shown: 0, peak: 0 };
  window.__undoLog = new AbortController();
  document.addEventListener('pointerup', e => {
    if (e.target.closest('li.rts-row')) window.__undoTiming.up = performance.now();
  }, { capture: true, signal: window.__undoLog.signal });
  window.__undoObserver = new MutationObserver(() => {
    const count = document.querySelectorAll('.rts-undo').length;
    window.__undoTiming.peak = Math.max(window.__undoTiming.peak, count);
    if (count && !window.__undoTiming.shown) window.__undoTiming.shown = performance.now();
  });
  window.__undoObserver.observe(document.body, { childList: true, subtree: true });
});
const c = await p.createCDPSession();
const send = (type, x, y) => c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y }] });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const pin = async href => {
  const rect = await p.evaluate(href => [...document.querySelectorAll('li.rts-row')].find(e => e.querySelector('a').getAttribute('href') === href).getBoundingClientRect().toJSON(), href);
  const y = rect.top + rect.height / 2;
  await send('touchStart', 80, y);
  for (const x of [100, 130, 165, 210]) { await send('touchMove', x, y); await pause(20); }
  await send('touchEnd');
};
let result;
try {
  await pin(hrefs[0]);
  await p.waitForFunction(() => window.__undoTiming.shown > 0);
  const timing = await p.evaluate(() => ({ ...window.__undoTiming, phase: document.querySelector('li.rts-row').dataset.rtsPhase }));
  if (timing.shown - timing.up > 100 || timing.phase !== 'fill') throw new Error(`Undo appeared too late: ${JSON.stringify(timing)}`);
  // A second row can be committed while the first is still animating.
  await pin(hrefs[1]);
  await pause(550);
  const visible = await p.evaluate(() => ({ count: document.querySelectorAll('.rts-undo').length, peak: window.__undoTiming.peak, text: document.querySelector('.rts-undo')?.textContent }));
  if (visible.count !== 1 || visible.peak !== 1) throw new Error(`Undo notifications stacked: ${JSON.stringify(visible)}`);
  const tickets = (await rpc('pending', null)).filter(t => !baseline.has(t.id));
  if (tickets.length !== 2) throw new Error(`Expected two completed Pin actions, got ${tickets.length}`);
  await p.shot({ type: 'jpeg', maxEdge: 960, quality: 75 });
  const position = await p.evaluate(() => { const r = document.querySelector('.rts-undo button').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await send('touchStart', position.x, position.y); await send('touchEnd');
  await p.waitForFunction(() => !document.querySelector('.rts-undo'));
  const remaining = (await rpc('pending', null)).filter(t => !baseline.has(t.id));
  const secondId = hrefs[1].split('/').at(-1);
  if (remaining.length !== 1 || remaining[0].threadId === secondId) throw new Error('Undo did not target the latest gesture.');
  result = { width: 390, delayMs: timing.shown - timing.up, phaseAtToast: timing.phase, ...visible, latestUndone: true };
} finally {
  await send('touchCancel').catch(() => {}); await c.detach();
  await pause(550);
  for (const ticket of await rpc('pending', null)) if (!baseline.has(ticket.id)) await rpc('undo', { id: ticket.id });
  await p.evaluate(() => { window.__undoLog.abort(); window.__undoObserver.disconnect(); });
}
result;
