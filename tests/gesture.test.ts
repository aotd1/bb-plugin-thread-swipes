import { describe, it, expect } from 'vitest';
import { activeActions, gestureAxis, swipeState, threadIdFromHref } from '../src/gesture';
describe('swipe thresholds', () => {
  it('keeps short swipes gray in both directions', () => {
    expect(swipeState(87, 400)).toEqual({ action: 'pin', armed: false });
    expect(swipeState(-87, 400)).toEqual({ action: 'archive', armed: false });
    expect(swipeState(-88, 400)).toEqual({ action: 'archive', armed: true });
    expect(swipeState(88, 400)).toEqual({ action: 'pin', armed: true });
  });
  it('chooses delete at the deep threshold, and allows pulling back to archive and gray', () => {
    expect(swipeState(-221, 400)).toEqual({ action: 'delete', armed: true });
    expect(swipeState(-190, 400, 'delete').action).toBe('delete');
    expect(swipeState(-185, 400, 'delete')).toEqual({ action: 'archive', armed: true });
    expect(swipeState(-80, 400, 'delete')).toEqual({ action: 'archive', armed: false });
    expect(swipeState(230, 400, 'delete').action).toBe('pin');
  });
  it('leaves vertical scrolling and taps alone', () => {
    expect(gestureAxis(5, 4)).toBe('pending');
    expect(gestureAxis(2, 20)).toBe('vertical');
    expect(gestureAxis(20, 2)).toBe('horizontal');
    expect(gestureAxis(30, 28)).toBe('vertical');
  });
  it('resolves personal and project thread links without guessing titles', () => {
    expect(threadIdFromHref('/threads/thr_one')).toBe('thr_one');
    expect(threadIdFromHref('/projects/proj_one/threads/thr_two')).toBe('thr_two');
    expect(threadIdFromHref('/threads/thr_one/files')).toBeNull();
    expect(threadIdFromHref('/plugins/threads')).toBeNull();
  });
});

it('temporarily skips both configured and legacy evening after their local cutoff', () => {
  const actions = ['snooze_preset_evening@20:30', 'snooze_evening', 'snooze_preset_tomorrow@09:00'];
  const presets = 'evening@20:30, tomorrow@09:00';
  expect(activeActions(actions, true, presets, new Date(2026, 10, 10, 20, 29))).toEqual(actions);
  expect(activeActions(actions, true, presets, new Date(2026, 10, 10, 20, 30))).toEqual(['snooze_preset_tomorrow@09:00']);
  expect(activeActions(actions, true, presets, new Date(2026, 10, 11, 0, 0))).toEqual(actions);
});


describe('configurable swipe steps', () => {
  it('supports three thresholds in either direction without changing defaults', () => {
    const config = { right: ['archive', 'delete', 'pin'], left: ['pin', 'settle', 'delete'] } as const;
    const mutable = { right: [...config.right], left: [...config.left] };
    expect(swipeState(110, 400, null, mutable).action).toBe('archive');
    expect(swipeState(230, 400, null, mutable).action).toBe('delete');
    expect(swipeState(279, 400, null, mutable).action).toBe('delete');
    expect(swipeState(280, 400, null, mutable).action).toBe('pin');
    expect(swipeState(-230, 400, null, mutable, false)).toEqual({ action: 'delete', armed: true });
    expect(swipeState(-320, 400, null, mutable, false)).toEqual({ action: 'delete', armed: true });
    expect(swipeState(-230, 400, null, mutable, true)).toEqual({ action: 'settle', armed: true });
  });
  it('does not arm an empty direction', () => {
    expect(swipeState(300, 400, null, { right: [], left: ['delete'] }).armed).toBe(false);
  });
  it('compacts unavailable sidebar actions without changing the saved configuration', () => {
    const config = { right: ['settle', 'park', 'archive'], left: ['snooze_1h', 'pin', 'delete'] } as import('../src/config').SwipeConfig;
    expect(swipeState(88, 400, null, config, false)).toEqual({ action: 'archive', armed: true });
    expect(swipeState(-88, 400, null, config, false)).toEqual({ action: 'pin', armed: true });
    expect(swipeState(-200, 400, null, config, false)).toEqual({ action: 'delete', armed: true });
    expect(swipeState(88, 400, null, config, true)).toEqual({ action: 'settle', armed: true });
    expect(config.right).toEqual(['settle', 'park', 'archive']);
  });
});
