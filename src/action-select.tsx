import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ActionIcon } from './action-icon';
import { actionName, type SwipeAction } from './config';
const selectName = (action: SwipeAction, presets: string) => action.startsWith('snooze_') ? `Snooze: ${actionName(action, presets)}` : actionName(action, presets);
type Props = { id: string; value: SwipeAction; options: SwipeAction[]; presets: string; disabled: boolean; onChange: (value: SwipeAction) => void };
export function ActionSelect({ id, value, options, presets, disabled, onChange }: Props) {
  const trigger = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{left:number;top:number;width:number;maxHeight:number} | null>(null);
  const open = !!position;
  function close(focus = false) { setPosition(null); if (focus) trigger.current?.focus(); }
  function show() {
    const r = trigger.current?.getBoundingClientRect(); if (!r) return;
    const width = Math.min(260, window.innerWidth - 24), maxHeight = Math.min(300, window.innerHeight - 24);
    const wanted = Math.min(options.length * 42 + 8, maxHeight);
    const top = r.bottom + 4 + wanted <= window.innerHeight - 12 ? r.bottom + 4 : Math.max(12, r.top - wanted - 4);
    setPosition({ left: Math.max(12, Math.min(r.left, window.innerWidth - width - 12)), top, width, maxHeight });
  }
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!trigger.current?.contains(event.target as Node) && !menu.current?.contains(event.target as Node)) close(); };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); close(true); return; }
      if (!['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return;
      event.preventDefault(); const items = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? []);
      const i = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : event.key === 'ArrowDown' ? (i + 1) % items.length : (i <= 0 ? items.length - 1 : i - 1);
      items[next]?.focus();
    };
    document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', key, true);
    const resize = () => close();
    const scroll = (event: Event) => { if (!menu.current?.contains(event.target as Node)) close(); };
    window.addEventListener('resize', resize); document.addEventListener('scroll', scroll, true); return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', key, true); window.removeEventListener('resize', resize); document.removeEventListener('scroll', scroll, true); };
  }, [open]);
  return <><button id={id} ref={trigger} type="button" className="rts-select-trigger" role="combobox" aria-expanded={open} aria-haspopup="listbox" aria-controls={open ? `${id}-list` : undefined} disabled={disabled} onClick={() => open ? close() : show()}>
    <ActionIcon action={value} unpin={false} visible={true} /><span>{selectName(value, presets)}</span><span className="rts-select-chevron" aria-hidden="true">⌄</span>
  </button>{position && createPortal(<div id={`${id}-list`} ref={menu} role="listbox" aria-label="Swipe action" className="rts-select-menu" style={position}>
    {options.map(action => <button key={action} type="button" role="option" aria-selected={action === value} onClick={() => { onChange(action); close(true); }}><ActionIcon action={action} unpin={false} visible={true} /><span>{selectName(action, presets)}</span>{action === value && <span className="rts-select-check" aria-hidden="true">✓</span>}</button>)}
  </div>, document.body)}</>;
}
