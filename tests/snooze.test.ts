import { describe, expect, it } from 'vitest';
import { actionName, actionSchema, snoozePresets, snoozeUntil } from '../src/config';
describe('Sidebar snooze times', () => {
  it('uses the device local calendar and Sidebar configured times', () => {
    const now = new Date(2026, 10, 10, 15, 0);
    const presets = 'evening@20:30, tomorrow@08:15, next-week@10:45';
    expect(snoozeUntil('snooze_1h', presets, now)).toBe(now.getTime() + 3600000);
    expect(snoozeUntil('snooze_5h', presets, now)).toBe(now.getTime() + 18000000);
    expect(snoozeUntil('snooze_evening', presets, now)).toBe(new Date(2026, 10, 10, 20, 30).getTime());
    expect(snoozeUntil('snooze_morning', presets, now)).toBe(new Date(2026, 10, 11, 8, 15).getTime());
    expect(snoozeUntil('snooze_week', presets, now)).toBe(new Date(2026, 10, 16, 10, 45).getTime());
  });
  it('rejects past evening and makes next week strictly next Monday', () => {
    expect(() => snoozeUntil('snooze_evening', '', new Date(2026, 10, 9, 19))).toThrow('no longer available');
    expect(snoozeUntil('snooze_week', '', new Date(2026, 10, 9, 8))).toBe(new Date(2026, 10, 16, 9).getTime());
  });
});
it('uses configured shortcut labels and times including custom durations and calendar shortcuts', () => {
  const settings = 'Focus block=2.5h, 15m, Tonight=evening@20:45';
  const choices = snoozePresets(settings);
  expect(choices.map(choice => choice.label)).toEqual(['Focus block', '15 minutes', 'Tonight']);
  const now = new Date(2026, 10, 10, 15);
  expect(snoozeUntil(choices[0]!.action, settings, now)).toBe(now.getTime() + 2.5 * 3600000);
  expect(snoozeUntil(choices[2]!.action, settings, now)).toBe(new Date(2026, 10, 10, 20, 45).getTime());
  expect(actionName(choices[0]!.action, settings)).toBe('Focus block');
  expect(actionSchema.safeParse(choices[0]!.action).success).toBe(true);
});
it('skips unavailable Sidebar actions without changing saved assignments', async () => {
  const { swipeState } = await import('../src/gesture');
  const config = { right: ['park', 'snooze_1h', 'delete'] as const, left: [] as const };
  const mutable = { right: [...config.right], left: [...config.left] };
  expect(swipeState(120, 400, null, mutable, false)).toEqual({ action: 'delete', armed: true });
  expect(swipeState(230, 400, null, mutable, false)).toEqual({ action: 'delete', armed: true });
  expect(swipeState(330, 400, null, mutable, false)).toEqual({ action: 'delete', armed: true });
  expect(mutable.right).toEqual(['park', 'snooze_1h', 'delete']);
});
