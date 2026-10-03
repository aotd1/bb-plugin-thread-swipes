import { randomUUID } from 'node:crypto';
import { defineRpcContract, type BbPluginApi } from '@get-bb/plugin-sdk';
import { z } from 'zod';

export const UNDO_MS = 10_000;
const actionSchema = z.enum(['pin', 'archive', 'delete']);
const ticketSchema = z.object({
  id: z.string(), threadId: z.string(), action: actionSchema,
  label: z.string(), expiresAt: z.number(),
});
export type UndoTicket = z.infer<typeof ticketSchema>;
export const rpcContract = defineRpcContract({
  apply: { input: z.object({ threadId: z.string().min(1).max(120), action: actionSchema }), output: ticketSchema },
  undo: { input: z.object({ id: z.string().uuid() }), output: z.object({ ok: z.literal(true) }) },
  pending: { input: z.null(), output: z.array(ticketSchema) },
});
const storedSchema = ticketSchema.extend({
  beforePinned: z.boolean(), archivedIds: z.array(z.string()), archivedAt: z.number().nullable(),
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
    } else {
      // archive returns descendants first; undo must restore owners first.
      for (const threadId of [...ticket.archivedIds].reverse()) await bb.sdk.threads.unarchive({ threadId });
    }
  }
  bb.rpc.register(rpcContract, {
    apply: ({ threadId, action }) => serial(async () => {
      if (all().length >= 50) throw new Error('Too many pending swipe actions. Try again in a moment.');
      if (all().some(t => t.action !== 'pin' && (t.threadId === threadId || t.archivedIds.includes(threadId)))) throw new Error('This thread already has a pending swipe action.');
      const thread = await bb.sdk.threads.get({ threadId });
      if (thread.archivedAt !== null || thread.visibility === 'hidden') throw new Error('This thread is no longer in Recent.');
      const ticket: StoredTicket = {
        id: randomUUID(), threadId, action, label: action === 'pin' ? thread.pinnedAt === null ? 'Закреплено' : 'Откреплено' : action === 'archive' ? 'Архивировано' : 'Удалено',
        beforePinned: thread.pinnedAt !== null, expiresAt: Date.now() + UNDO_MS,
        archivedIds: [], archivedAt: null,
      };
      save(ticket, 'preparing');
      try {
        if (action === 'pin') {
          if (ticket.beforePinned) await bb.sdk.threads.unpin({ threadId });
          else await bb.sdk.threads.pin({ threadId });
        } else {
          const result = await bb.sdk.threads.archive({ threadId });
          ticket.archivedIds = result.archivedThreadIds;
          ticket.archivedAt = (await bb.sdk.threads.get({ threadId })).archivedAt;
        }
        ticket.expiresAt = Date.now() + UNDO_MS;
        for (const older of all()) if (older.action === 'pin' && (older.threadId === threadId || ticket.archivedIds.includes(older.threadId))) remove(older.id);
        save(ticket); changed(); return ticket;
      } catch (error) {
        // Never leave a scheduled delete after an incomplete mutation.
        if (ticket.archivedIds.length) await restore(ticket).catch(cause => bb.log.error(`Swipe rollback failed: ${String(cause)}`));
        remove(ticket.id); throw error;
      }
    }),
    undo: ({ id }) => serial(async () => {
      const ticket = all().find(t => t.id === id);
      if (!ticket || ticket.expiresAt <= Date.now()) throw new Error('Время отмены истекло.');
      // Remove destructive intent before starting any restoration. If restore
      // fails, retain an archive-only undo ticket, never a delete retry.
      const safe = { ...ticket, action: ticket.action === 'delete' ? 'archive' as const : ticket.action };
      save(safe);
      await restore(safe);
      remove(id); changed(); return { ok: true as const };
    }),
    pending: () => serial(async () => all().filter(t => t.expiresAt > Date.now())),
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
              save({ ...ticket, action: 'archive', label: 'Не удалось удалить — в архиве', expiresAt: Date.now() + 60_000 });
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
