import { expect, it } from 'vitest';
import { snoozeColors } from '../src/config';

it('uses deeper shades for longer actual snoozes, including calendar presets', () => {
  const now = new Date(2026, 10, 23, 12, 0);
  const colors = (['snooze_1h', 'snooze_5h', 'snooze_morning', 'snooze_week'] as const).map(action => snoozeColors(action, '', now)!);
  const brightness = (color: string) => color.match(/\d+/g)!.map(Number).reduce((a, b) => a + b, 0);
  expect(colors.map(color => brightness(color.background))).toEqual([...colors.map(color => brightness(color.background))].sort((a, b) => b - a));
  expect(colors[0]!.foreground).toBe('#21162c');
  expect(colors[3]!.foreground).toBe('#fff');
  expect(snoozeColors('park', '', now)).toBeUndefined();
});

it('spreads unsorted shortcuts across fixed endpoints and groups equal wake times', () => {
  const now = new Date(2026, 10, 23, 12);
  const presets = '3h, 15m, 1h, 60m, 45m';
  const color = (spec: string) => snoozeColors(`snooze_preset_${spec}`, presets, now)!.background;
  const brightness = (value: string) => value.match(/\d+/g)!.map(Number).reduce((a, b) => a + b, 0);
  expect(color('15m')).toBe('rgb(200, 183, 225)');
  expect(color('3h')).toBe('rgb(70, 38, 108)');
  expect(color('1h')).toBe(color('60m'));
  expect(brightness(color('45m'))).toBeGreaterThan(brightness(color('1h')));
  expect(brightness(color('1h'))).toBeGreaterThan(brightness(color('3h')));
});

it('places a single distinct shortcut at the midpoint', () => {
  expect(snoozeColors('snooze_preset_15m', '15m', new Date(2026, 10, 23, 12))!.background).toBe('rgb(135, 111, 167)');
});
