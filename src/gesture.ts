import { DEFAULT_CONFIG, needsSidebar, snoozeUntil, type SwipeAction, type SwipeConfig } from './config';
export type { SwipeAction } from './config';
export type GestureAxis = 'pending' | 'horizontal' | 'vertical';
export const activeActions = (actions: SwipeAction[], sidebarAvailable: boolean, presets = '', now = new Date()) => actions.filter(action => {
  if (needsSidebar(action) && !sidebarAvailable) return false;
  if (action === 'snooze_evening' || action.startsWith('snooze_preset_evening')) {
    try { return snoozeUntil(action, presets, now) !== undefined; } catch { return false; }
  }
  return true;
});
export function gestureAxis(dx: number, dy: number): GestureAxis {
  const x = Math.abs(dx), y = Math.abs(dy);
  if (Math.max(x, y) < 10) return 'pending';
  if (x > y * 1.3) return 'horizontal';
  if (y >= x || Math.max(x, y) > 24) return 'vertical';
  return 'pending';
}
export function swipeState(dx: number, width: number, previous?: SwipeAction | null, config: SwipeConfig = DEFAULT_CONFIG, settleAvailable = true, presets = '') {
  const actions = activeActions(dx >= 0 ? config.right : config.left, settleAvailable, presets);
  const distance = Math.abs(dx), hysteresis = Math.min(14, width * .035);
  const thresholds = [.22, .50, .70];
  let stage = distance >= width * thresholds[2]! ? 2 : distance >= width * thresholds[1]! ? 1 : 0;
  if (previous && stage + 1 < actions.length && actions[stage + 1] === previous && distance >= width * thresholds[stage + 1]! - hysteresis) stage++;
  stage = Math.min(stage, Math.max(0, actions.length - 1));
  const action = actions[stage] ?? 'pin';
  return { action, armed: width > 0 && distance >= width * thresholds[0]! && actions.length > 0 };
}
export function threadIdFromHref(href: string): string | null {
  try {
    const path = new URL(href, 'https://bb.invalid').pathname;
    const match = path.match(/^\/(?:projects\/[^/]+\/)?threads\/([^/]+)\/?$/);
    return match ? decodeURIComponent(match[1]!) : null;
  } catch { return null; }
}
