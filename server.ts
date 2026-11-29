import { randomUUID } from 'node:crypto';
import { defineRpcContract, type BbPluginApi } from '@get-bb/plugin-sdk';
import { z } from 'zod';
import { actionSchema, configSchema, DEFAULT_CONFIG, DEFAULT_SNOOZE_PRESETS, hasUndo } from './src/config';

export const UNDO_MS = 10_000;

const ticketSchema = z.object({
  id: z.string(), threadId: z.string(), action: actionSchema,
  label: z.string(), expiresAt: z.number(),
});
export type UndoTicket = z.infer<typeof ticketSchema>;
export const rpcContract = defineRpcContract({
  apply: { input: z.object({ threadId: z.string().min(1).max(120), action: actionSchema, snoozedUntil: z.number().int().positive().optional() }), output: ticketSchema },
  getConfig: { input: z.null(), output: z.object({ config: configSchema, settleAvailable: z.boolean(), sidebarInstalled: z.boolean().nullable(), snoozePresets: z.string() }) },
  setConfig: { input: configSchema, output: configSchema },
  undo: { input: z.object({ id: z.string().uuid() }), output: z.object({ ok: z.literal(true) }) },
  pending: { input: z.null(), output: z.array(ticketSchema) },
});
const storedSchema = ticketSchema.extend({
  beforePinned: z.boolean(), archivedIds: z.array(z.string()), archivedAt: z.number().nullable(), settleToken: z.string().uuid().optional(), snoozedUntil: z.number().optional(), wokeForUndo: z.boolean().optional(),
});
type StoredTicket = z.infer<typeof storedSchema>;
function sleep(ms: number, signal: AbortSignal) {
  if (signal.aborted) return Promise.resolve();
  return new Promise<void>(resolve => {
    const finish = () => { clearTimeout(timer); signal.removeEventListener('abort', finish); resolve(); };
    const timer = setTimeout(finish, ms); signal.addEventListener('abort', finish, { once: true });
  });
}

export default function plugin(bb: BbPluginApi) {
  const db = bb.storage.database();
  bb.storage.migrate(db, ['CREATE TABLE undo_tickets (id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, expires_at INTEGER NOT NULL, phase TEXT NOT NULL, payload TEXT NOT NULL)']);
  // Interrupted preparation never schedules destructive deletion. The thread
  // may be archived, and is still recoverable from BB's ordinary Archive list.
  db.prepare("DELETE FROM undo_tickets WHERE phase = 'preparing'").run();
  let queue = Promise.resolve();
  function serial<T>(work: () => Promise<T>): Promise<T> {
    const result = queue.then(work); queue = result.then(() => {}, () => {}); return result;
  }
  const remove = (id: string) => db.prepare('DELETE FROM undo_tickets WHERE id = ?').run(id);
  function save(ticket: StoredTicket, phase = 'ready') {
    db.prepare('INSERT OR REPLACE INTO undo_tickets VALUES (?, ?, ?, ?, ?)').run(ticket.id, ticket.threadId, ticket.expiresAt, phase, JSON.stringify(ticket));
  }
  function all(): StoredTicket[] {
    const rows = db.prepare("SELECT payload FROM undo_tickets WHERE phase = 'ready' ORDER BY expires_at").all() as { payload: string }[];
    return rows.map(row => storedSchema.parse(JSON.parse(row.payload)));
  }
  const changed = () => bb.realtime.publish('undo-changed', null);
  async function restore(ticket: StoredTicket) {
    if (ticket.action === 'pin') {
      const current = await bb.sdk.threads.get({ threadId: ticket.threadId });
      // A newer pin change in another window takes precedence over old undo.
      if ((current.pinnedAt !== null) === !ticket.beforePinned) {
        if (ticket.beforePinned) await bb.sdk.threads.pin({ threadId: ticket.threadId });
        else await bb.sdk.threads.unpin({ threadId: ticket.threadId });
      }
    } else if (ticket.action.startsWith('snooze_')) {
      if (ticket.snoozedUntil === undefined) throw new Error('Snooze undo is unavailable.');
      const lifecycle = await bb.sdk.plugins.callRpc({ pluginId: 'bb-sidebar', method: 'listLifecycle', input: {}, outputSchema: z.object({ rows: z.array(z.object({ threadId: z.string(), snoozedUntil: z.number().nullable(), parkedAt: z.number().nullable().optional(), settledAt: z.number().nullable().optional() })) }) });
      const row = lifecycle.rows.find(row => row.threadId === ticket.threadId);
      if (!ticket.wokeForUndo) {
        if (row?.snoozedUntil !== ticket.snoozedUntil) throw new Error('Snooze has changed; the newer state was kept.');
        const result = await bb.sdk.plugins.callRpc({ pluginId: 'bb-sidebar', method: 'unsnooze', input: { threadId: ticket.threadId }, outputSchema: z.object({ ok: z.boolean() }) });
        if (!result.ok) throw new Error('Could not wake thread.');
        ticket.wokeForUndo = true; save(ticket);
      } else if (row && (row.snoozedUntil !== null || row.parkedAt != null || row.settledAt != null)) {
        throw new Error('Thread state has changed; the newer state was kept.');
      }
      if (ticket.beforePinned) {
        const current = await bb.sdk.threads.get({ threadId: ticket.threadId });
        if (current.pinnedAt === null) await bb.sdk.threads.pin({ threadId: ticket.threadId });
      }
    } else if (ticket.action === 'settle') {
      if (!ticket.settleToken) throw new Error('Settle undo token is unavailable');
      await bb.sdk.plugins.callRpc({ pluginId: 'bb-sidebar', method: 'unsettle', input: { threadId: ticket.threadId, undoToken: ticket.settleToken }, outputSchema: z.object({ ok: z.boolean() }) });
    } else {
      // archive returns descendants first; undo must restore owners first.
      for (const threadId of [...ticket.archivedIds].reverse()) await bb.sdk.threads.unarchive({ threadId });
    }
  }
  bb.rpc.register(rpcContract, {
    getConfig: async () => {
      const config = configSchema.safeParse(await bb.storage.kv.get('swipe-config'));
      let settleAvailable = false;
      let sidebarInstalled: boolean | null = null;
      try { const sidebar = (await bb.sdk.plugins.list()).plugins.find(p => p.id === 'bb-sidebar'); sidebarInstalled = !!sidebar; settleAvailable = !!sidebar && sidebar.enabled && sidebar.status === 'running'; } catch { /* unknown */ }
      let snoozePresets = DEFAULT_SNOOZE_PRESETS;
      if (settleAvailable) { try { const settings = await bb.sdk.plugins.callRpc({ pluginId: 'bb-sidebar', method: 'getSidebarSettings', input: {}, outputSchema: z.object({ snoozePresets: z.string() }) }); snoozePresets = settings.snoozePresets; } catch { /* use Sidebar defaults */ } }
      return { config: config.success ? config.data : DEFAULT_CONFIG, settleAvailable, sidebarInstalled, snoozePresets };
    },
    setConfig: async config => { await bb.storage.kv.set('swipe-config', config); bb.realtime.publish('swipe-config-changed', null); return config; },
    apply: ({ threadId, action, snoozedUntil }) => serial(async () => {
      if (all().length >= 50) throw new Error('Too many pending swipe actions. Try again in a moment.');
      if (all().some(t => t.action !== 'pin' && (t.threadId === threadId || t.archivedIds.includes(threadId)))) throw new Error('This thread already has a pending swipe action.');
      const thread = await bb.sdk.threads.get({ threadId });
      if (thread.archivedAt !== null || thread.visibility === 'hidden') throw new Error('This thread is no longer in Recent.');
      const ticket: StoredTicket = {
        id: randomUUID(), threadId, action, label: action === 'pin' ? thread.pinnedAt === null ? 'Pinned' : 'Unpinned' : action === 'archive' ? 'Archived' : action === 'settle' ? 'Settled' : action === 'park' ? 'Parked' : action.startsWith('snooze_') ? 'Snoozed' : 'Deleted',
        beforePinned: thread.pinnedAt !== null, expiresAt: Date.now() + UNDO_MS,
        archivedIds: [], archivedAt: null,
      };
      if (hasUndo(action)) save(ticket, 'preparing');
      try {
        if (action === 'pin') {
          if (ticket.beforePinned) await bb.sdk.threads.unpin({ threadId });
          else await bb.sdk.threads.pin({ threadId });
        } else if (action === 'settle') {
          const result = await bb.sdk.plugins.callRpc({ pluginId: 'bb-sidebar', method: 'settle', input: { threadId }, outputSchema: z.object({ ok: z.boolean(), undoToken: z.string().uuid() }) });
          if (!result.ok) throw new Error('Could not settle thread');
          ticket.settleToken = result.undoToken;
        } else if (action === 'park' || action.startsWith('snooze_')) {
          // Match BB Sidebar: never park a running, queued, or blocked thread.
          // threadIds is supported by current BB; fail closed if no row returns.
          const rows = await bb.sdk.threads.list({ threadIds: [threadId], archived: false, includeHidden: true, limit: 1 } as Parameters<typeof bb.sdk.threads.list>[0]);
          const row = rows.find(item => item.id === threadId);
          if (!row || ['active', 'pending', 'starting', 'stopping'].includes(row.status) || row.hasPendingInteraction || row.queuedWork !== 'none' || row.activity.activeWorkflowCount > 0 || row.activity.activeBackgroundAgentCount > 0 || row.activity.activeBackgroundCommandCount > 0 || row.activity.activePlanModeCount > 0) throw new Error('Cannot park or snooze a thread that is working, queued, or waiting for input.');
          if (action.startsWith('snooze_') && (!snoozedUntil || snoozedUntil <= Date.now() || snoozedUntil > Date.now() + 370 * 86400000)) throw new Error('Invalid snooze time.');
          if (action.startsWith('snooze_')) ticket.snoozedUntil = snoozedUntil;
          const result = await bb.sdk.plugins.callRpc({ pluginId: 'bb-sidebar', method: action === 'park' ? 'park' : 'snooze', input: action === 'park' ? { threadId } : { threadId, snoozedUntil: snoozedUntil! }, outputSchema: z.object({ ok: z.boolean() }) });
          if (!result.ok) throw new Error('Could not update thread in BB Sidebar.');
        } else {
          const result = await bb.sdk.threads.archive({ threadId });
          ticket.archivedIds = result.archivedThreadIds;
          ticket.archivedAt = (await bb.sdk.threads.get({ threadId })).archivedAt;
        }
        ticket.expiresAt = Date.now() + UNDO_MS;
        for (const older of all()) if (older.action === 'pin' && (older.threadId === threadId || ticket.archivedIds.includes(older.threadId))) remove(older.id);
        if (hasUndo(action)) { save(ticket); changed(); }
        return ticket;
      } catch (error) {
        // Never leave a scheduled delete after an incomplete mutation.
        if (ticket.archivedIds.length) await restore(ticket).catch(cause => bb.log.error(`Swipe rollback failed: ${String(cause)}`));
        remove(ticket.id); throw error;
      }
    }),
    undo: ({ id }) => serial(async () => {
      const ticket = all().find(t => t.id === id);
      if (!ticket || ticket.expiresAt <= Date.now()) throw new Error('Undo has expired.');
      if (!hasUndo(ticket.action)) throw new Error('Undo is not available for this action.');
      // Remove destructive intent before starting any restoration. If restore
      // fails, retain an archive-only undo ticket, never a delete retry.
      const safe = { ...ticket, action: ticket.action === 'delete' ? 'archive' as const : ticket.action };
      save(safe);
      await restore(safe);
      remove(id); changed(); return { ok: true as const };
    }),
    pending: () => serial(async () => all().filter(t => hasUndo(t.action) && t.expiresAt > Date.now())),
  });
  bb.background.service('finish-deletes', {
    async start(signal) {
      while (!signal.aborted) {
        await serial(async () => {
          for (const ticket of all()) {
            if (signal.aborted) return;
            if (ticket.expiresAt > Date.now()) continue;
            if (ticket.action !== 'delete') { remove(ticket.id); changed(); continue; }
            try {
              const current = await bb.sdk.threads.get({ threadId: ticket.threadId });
              // Unarchiving the thread elsewhere cancels the delayed deletion.
              if (current.archivedAt !== null && current.archivedAt === ticket.archivedAt) {
                await bb.sdk.threads.delete({ threadId: ticket.threadId, childThreadsConfirmed: true });
              }
              remove(ticket.id); changed();
            } catch (error) {
              bb.log.error(`Deferred swipe deletion failed for ${ticket.threadId}: ${String(error)}`);
              save({ ...ticket, action: 'archive', label: 'Delete failed — archived', expiresAt: Date.now() + 60_000 });
              changed();
            }
          }
        });
        await sleep(250, signal);
      }
    },
  });
  bb.onDispose(async () => { await queue; });
}
