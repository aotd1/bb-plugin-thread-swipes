import { z } from 'zod';
const baseActionSchema = z.enum(['pin', 'archive', 'delete', 'settle', 'park', 'snooze_1h', 'snooze_5h', 'snooze_evening', 'snooze_morning', 'snooze_week']);
export const actionSchema = z.union([baseActionSchema, z.string().regex(/^snooze_preset_(?:\d+(?:\.\d+)?[mhdw]|(?:evening|tomorrow|next-week)(?:@\d{1,2}:\d{2})?)$/).max(80)]);
export const configSchema = z.object({ right: z.array(actionSchema).max(3), left: z.array(actionSchema).max(3) }).strict();
export type SwipeAction = z.infer<typeof actionSchema>;
export type SwipeConfig = z.infer<typeof configSchema>;
export const DEFAULT_CONFIG: SwipeConfig = { right: ['pin'], left: ['archive', 'delete'] };
export const ACTIONS: SwipeAction[] = ['pin','archive','delete','settle','park','snooze_1h','snooze_5h','snooze_evening','snooze_morning','snooze_week'];
export const actionNames: Record<string, string> = { pin: 'Pin / unpin', archive: 'Archive', delete: 'Delete', settle: 'Settle', park: 'Park thread', snooze_1h: 'In 1 hour', snooze_5h: 'In 5 hours', snooze_evening: 'This evening', snooze_morning: 'Tomorrow morning', snooze_week: 'Next week' };
export const DEFAULT_SNOOZE_PRESETS = '1h, Wait refresh (5 hours)=5h, evening@18:00, tomorrow@09:00, next-week@09:00';
export function snoozePresets(source: string): { action: SwipeAction; label: string }[] {
  const parse = (text: string) => text.split(',').map(s => s.trim()).filter(Boolean).slice(0, 8).flatMap(entry => {
    const i = entry.indexOf('='); const custom = i < 0 ? '' : entry.slice(0, i).trim().slice(0, 40);
    const value = (i < 0 ? entry : entry.slice(i + 1)).trim().toLowerCase().replace(/\s+/g, '');
    const duration = /^(\d+(?:\.\d+)?)([mhdw])$/.exec(value);
    const calendar = /^(evening|tomorrow|next-week)(?:@(\d{1,2}):(\d{2}))?$/.exec(value);
    let label = '';
    if (duration) {
      const amount = Number(duration[1]); const unit = duration[2]!; const ms = amount * ({m:60000,h:3600000,d:86400000,w:604800000} as Record<string, number>)[unit]!;
      if (!Number.isFinite(ms) || ms < 60000 || ms > 365 * 86400000) return [];
      const n = Number.isInteger(amount) ? amount : Number(amount.toFixed(2)); const noun = ({m:'minute',h:'hour',d:'day',w:'week'} as Record<string,string>)[unit]; label = `${n} ${noun}${amount === 1 ? '' : 's'}`;
    } else if (calendar) {
      if (Number(calendar[2] ?? 0) > 23 || Number(calendar[3] ?? 0) > 59) return [];
      label = ({evening:'This evening', tomorrow:'Tomorrow morning', 'next-week':'Next week'} as Record<string,string>)[calendar[1]!]!;
    } else return [];
    return [{ action: `snooze_preset_${value}`, label: custom || label }];
  });
  const parsed = parse(source); return parsed.length ? parsed : parse(DEFAULT_SNOOZE_PRESETS);
}
export function actionName(action: SwipeAction, presets: string): string {
  return snoozePresets(presets).find(p => p.action === action)?.label ?? actionNames[action] ?? action.replace('snooze_preset_', '');
}
export const needsSidebar = (action: SwipeAction) => action === 'settle' || action === 'park' || action.startsWith('snooze_');
export function snoozeUntil(action: SwipeAction, presets: string, now = new Date()): number | undefined {
  if (action.startsWith('snooze_preset_')) {
    const value = action.slice('snooze_preset_'.length); const duration = /^(\d+(?:\.\d+)?)([mhdw])$/.exec(value);
    if (duration) { const ms = Number(duration[1]) * ({m:60000,h:3600000,d:86400000,w:604800000} as Record<string,number>)[duration[2]!]!; if (!Number.isFinite(ms) || ms < 60000 || ms > 365 * 86400000) throw new Error('Invalid snooze shortcut.'); return Math.round(now.getTime() + ms); }
    const calendar = /^(evening|tomorrow|next-week)(?:@(\d{1,2}):(\d{2}))?$/.exec(value);
    if (!calendar) throw new Error('Invalid snooze shortcut.');
    const hour = Number(calendar[2] ?? (calendar[1] === 'evening' ? 18 : 9)), minute = Number(calendar[3] ?? 0);
    if (hour > 23 || minute > 59) throw new Error('Invalid snooze shortcut.');
    const wake = new Date(now); wake.setDate(wake.getDate() + (calendar[1] === 'tomorrow' ? 1 : calendar[1] === 'next-week' ? ((1 - now.getDay() + 7) % 7 || 7) : 0)); wake.setHours(hour, minute, 0, 0);
    if (wake.getTime() <= now.getTime()) throw new Error('This evening is no longer available.');
    return wake.getTime();
  }
  if (action === 'snooze_1h' || action === 'snooze_5h') return now.getTime() + (action === 'snooze_1h' ? 1 : 5) * 3600000;
  const kind = action === 'snooze_evening' ? 'evening' : action === 'snooze_morning' ? 'tomorrow' : action === 'snooze_week' ? 'next-week' : null;
  if (!kind) return undefined;
  const spec = presets.split(',').map(part => part.trim().split('=').pop()!.trim()).find(part => part === kind || part.startsWith(kind + '@'));
  const match = spec?.match(/@(\d{1,2}):(\d{2})$/);
  const hour = match ? Number(match[1]) : kind === 'evening' ? 18 : 9, minute = match ? Number(match[2]) : 0;
  const wake = new Date(now); const days = kind === 'tomorrow' ? 1 : kind === 'next-week' ? ((1 - now.getDay() + 7) % 7 || 7) : 0;
  wake.setDate(wake.getDate() + days); wake.setHours(hour, minute, 0, 0);
  if (wake.getTime() <= now.getTime()) throw new Error('This evening is no longer available.');
  return wake.getTime();
}

export const hasUndo = (action: SwipeAction) => action !== 'park';

export function snoozeColors(action: SwipeAction | undefined, presets: string, now = new Date()): { background: string; foreground: string } | undefined {
  if (!action?.startsWith('snooze_')) return undefined;
  const wakeTimes = new Set<number>();
  let selected: number | undefined;
  for (const item of [...snoozePresets(presets).map(preset => preset.action), action]) {
    try {
      const wake = snoozeUntil(item, presets, now);
      if (wake !== undefined) { wakeTimes.add(wake); if (item === action) selected = wake; }
    } catch { /* A past evening shortcut is unavailable today. */ }
  }
  const ordered = [...wakeTimes].sort((a, b) => a - b);
  const amount = selected === undefined ? 0 : ordered.length < 2 ? 0.5 : ordered.indexOf(selected) / (ordered.length - 1);
  const start = [200, 183, 225], end = [70, 38, 108];
  const rgb = start.map((value, index) => Math.round(value + (end[index]! - value) * amount));
  const luminance = rgb.map(value => { const c = value / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index]!, 0);
  return { background: `rgb(${rgb.join(', ')})`, foreground: luminance > 0.179 ? '#21162c' : '#fff' };
}
