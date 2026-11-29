// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { loadPluginApp, renderSlot } from '@get-bb/plugin-sdk/testing/app';
import type { SwipeConfig } from '../src/config';
let dispose: (() => void) | undefined;
afterEach(() => { dispose?.(); dispose = undefined; vi.useRealTimers(); });
it('hides an expired evening shortcut, preserves the selection, and restores it next day', async () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 10, 10, 20, 29, 58));
  const app = await loadPluginApp(() => import('../app'));
  let slot: ReturnType<typeof renderSlot>;
  await act(async () => { slot = renderSlot(app.settingsSections[0]!, {}, { rpc: { getConfig: () => ({ config: { right: ['snooze_preset_evening@20:30', 'pin'], left: [] }, settleAvailable: true, sidebarInstalled: true, snoozePresets: 'evening@20:30, 1h' }) } }); });
  dispose = () => slot.lifecycle.unmount();
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(screen.getByText('Unavailable until tomorrow')).toBeTruthy();
  fireEvent.click(screen.getByRole('combobox', {name:'Short'}));
  expect(screen.queryByRole('option', {name:'Snooze: This evening'})).toBeNull();
  vi.setSystemTime(new Date(2026, 10, 11, 0, 0));
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(screen.queryByText('Unavailable until tomorrow')).toBeNull();
  expect(screen.getByRole('option', {name:'Snooze: This evening'})).toBeTruthy();
});
it('clears a load error when the next refresh succeeds', async () => {
  vi.useFakeTimers();
  const app = await loadPluginApp(() => import('../app'));
  const getConfig = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ config: { right: ['pin'], left: ['archive'] }, settleAvailable: false, snoozePresets: '' });
  let slot: ReturnType<typeof renderSlot>;
  await act(async () => { slot = renderSlot(app.settingsSections[0]!, {}, { rpc: { getConfig } }); });
  dispose = () => slot.lifecycle.unmount();
  expect(screen.getByText('Could not load settings.')).toBeTruthy();
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(screen.queryByText('Could not load settings.')).toBeNull();
  expect(screen.getAllByRole('combobox', { name: 'Short' })).toHaveLength(2);
});
it('adds and removes contiguous stages, keeps unavailable Settle, and saves all-empty configuration', async () => {
  const app = await loadPluginApp(() => import('../app'));
  let stored: SwipeConfig = { right: ['settle', 'delete'], left: ['archive'] };
  const save = vi.fn((input: unknown) => { stored = input as SwipeConfig; return stored; });
  let slot: ReturnType<typeof renderSlot>;
  await act(async () => { slot = renderSlot(app.settingsSections[0]!, {}, { rpc: { getConfig: () => ({config: stored, settleAvailable: false, sidebarInstalled: false}), setConfig: save } }); });
  dispose = () => slot.lifecycle.unmount();
  expect(screen.getByText('Unavailable: BB Sidebar is off')).toBeTruthy();
  expect(screen.getByText('More actions with BB Sidebar')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Explore BB Sidebar →' }).getAttribute('href')).toBe('/plugins/bb-sidebar');
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Remove Short swipe right' })); });
  await waitFor(() => expect(stored.right).toEqual(['delete']));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Remove Short swipe right' })); });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Remove Short swipe left' })); });
  expect(stored).toEqual({ right: [], left: [] });
});

it('links to settings when BB Sidebar is installed but disabled', async () => {
  const app = await loadPluginApp(() => import('../app'));
  let slot: ReturnType<typeof renderSlot>;
  await act(async () => { slot = renderSlot(app.settingsSections[0]!, {}, { rpc: { getConfig: () => ({ config: { right: ['pin'], left: [] }, settleAvailable: false, sidebarInstalled: true }) } }); });
  dispose = () => slot.lifecycle.unmount();
  expect(screen.getByRole('link', { name: 'Open BB Sidebar settings →' }).getAttribute('href')).toBe('/settings/plugins/bb-sidebar');
  expect(screen.getByText(/Enable BB Sidebar/)).toBeTruthy();
});
it('shows the actual Sidebar shortcuts and preserves their custom labels', async () => {
  const app = await loadPluginApp(() => import('../app'));
  let slot: ReturnType<typeof renderSlot>;
  await act(async () => { slot = renderSlot(app.settingsSections[0]!, {}, { rpc: { getConfig: () => ({ config: { right: ['pin'], left: [] }, settleAvailable: true, sidebarInstalled: true, snoozePresets: 'Focus=2.5h, 15m' }), setConfig: (input: unknown) => input } }); });
  dispose = () => slot.lifecycle.unmount();
  fireEvent.click(screen.getByRole('combobox', {name:'Short'}));
  expect(screen.getByRole('option', {name:'Snooze: Focus'})).toBeTruthy();
  expect(screen.getByRole('option', {name:'Snooze: 15 minutes'})).toBeTruthy();
  expect(screen.queryByRole('option', {name:'Snooze: 1 hour'})).toBeNull();
});

it('shows an icon before each action in the selector and saves a choice', async () => {
  const app = await loadPluginApp(() => import('../app'));
  const save = vi.fn((input: unknown) => input);
  let slot: ReturnType<typeof renderSlot>;
  await act(async () => { slot = renderSlot(app.settingsSections[0]!, {}, { rpc: { getConfig: () => ({config: {right:['pin'],left:[]}, settleAvailable:true}), setConfig: save } }); });
  dispose = () => slot.lifecycle.unmount();
  expect(screen.queryByText('More actions with BB Sidebar')).toBeNull();
  const trigger = screen.getByRole('combobox', {name:'Short'});
  expect(trigger.firstElementChild?.tagName.toLowerCase()).toBe('svg');
  fireEvent.click(trigger);
  const option = screen.getByRole('option', {name:'Snooze: 1 hour'});
  expect(option.firstElementChild?.tagName.toLowerCase()).toBe('svg');
  await act(async () => { fireEvent.click(option); });
  expect(save).toHaveBeenCalledWith({right:['snooze_preset_1h'],left:[]});
  expect(screen.getByRole('combobox', {name:'Short'}).textContent).toContain('Snooze: 1 hour');
  expect(screen.queryByRole('listbox')).toBeNull();
});

it('continues the preview through polling to the second left action', async () => {
  vi.useFakeTimers();
  const app = await loadPluginApp(() => import('../app'));
  const config: SwipeConfig = { right: ['pin', 'snooze_week', 'snooze_5h'], left: ['archive', 'delete'] };
  const getConfig = vi.fn(() => ({ config: structuredClone(config), settleAvailable: true }));
  let slot: ReturnType<typeof renderSlot>;
  await act(async () => { slot = renderSlot(app.settingsSections[0]!, {}, { rpc: { getConfig } }); });
  dispose = () => slot.lifecycle.unmount();
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(getConfig).toHaveBeenCalledTimes(2);
  await act(async () => { await vi.advanceTimersByTimeAsync(750); });
  expect(screen.getByText('Long swipe left')).toBeTruthy();
  expect(document.querySelector('.rts-preview-back')?.getAttribute('data-action')).toBe('delete');
});

it('reorders only the selected direction and saves the new stages', async () => {
  const app = await loadPluginApp(() => import('../app'));
  let stored: SwipeConfig = { right: ['pin', 'snooze_5h', 'settle'], left: ['archive', 'delete'] };
  const save = vi.fn((input: unknown) => { stored = input as SwipeConfig; return stored; });
  let slot: ReturnType<typeof renderSlot>;
  await act(async () => { slot = renderSlot(app.settingsSections[0]!, {}, { rpc: { getConfig: () => ({ config: stored, settleAvailable: true }), setConfig: save } }); });
  dispose = () => slot.lifecycle.unmount();
  await act(async () => { fireEvent.keyDown(screen.getByRole('button', { name: 'Move Short swipe right' }), { key: 'ArrowDown' }); });
  expect(stored).toEqual({ right: ['snooze_5h', 'pin', 'settle'], left: ['archive', 'delete'] });
  await act(async () => { fireEvent.keyDown(screen.getByRole('button', { name: 'Move Very long swipe right' }), { key: 'ArrowUp' }); });
  expect(stored.right).toEqual(['snooze_5h', 'settle', 'pin']);
});

it('moves a stage by dragging its handle', async () => {
  const app = await loadPluginApp(() => import('../app'));
  let stored: SwipeConfig = { right: ['pin', 'settle'], left: ['archive'] };
  let slot: ReturnType<typeof renderSlot>;
  await act(async () => { slot = renderSlot(app.settingsSections[0]!, {}, { rpc: { getConfig: () => ({ config: stored, settleAvailable: true }), setConfig: (input: unknown) => { stored = input as SwipeConfig; return stored; } } }); });
  dispose = () => slot.lifecycle.unmount();
  const handle = screen.getByRole('button', { name: 'Move Short swipe right' });
  handle.setPointerCapture = vi.fn();
  const fields = handle.closest('.rts-settings-column')!.querySelectorAll<HTMLElement>('.rts-settings-field');
  fields.forEach((field, index) => { field.getBoundingClientRect = () => ({ top: index * 100, height: 80 } as DOMRect); });
  const pointer = (type: string, y: number) => { const event = new MouseEvent(type, { bubbles: true, button: 0, clientY: y }); Object.defineProperty(event, 'pointerId', { value: 1 }); return event; };
  await act(async () => { handle.dispatchEvent(pointer('pointerdown', 40)); });
  await act(async () => { handle.dispatchEvent(pointer('pointermove', 150)); });
  await act(async () => { handle.dispatchEvent(pointer('pointerup', 150)); });
  expect(stored).toEqual({ right: ['settle', 'pin'], left: ['archive'] });
});
