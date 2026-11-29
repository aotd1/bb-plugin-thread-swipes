import { useEffect, useRef, useState } from 'react';
import { useRealtime, useRpc } from '@get-bb/plugin-sdk/app';
import type { rpcContract } from '../server';
import { ActionIcon } from './action-icon';
import { ActionSelect } from './action-select';
import { activeActions } from './gesture';
import { ACTIONS, actionName, DEFAULT_CONFIG, needsSidebar, snoozeColors, snoozePresets, type SwipeAction, type SwipeConfig } from './config';
const stageNames = ['Short', 'Long', 'Very long'];
type Direction = 'right' | 'left';
export function SwipeSettings() {
  const rpc = useRpc<typeof rpcContract>();
  const [config, setConfig] = useState<SwipeConfig | null>(null);
  const [available, setAvailable] = useState(false);
  const [sidebarInstalled, setSidebarInstalled] = useState<boolean | null>(null);
  const [presets, setPresets] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState(false);
  const [preview, setPreview] = useState<{side: Direction; stage: number} | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [drag, setDrag] = useState<{side: Direction; index: number; startY: number; y: number} | null>(null);
  const configRef = useRef(config); configRef.current = config;
  const busyRef = useRef(false);
  const refreshSequence = useRef(0);
  const refresh = () => { const sequence = ++refreshSequence.current; void rpc.call('getConfig', null).then(value => { if (sequence !== refreshSequence.current) return; setLoadError(false); if (!busyRef.current) setConfig(current => current && (['right', 'left'] as const).every(side => current[side].length === value.config[side].length && current[side].every((action, i) => action === value.config[side][i])) ? current : value.config); setAvailable(value.settleAvailable); setSidebarInstalled(value.sidebarInstalled ?? null); setPresets(value.snoozePresets ?? ''); }).catch(() => { if (sequence === refreshSequence.current) setLoadError(true); }); };
  useRealtime('swipe-config-changed', refresh);
  useEffect(() => { refresh(); const id = setInterval(() => { setNow(Date.now()); refresh(); }, 5000); return () => clearInterval(id); }, []);
  const availableKey = JSON.stringify(config && { right: activeActions(config.right, available, presets, new Date(now)), left: activeActions(config.left, available, presets, new Date(now)) });
  useEffect(() => {
    if (!config) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setPreview(null); return; }
    const phases: ({ side: Direction; stage: number } | null)[] = [];
    for (const side of ['right', 'left'] as const) {
      const actions = activeActions(config[side], available, presets, new Date(now));
      for (let stage = 0; stage < actions.length; stage++) phases.push({ side, stage });
      if (actions.length) phases.push(null);
    }
    if (!phases.length) { setPreview(null); return; }
    let index = 0; setPreview(phases[0]!);
    const id = setInterval(() => { index = (index + 1) % phases.length; setPreview(phases[index]!); }, 1150);
    return () => clearInterval(id);
  }, [config, available, presets, availableKey]);
  async function update(next: SwipeConfig) {
    if (busyRef.current) return;
    const previous = configRef.current; busyRef.current = true; setBusy(true); setError(''); setConfig(next);
    try { setConfig(await rpc.call('setConfig', next)); }
    catch { setConfig(previous); setError('Could not save settings. Try again.'); }
    finally { busyRef.current = false; setBusy(false); }
  }
  function move(side: Direction, from: number, to: number) {
    if (from === to || to < 0 || to >= value[side].length) return;
    const list = [...value[side]];
    list.splice(to, 0, list.splice(from, 1)[0]!);
    void update({ ...value, [side]: list });
  }
  const value = config ?? DEFAULT_CONFIG;
  const action = preview ? activeActions(value[preview.side], available, presets, new Date(now))[preview.stage] : undefined;
  const colors = snoozeColors(action, presets);
  return <div className="rts-settings">
    <div className="rts-preview" aria-label="Swipe preview">
      <div className="rts-preview-stage">
        <div className={'rts-preview-back ' + (preview?.side ?? 'right')} data-action={action} style={{ '--rts-snooze-bg': colors?.background, '--rts-snooze-fg': colors?.foreground } as React.CSSProperties}><span>{action ? actionName(action, presets) : ''}</span>{action && <ActionIcon action={action} unpin={false} visible={true} />}</div>
        <div className="rts-preview-tile" style={{ transform: `translateX(${preview ? [40, 60, 82][preview.stage]! * (preview.side === 'right' ? 1 : -1) : 0}%)` }}><span className="rts-preview-icon">✦</span><span><b>Thread title</b><small>Project · recently</small></span></div>
      </div>
      <div className="rts-preview-caption">{preview ? `${stageNames[preview.stage]} swipe ${preview.side === 'right' ? 'right' : 'left'}` : activeActions(value.left, available, presets, new Date(now)).length || activeActions(value.right, available, presets, new Date(now)).length ? 'Preview' : 'Swipes disabled'}</div>
    </div>
    {config && !available && sidebarInstalled !== null && <div className="rts-sidebar-promo"><strong>More actions with BB Sidebar</strong><p>{sidebarInstalled ? 'Enable BB Sidebar to snooze, park and settle threads with a swipe.' : 'Install BB Sidebar to snooze, park and settle threads with a swipe.'}</p><a href={sidebarInstalled ? '/settings/plugins/bb-sidebar' : '/plugins/bb-sidebar'}>{sidebarInstalled ? 'Open BB Sidebar settings →' : 'Explore BB Sidebar →'}</a></div>}
    <h3>Actions</h3>
    <div className="rts-settings-grid">{(['right', 'left'] as const).map(side => <div key={side} className="rts-settings-column">
      <h4>{side === 'right' ? 'Right →' : '← Left'}</h4>
      {value[side].map((item, index) => <div className="rts-settings-field" key={index} style={drag?.side === side && drag.index === index ? { transform: `translateY(${drag.y - drag.startY}px)`, position: 'relative', zIndex: 1 } : undefined}>
        <div className="rts-settings-field-heading"><label htmlFor={`rts-${side}-${index}`}>{stageNames[index]}</label>{value[side].length > 1 && <button className="rts-reorder" type="button" disabled={!config || busy} aria-label={`Move ${stageNames[index]} swipe ${side}`} title="Drag to reorder; use arrow keys on keyboard" onKeyDown={event => { if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); move(side, index, index + (event.key === 'ArrowUp' ? -1 : 1)); } }} onPointerDown={event => { if (event.button !== 0) return; event.currentTarget.setPointerCapture(event.pointerId); setDrag({side, index, startY: event.clientY, y: event.clientY}); }} onPointerMove={event => { if (drag?.side === side && drag.index === index) setDrag({ ...drag, y: event.clientY }); }} onPointerCancel={() => setDrag(null)} onPointerUp={event => { if (!drag || drag.side !== side || drag.index !== index) return; const fields = Array.from(event.currentTarget.closest('.rts-settings-column')!.querySelectorAll<HTMLElement>('.rts-settings-field')); let target = 0; for (let i = 0; i < fields.length; i++) { const rect = fields[i]!.getBoundingClientRect(); if (event.clientY > rect.top + rect.height / 2) target = i; } setDrag(null); if (Math.abs(event.clientY - drag.startY) > 5) move(side, index, target); }}>⠿</button>}</div>
        <div className="rts-settings-control"><ActionSelect id={`rts-${side}-${index}`} value={item} presets={presets} disabled={!config || busy} options={Array.from(new Set([...ACTIONS.filter(a => !a.startsWith('snooze_') && (!needsSidebar(a) || available)), ...activeActions(snoozePresets(presets).map(p => p.action), available, presets, new Date(now)), ...(!available || activeActions([item], available, presets, new Date(now)).length ? [item] : [])]))} onChange={action => { const list = [...value[side]]; list[index] = action; void update({ ...value, [side]: list }); }} /><button type="button" disabled={!config || busy} aria-label={`Remove ${stageNames[index]} swipe ${side === 'right' ? 'right' : 'left'}`} onClick={() => void update({ ...value, [side]: value[side].filter((_, i) => i !== index) })}>×</button></div>
        {needsSidebar(item) && !available && <small>Unavailable: BB Sidebar is off</small>}
        {available && !activeActions([item], available, presets, new Date(now)).length && <small>Unavailable until tomorrow</small>}
      </div>)}
      {value[side].length < 3 && <button className="rts-settings-add" type="button" disabled={!config || busy} onClick={() => void update({ ...value, [side]: [...value[side], 'pin'] })}>+ Add action</button>}
    </div>)}</div>
    {error && <p role="alert" className="rts-settings-error">{error}</p>}
    {loadError && <p role="alert" className="rts-settings-error">Could not load settings.</p>}
  </div>;
}
