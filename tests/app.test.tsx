// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { act } from '@testing-library/react';
import { loadPluginApp, mountPluginContentScripts, renderSlot } from '@get-bb/plugin-sdk/testing/app';
import type { PluginSidebarThread } from '@get-bb/plugin-sdk/app';
let cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => { for (const fn of cleanups.reverse()) await fn(); cleanups = []; document.body.innerHTML = ''; });
it('validates the SDK registrations, renders a portal and removes it on teardown', async () => {
  document.body.innerHTML = '<section data-root-compose-mobile-recents><ul><li><a href="/threads/thr_one">Thread</a></li></ul></section>';
  const app = await loadPluginApp(() => import('../app'));
  expect(app.contentScripts).toHaveLength(1); expect(app.appOverlays).toHaveLength(1);
  const scripts = await mountPluginContentScripts(app, { pluginId: 'recent-thread-swipes', generation: 1 });
  cleanups.push(() => scripts.lifecycle.dispose());
  const thread = { id: 'thr_one', displayTitle: 'Thread', isPinned: false, isArchived: false, isHidden: false } as PluginSidebarThread;
  let slot: ReturnType<typeof renderSlot>;
  await act(async () => { slot = renderSlot(app.appOverlays[0]!, {}, { sidebarThreads: { threads: [thread] }, rpc: { pending: () => [], getConfig: () => ({ config: {right: ['pin'], left: ['archive', 'delete']}, settleAvailable: false }) } }); });
  cleanups.push(() => slot.lifecycle.unmount());
  await act(async () => { await Promise.resolve(); });
  expect(document.querySelector('.rts-layer .rts-action')).not.toBeNull();
  expect(document.querySelector('.rts-action')?.getAttribute('tabindex')).toBe('-1');
  await scripts.lifecycle.dispose();
  expect(document.querySelector('.rts-layer')).toBeNull();
  expect(document.querySelector('li')?.classList.contains('rts-row')).toBe(false);
});
