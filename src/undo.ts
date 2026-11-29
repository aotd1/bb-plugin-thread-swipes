import type { UndoTicket } from '../server';
import type { SwipeAction } from './gesture';
import { hasUndo } from './config';

export interface UndoNotice { key: number; label: string; expiresAt: number; undo(): Promise<void> }
interface Notice {
  key: number; label: string; expiresAt: number; ticket?: UndoTicket;
  result: Promise<UndoTicket | undefined>; undoing: boolean; settled: boolean;
}
interface UndoHost {
  apply(threadId: string, action: SwipeAction, snoozedUntil?: number): Promise<UndoTicket>;
  undo(id: string): Promise<unknown>;
  show(notice: UndoNotice): void;
  dismiss(): void;
  inform(label: string): void;
}
// One presentation slot, independently of the durable tickets on the server.
// Older responses and realtime snapshots must never replace a newer swipe.
export class LatestUndo {
  private current?: Notice;
  private seen = new Set<string>();
  private revision = 0;
  private cutoff = 0;
  private disposed = false;
  constructor(private host: UndoHost) {}
  get version() { return this.revision; }
  private publish(notice: Notice) {
    if (this.disposed || this.current !== notice) return;
    this.host.show({ key: notice.key, label: notice.label, expiresAt: notice.expiresAt, undo: () => this.undo(notice) });
  }
  private dismiss(notice: Notice) {
    if (this.current !== notice || this.disposed) return;
    this.current = undefined; this.revision++; this.host.dismiss();
  }
  async run(threadId: string, action: SwipeAction, label: string, animation: Promise<boolean>, snoozedUntil?: number) {
    if (!hasUndo(action)) {
      const version = ++this.revision;
      this.current = undefined; this.cutoff = Date.now() + 10_000;
      if (!this.disposed) this.host.dismiss();
      if (!await animation || this.disposed) return;
      const result = snoozedUntil === undefined ? await this.host.apply(threadId, action) : await this.host.apply(threadId, action, snoozedUntil);
      if (!this.disposed && this.revision === version) this.host.inform(result.label);
      return;
    }
    const notice: Notice = { key: ++this.revision, label, expiresAt: Date.now() + 10_000, result: Promise.resolve(undefined), undoing: false, settled: false };
    this.current = notice;
    this.cutoff = notice.expiresAt;
    // Publish synchronously at release, before waiting for motion or the RPC.
    this.publish(notice);
    notice.result = (async () => {
      if (!await animation || this.disposed) { this.dismiss(notice); return; }
      const ticket = snoozedUntil === undefined ? await this.host.apply(threadId, action) : await this.host.apply(threadId, action, snoozedUntil);
      this.seen.add(ticket.id); notice.ticket = ticket; notice.settled = true;
      notice.label = ticket.label; notice.expiresAt = ticket.expiresAt;
      if (this.current === notice) this.cutoff = ticket.expiresAt;
      if (!notice.undoing) this.publish(notice);
      return ticket;
    })();
    try { await notice.result; }
    catch (error) { this.dismiss(notice); throw error; }
  }
  private async undo(notice: Notice) {
    if (notice.undoing || this.disposed) return;
    notice.undoing = true;
    try {
      // A tap during the animation/network roundtrip waits for its own ticket.
      const ticket = await notice.result;
      if (ticket && !this.disposed) await this.host.undo(ticket.id);
      this.dismiss(notice);
    } catch (error) { notice.undoing = false; throw error; }
  }
  refresh(tickets: UndoTicket[], version: number) {
    if (this.disposed || version !== this.revision || this.current && !this.current.settled) return;
    const fresh = tickets.filter(t => hasUndo(t.action) && !this.seen.has(t.id) && t.expiresAt > Math.max(Date.now(), this.cutoff)).sort((a, b) => b.expiresAt - a.expiresAt)[0];
    tickets.forEach(t => this.seen.add(t.id));
    if (fresh && (!this.current?.ticket || fresh.expiresAt > this.current.ticket.expiresAt)) {
      const notice: Notice = { key: ++this.revision, label: fresh.label, expiresAt: fresh.expiresAt, ticket: fresh, result: Promise.resolve(fresh), undoing: false, settled: true };
      this.current = notice; this.cutoff = fresh.expiresAt; this.publish(notice);
    } else if (this.current?.ticket) {
      const updated = tickets.find(t => t.id === this.current!.ticket!.id);
      if (!updated) this.dismiss(this.current);
      else if (updated.label !== this.current.label || updated.expiresAt !== this.current.expiresAt) {
        this.current.ticket = updated; this.current.label = updated.label; this.current.expiresAt = updated.expiresAt;
        this.publish(this.current);
      }
    }
  }
  dispose() { this.disposed = true; this.current = undefined; this.seen.clear(); this.host.dismiss(); }
}
