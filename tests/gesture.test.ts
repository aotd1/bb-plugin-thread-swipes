import { describe, it, expect } from 'vitest';
import { gestureAxis, swipeState, threadIdFromHref } from '../src/gesture';
describe('swipe thresholds', () => {
  it('keeps short swipes gray in both directions', () => {
    expect(swipeState(99, 400)).toEqual({ action: 'pin', armed: false });
    expect(swipeState(-99, 400)).toEqual({ action: 'archive', armed: false });
    expect(swipeState(-100, 400)).toEqual({ action: 'archive', armed: true });
    expect(swipeState(100, 400)).toEqual({ action: 'pin', armed: true });
  });
  it('chooses delete at the deep threshold, and allows pulling back to archive and gray', () => {
    expect(swipeState(-221, 400)).toEqual({ action: 'delete', armed: true });
    expect(swipeState(-215, 400, 'delete').action).toBe('delete');
    expect(swipeState(-200, 400, 'delete')).toEqual({ action: 'archive', armed: true });
    expect(swipeState(-90, 400, 'delete')).toEqual({ action: 'archive', armed: false });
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
