import { afterEach, expect, it, vi } from 'vitest';
import { createFakePluginHost, makeThreadResponse } from '@get-bb/plugin-sdk/testing';
import plugin from '../server';
import { applyInput } from '../src/apply-input';
let host: ReturnType<typeof createFakePluginHost>;
afterEach(async () => { await host?.harness.lifecycle.dispose(); vi.useRealTimers(); });
it.each(['park', 'snooze_1h'])('handles Undo for %s', async action => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-10T12:00:00Z'));
  const thread = makeThreadResponse({ id: 'thr_x', archivedAt: null, pinnedAt: 123 });
  let row = { threadId: thread.id, parkedAt: null as number | null, settledAt: null as number | null, snoozedUntil: null as number | null, snoozedAt: null as number | null };
  const calls: string[] = [];
  const callRpc = async (args: { method: string; input: {snoozedUntil?: number} }) => {
    calls.push(args.method);
    if (args.method === 'listLifecycle') return { rows: [row] };
    if (args.method === 'park') { thread.pinnedAt = null; row = { ...row, parkedAt: Date.now() }; }
    if (args.method === 'snooze') { thread.pinnedAt = null; row = { ...row, snoozedUntil: args.input.snoozedUntil!, snoozedAt: Date.now() }; }
    if (args.method === 'resume' || args.method === 'unsnooze') row = { ...row, parkedAt: null, snoozedUntil: null, snoozedAt: null };
    return { ok: true };
  };
  host = createFakePluginHost({ pluginId: 'recent-thread-swipes', sdk: { threads: { get: async () => thread, list: (async () => [{ ...thread, status: 'idle', hasPendingInteraction: false, queuedWork: 'none', activity: { activeWorkflowCount: 0, activeBackgroundAgentCount: 0, activeBackgroundCommandCount: 0, activePlanModeCount: 0 } }]) as never, pin: async () => { thread.pinnedAt = Date.now(); return thread; } }, plugins: { callRpc: callRpc as never } } });
  await plugin(host.bb);
  const input = applyInput(thread.id, action as 'park' | 'snooze_1h', action === 'snooze_1h' ? Date.now() + 3600000 : undefined);
  expect(Object.hasOwn(input, 'snoozedUntil')).toBe(action === 'snooze_1h');
  const ticket = await host.harness.behavior.callRpc('apply', input) as {id:string};
  if (action === 'park') {
    expect(await host.harness.behavior.callRpc('pending', null)).toEqual([]);
    await expect(host.harness.behavior.callRpc('undo', { id: ticket.id })).rejects.toThrow();
    expect(calls).not.toContain('resume'); expect(calls).not.toContain('unsnooze');
  } else {
    expect(await host.harness.behavior.callRpc('pending', null)).toHaveLength(1);
    await host.harness.behavior.callRpc('undo', { id: ticket.id });
    expect(calls).toContain('unsnooze'); expect(row.snoozedUntil).toBeNull();
    expect(thread.pinnedAt).not.toBeNull();
    expect(await host.harness.behavior.callRpc('pending', null)).toEqual([]);
  }
});
it('keeps a newer snooze when Undo is used', async () => {
  const thread = makeThreadResponse({ id: 'thr_x', archivedAt: null, pinnedAt: null });
  let until = Date.now() + 3_600_000;
  const callRpc = vi.fn(async ({ method }: { method: string }) => method === 'listLifecycle' ? { rows: [{ threadId: thread.id, snoozedUntil: until }] } : { ok: true });
  host = createFakePluginHost({ pluginId: 'recent-thread-swipes', sdk: { threads: { get: async () => thread, list: (async () => [{ ...thread, status: 'idle', hasPendingInteraction: false, queuedWork: 'none', activity: { activeWorkflowCount: 0, activeBackgroundAgentCount: 0, activeBackgroundCommandCount: 0, activePlanModeCount: 0 } }]) as never }, plugins: { callRpc: callRpc as never } } });
  await plugin(host.bb);
  const ticket = await host.harness.behavior.callRpc('apply', applyInput(thread.id, 'snooze_1h', until)) as { id: string };
  until += 3_600_000;
  await expect(host.harness.behavior.callRpc('undo', { id: ticket.id })).rejects.toThrow('Snooze has changed');
  expect(callRpc.mock.calls.map(([args]) => args.method)).not.toContain('unsnooze');
});
it('retries pinning after the thread was woken but pin failed', async () => {
  const thread = makeThreadResponse({ id: 'thr_retry', archivedAt: null, pinnedAt: 123 });
  let until: number | null = null;
  const callRpc = vi.fn(async ({ method, input }: { method: string; input: { snoozedUntil?: number } }) => {
    if (method === 'snooze') { until = input.snoozedUntil!; thread.pinnedAt = null; }
    if (method === 'unsnooze') until = null;
    return method === 'listLifecycle' ? { rows: [{ threadId: thread.id, snoozedUntil: until }] } : { ok: true };
  });
  const pin = vi.fn().mockRejectedValueOnce(new Error('offline')).mockImplementation(async () => { thread.pinnedAt = 456; return thread; });
  host = createFakePluginHost({ pluginId: 'recent-thread-swipes', sdk: { threads: { get: async () => thread, pin, list: (async () => [{ ...thread, status: 'idle', hasPendingInteraction: false, queuedWork: 'none', activity: { activeWorkflowCount: 0, activeBackgroundAgentCount: 0, activeBackgroundCommandCount: 0, activePlanModeCount: 0 } }]) as never }, plugins: { callRpc: callRpc as never } } });
  await plugin(host.bb);
  const ticket = await host.harness.behavior.callRpc('apply', applyInput(thread.id, 'snooze_1h', Date.now() + 3600000)) as { id: string };
  await expect(host.harness.behavior.callRpc('undo', { id: ticket.id })).rejects.toThrow('offline');
  await host.harness.behavior.callRpc('undo', { id: ticket.id });
  expect(thread.pinnedAt).toBe(456);
  expect(callRpc.mock.calls.filter(([args]) => args.method === 'unsnooze')).toHaveLength(1);
});
it('rejects parking a working thread before calling BB Sidebar', async () => {
  const thread = makeThreadResponse({id:'thr_busy', archivedAt:null, pinnedAt:null});
  const callRpc = vi.fn();
  host = createFakePluginHost({pluginId:'recent-thread-swipes', sdk:{threads:{get:async()=>thread, list:(async()=>[{...thread,status:'active',hasPendingInteraction:false,queuedWork:'none',activity:{activeWorkflowCount:0,activeBackgroundAgentCount:0,activeBackgroundCommandCount:0,activePlanModeCount:0}}]) as never},plugins:{callRpc:callRpc as never}}});
  await plugin(host.bb);
  await expect(host.harness.behavior.callRpc('apply',{threadId:thread.id,action:'park'})).rejects.toThrow('working');
  expect(callRpc).not.toHaveBeenCalled();
});
