import type { SwipeAction } from './config';

export function applyInput(threadId: string, action: SwipeAction, snoozedUntil?: number) {
  return snoozedUntil === undefined
    ? { threadId, action }
    : { threadId, action, snoozedUntil };
}
