import { expect, it, vi } from 'vitest';
import { LatestUndo, type UndoNotice } from '../src/undo';
import type { UndoTicket } from '../server';
function deferred<T>() { let resolve!: (value: T) => void, reject!: (error: Error) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
function ticket(id: string, expiresAt = Date.now() + 10_000): UndoTicket { return { id, threadId: id, action: 'archive', label: id, expiresAt }; }
function fixture() {
  let visible: UndoNotice | undefined;
  const apply = vi.fn(async (id: string) => ticket(id)), undo = vi.fn(async (_id: string) => {});
  const show = vi.fn((notice: UndoNotice) => { visible = notice; }), dismiss = vi.fn(() => { visible = undefined; });
  const manager = new LatestUndo({ apply, undo, show, dismiss });
  return { manager, apply, undo, show, dismiss, visible: () => visible };
}
it('shows Undo at release and accepts a tap before animation and apply complete', async () => {
  const f = fixture(), animation = deferred<boolean>(), response = deferred<UndoTicket>();
  f.apply.mockImplementationOnce(() => response.promise);
  const run = f.manager.run('one', 'delete', 'Удалено', animation.promise);
  expect(f.visible()?.label).toBe('Удалено'); expect(f.apply).not.toHaveBeenCalled();
  const undo = f.visible()!.undo();
  animation.resolve(true); await Promise.resolve(); expect(f.apply).toHaveBeenCalledOnce();
  expect(f.undo).not.toHaveBeenCalled(); response.resolve(ticket('one'));
  await Promise.all([run, undo]);
  expect(f.undo).toHaveBeenCalledExactlyOnceWith('one'); expect(f.visible()).toBeUndefined();
});
it('keeps the latest swipe when previous apply responses arrive late', async () => {
  const f = fixture(), first = deferred<UndoTicket>(), second = deferred<UndoTicket>();
  f.apply.mockImplementationOnce(() => first.promise).mockImplementationOnce(() => second.promise);
  const a = f.manager.run('one', 'archive', 'First', Promise.resolve(true));
  const staleVersion = f.manager.version;
  const b = f.manager.run('two', 'pin', 'Latest', Promise.resolve(true));
  f.manager.refresh([ticket('old')], staleVersion);
  second.resolve(ticket('two')); await b;
  first.resolve(ticket('one')); await a;
  expect(f.visible()?.label).toBe('two');
  await f.visible()!.undo(); expect(f.undo).toHaveBeenCalledExactlyOnceWith('two');
  f.manager.refresh([ticket('one')], f.manager.version);
  expect(f.visible()).toBeUndefined();
});
it('restores only the newest pending toast and does not revive older actions after undo', async () => {
  const f = fixture(), old = ticket('old'), newest = ticket('new', old.expiresAt + 1);
  f.manager.refresh([old, newest], f.manager.version);
  expect(f.show).toHaveBeenCalledOnce(); expect(f.visible()?.label).toBe('new');
  await f.visible()!.undo();
  f.manager.refresh([old], f.manager.version); expect(f.visible()).toBeUndefined();
});
it('ignores old pending tickets even when their initial snapshot arrived during a swipe', async () => {
  const f = fixture(), old = ticket('old', Date.now() + 9000), animation = deferred<boolean>();
  const version = f.manager.version;
  const run = f.manager.run('one', 'pin', 'Закреплено', animation.promise);
  f.manager.refresh([old], version);
  animation.resolve(true); await run; await f.visible()!.undo();
  f.manager.refresh([old], f.manager.version); expect(f.visible()).toBeUndefined();
});
it('does not clear a newer notice when an older action fails', async () => {
  const f = fixture(), response = deferred<UndoTicket>();
  f.apply.mockImplementationOnce(() => response.promise);
  const first = f.manager.run('one', 'delete', 'First', Promise.resolve(true)).catch(error => error);
  await Promise.resolve();
  await f.manager.run('two', 'archive', 'Latest', Promise.resolve(true));
  response.reject(new Error('Offline')); expect(await first).toBeInstanceOf(Error);
  expect(f.visible()?.label).toBe('two'); expect(f.dismiss).not.toHaveBeenCalled();
});
it('dismisses a cancelled gesture without mutating and stops RPC work after disposal', async () => {
  const f = fixture(); await f.manager.run('one', 'archive', 'Archive', Promise.resolve(false));
  expect(f.apply).not.toHaveBeenCalled(); expect(f.visible()).toBeUndefined();
  const animation = deferred<boolean>(); const run = f.manager.run('two', 'delete', 'Delete', animation.promise);
  f.manager.dispose(); animation.resolve(true); await run;
  expect(f.apply).not.toHaveBeenCalled(); expect(f.visible()).toBeUndefined();
});
