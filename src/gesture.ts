export type SwipeAction = 'pin' | 'archive' | 'delete';
export type GestureAxis = 'pending' | 'horizontal' | 'vertical';
export function gestureAxis(dx: number, dy: number): GestureAxis {
  const x = Math.abs(dx), y = Math.abs(dy);
  if (Math.max(x, y) < 10) return 'pending';
  if (x > y * 1.3) return 'horizontal';
  if (y >= x || Math.max(x, y) > 24) return 'vertical';
  return 'pending';
}
export function swipeState(dx: number, width: number, previous?: SwipeAction | null) {
  const distance = Math.abs(dx), first = width * .25, deep = width * .55;
  const hysteresis = Math.min(14, width * .035);
  const action: SwipeAction = dx >= 0 ? 'pin' :
    distance >= deep || (previous === 'delete' && distance >= deep - hysteresis) ? 'delete' : 'archive';
  return { action, armed: width > 0 && distance >= first };
}
export function threadIdFromHref(href: string): string | null {
  try {
    const path = new URL(href, 'https://bb.invalid').pathname;
    const match = path.match(/^\/(?:projects\/[^/]+\/)?threads\/([^/]+)\/?$/);
    return match ? decodeURIComponent(match[1]!) : null;
  } catch { return null; }
}
