import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakePluginHost, makeThreadResponse } from '@get-bb/plugin-sdk/testing';
import plugin from '../server';
import type { UndoTicket } from '../server';
let host: ReturnType<typeof createFakePluginHost>;
let thread = makeThreadResponse({ id: 'thr_one', archivedAt: null, pinnedAt: null });
let child = makeThreadResponse({ id: 'thr_child', parentThreadId: 'thr_one', archivedAt: null });
const deleted = vi.fn(), restored: string[] = [];
let failRestore = false;
beforeEach(async () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-09-30T12:00:00Z'));
  thread = makeThreadResponse({ id: 'thr_one', archivedAt: null, pinnedAt: null });
  child = makeThreadResponse({ id: 'thr_child', parentThreadId: 'thr_one', archivedAt: null });
  deleted.mockClear(); restored.length = 0; failRestore = false;
  host = createFakePluginHost({ pluginId: 'recent-thread-swipes', sdk: { threads: {
    get: async ({ threadId }) => threadId === child.id ? child : thread,
    pin: async () => { thread.pinnedAt = Date.now(); return thread; },
    unpin: async () => { thread.pinnedAt = null; return thread; },
    archive: async () => { thread.archivedAt = Date.now(); child.archivedAt = Date.now(); return { ok: true, archivedThreadIds: [child.id, thread.id] }; },
    unarchive: async ({ threadId }) => {
      if (failRestore) throw new Error('Offline');
      if (threadId === child.id && thread.archivedAt !== null) throw new Error('Owner still archived');
      restored.push(threadId); (threadId === child.id ? child : thread).archivedAt = null; return { ok: true };
    },
    delete: async args => { deleted(args); return { ok: true }; },
  } } });
  await plugin(host.bb);
});
afterEach(async () => { await host.harness.lifecycle.dispose(); vi.useRealTimers(); });
const apply = (action: string) => host.harness.behavior.callRpc('apply', { threadId: thread.id, action }) as Promise<UndoTicket>;
describe('reversible swipe actions', () => {
  it('delays deletion and Undo restores owner before descendants', async () => {
    const ticket = await apply('delete'); expect(deleted).not.toHaveBeenCalled();
    expect(thread.archivedAt).not.toBeNull();
    await host.harness.behavior.callRpc('undo', { id: ticket.id });
    expect(restored).toEqual([thread.id, child.id]);
    const svc = host.harness.behavior.runService('finish-deletes');
    await vi.advanceTimersByTimeAsync(11_000);
    svc.controller.abort(); await svc.done; expect(deleted).not.toHaveBeenCalled();
  });
  it('deletes only after the undo window and survives plugin reload', async () => {
    await apply('delete');
    host = await host.harness.lifecycle.reload(plugin);
    const svc = host.harness.behavior.runService('finish-deletes');
    await vi.advanceTimersByTimeAsync(9_500); expect(deleted).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(750); expect(deleted).toHaveBeenCalledExactlyOnceWith({ threadId: thread.id, childThreadsConfirmed: true });
    svc.controller.abort(); await svc.done;
  });
  it('rejects late undo and cancels deletion when restored elsewhere', async () => {
    const ticket = await apply('delete'); thread.archivedAt = null;
    vi.setSystemTime(Date.now() + 11_000);
    await expect(host.harness.behavior.callRpc('undo', { id: ticket.id })).rejects.toThrow('expired');
    const svc = host.harness.behavior.runService('finish-deletes');
    await vi.advanceTimersByTimeAsync(300); svc.controller.abort(); await svc.done;
    expect(deleted).not.toHaveBeenCalled();
  });
  it('removes destructive intent even if Undo restoration fails', async () => {
    const ticket = await apply('delete'); failRestore = true;
    await expect(host.harness.behavior.callRpc('undo', { id: ticket.id })).rejects.toThrow('Offline');
    const svc = host.harness.behavior.runService('finish-deletes');
    await vi.advanceTimersByTimeAsync(11_000); svc.controller.abort(); await svc.done;
    expect(deleted).not.toHaveBeenCalled();
  });
  it('allows immediate pin then unpin and supersedes obsolete undo', async () => {
    const first = await apply('pin'); expect(thread.pinnedAt).not.toBeNull();
    const second = await apply('pin'); expect(thread.pinnedAt).toBeNull();
    const pending = await host.harness.behavior.callRpc('pending', null) as UndoTicket[];
    expect(pending.map(t => t.id)).toEqual([second.id]);
    await expect(host.harness.behavior.callRpc('undo', { id: first.id })).rejects.toThrow();
    await host.harness.behavior.callRpc('undo', { id: second.id }); expect(thread.pinnedAt).not.toBeNull();
  });
  it('keeps archive undo reversible without scheduling deletion', async () => {
    const ticket = await apply('archive');
    await host.harness.behavior.callRpc('undo', { id: ticket.id });
    expect(thread.archivedAt).toBeNull(); expect(child.archivedAt).toBeNull(); expect(deleted).not.toHaveBeenCalled();
  });
});


describe('swipe configuration', () => {
  it('persists sequential assignments through reload, including empty directions', async () => {
    const config = { right: [], left: ['settle', 'delete', 'pin'] };
    await host.harness.behavior.callRpc('setConfig', config);
    host = await host.harness.lifecycle.reload(plugin);
    const result = await host.harness.behavior.callRpc('getConfig', null) as {config: unknown};
    expect(result.config).toEqual(config);
  });
  it('rejects more than three assignments', async () => {
    await expect(host.harness.behavior.callRpc('setConfig', { right: ['pin','pin','pin','pin'], left: [] })).rejects.toThrow();
  });
});

describe('Settle integration', () => {
  it('uses Sidebar undo token rather than returning the tree to a guessed state', async () => {
    const token = '12345678-1234-4234-8234-123456789012';
    const calls: {method: string; input: unknown}[] = [];
    await host.harness.lifecycle.dispose();
    host = createFakePluginHost({ pluginId: 'recent-thread-swipes', sdk: { threads: {
      get: async () => thread,
    }, plugins: { callRpc: (async (args: {method: string; input: unknown}) => { calls.push({ method: args.method, input: args.input }); return args.method === 'settle' ? { ok: true, undoToken: token } : { ok: true }; }) as never } } });
    await plugin(host.bb);
    const ticket = await apply('settle');
    await host.harness.behavior.callRpc('undo', { id: ticket.id });
    expect(calls).toEqual([{ method: 'settle', input: { threadId: thread.id } }, { method: 'unsettle', input: { threadId: thread.id, undoToken: token } }]);
  });
});
