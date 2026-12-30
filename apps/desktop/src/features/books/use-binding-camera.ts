import { useLayoutEffect, useRef, type RefObject } from 'react';

export type BookBindingView = '3d' | 'front' | 'back' | 'open';
export interface BindingPose { x: number; y: number; z: number; zoom: number; open: number; }
const poseFor = (view: BookBindingView): BindingPose => view === 'front' ? { x: 0, y: 0, z: 0, zoom: 1, open: 0 }
  : view === 'back' ? { x: 0, y: 180, z: 0, zoom: 1, open: 0 }
  : view === 'open' ? { x: 10, y: 0, z: 0, zoom: 1, open: 1 }
  : { x: 36, y: 14, z: -16, zoom: 1, open: 0 };
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export function useBindingCamera(host: RefObject<HTMLDivElement | null>, view: BookBindingView,
  paint: (pose: BindingPose, width: number, height: number) => void, onView?: (view: BookBindingView) => void, viewRevision = 0) {
  const current = useRef(poseFor(view));
  const target = useRef(poseFor(view));
  const latest = useRef({ paint, onView }); latest.current = { paint, onView };
  const api = useRef<{ setView: (view: BookBindingView, emit: boolean) => void; render: () => void } | null>(null);
  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0, last = 0, width = element.clientWidth, height = element.clientHeight;
    let selected = view;
    let drag: { id: number; px: number; py: number; at: number } | null = null;
    let velocityX = 0, velocityY = 0;
    const render = () => { if (width > 0 && height > 0) latest.current.paint(current.current, width, height); };
    const stop = () => { cancelAnimationFrame(frame); frame = 0; last = 0; };
    const tick = (now: number) => {
      frame = 0;
      const elapsed = last ? Math.min(32, now - last) : 16.67; last = now;
      if (!drag) {
        target.current.x = clamp(target.current.x + velocityX * elapsed, -65, 65);
        target.current.y += velocityY * elapsed;
        const friction = Math.exp(-elapsed / 150);
        velocityX *= friction; velocityY *= friction;
      }
      const ease = 1 - Math.exp(-elapsed / 72);
      let distance = 0;
      for (const key of ['x', 'y', 'z', 'zoom', 'open'] as const) {
        const delta = target.current[key] - current.current[key];
        current.current[key] += delta * ease;
        distance = Math.max(distance, Math.abs(delta));
      }
      render();
      if (distance > .001 || (!drag && Math.abs(velocityX) + Math.abs(velocityY) > .0002)) frame = requestAnimationFrame(tick);
      else { current.current = { ...target.current }; render(); last = 0; }
    };
    const wake = () => {
      if (media.matches) { stop(); velocityX = velocityY = 0; current.current = { ...target.current }; render(); }
      else if (!frame && !document.hidden) frame = requestAnimationFrame(tick);
    };
    const setView = (next: BookBindingView, emit: boolean) => {
      selected = next; velocityX = velocityY = 0;
      const pose = poseFor(next);
      pose.y += Math.round((current.current.y - pose.y) / 360) * 360;
      target.current = pose;
      wake();
      if (emit) latest.current.onView?.(next);
    };
    api.current = { setView, render };
    const observer = new ResizeObserver(([entry]) => { width = entry.contentRect.width; height = entry.contentRect.height; render(); });
    observer.observe(element);
    const down = (event: PointerEvent) => {
      if (event.button !== 0 || event.ctrlKey || (event.target as Element).closest('button,a,input,textarea,select')) return;
      event.preventDefault(); element.focus({ preventScroll: true }); element.setPointerCapture(event.pointerId);
      drag = { id: event.pointerId, px: event.clientX, py: event.clientY, at: event.timeStamp };
      velocityX = velocityY = 0; element.dataset.dragging = 'true';
    };
    const move = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.id) return;
      const dx = event.clientX - drag.px, dy = event.clientY - drag.py;
      const elapsed = Math.max(8, event.timeStamp - drag.at);
      target.current.x = clamp(target.current.x - dy * .22, -65, 65);
      target.current.y += dx * .26;
      velocityX = clamp(-dy * .22 / elapsed, -.8, .8); velocityY = clamp(dx * .26 / elapsed, -.8, .8);
      drag = { ...drag, px: event.clientX, py: event.clientY, at: event.timeStamp }; wake();
    };
    const up = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.id) return;
      if (event.type !== 'pointerup' || media.matches || event.timeStamp - drag.at > 70) velocityX = velocityY = 0;
      drag = null; delete element.dataset.dragging; wake();
    };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1);
      target.current.zoom = clamp(target.current.zoom * Math.exp(-delta * .0012), .55, 2.2); wake();
    };
    const double = (event: MouseEvent) => { event.preventDefault(); setView(selected === 'front' ? 'back' : 'front', true); };
    const key = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const step = event.shiftKey ? 1 : 5;
      if (event.key === 'ArrowLeft') target.current.y -= step;
      else if (event.key === 'ArrowRight') target.current.y += step;
      else if (event.key === 'ArrowUp') target.current.x = clamp(target.current.x - step, -65, 65);
      else if (event.key === 'ArrowDown') target.current.x = clamp(target.current.x + step, -65, 65);
      else if (event.key === '+' || event.key === '=') target.current.zoom = clamp(target.current.zoom * 1.1, .55, 2.2);
      else if (event.key === '-') target.current.zoom = clamp(target.current.zoom / 1.1, .55, 2.2);
      else if (event.key === '0') setView('3d', true);
      else if (event.key.toLowerCase() === 'f') setView('front', true);
      else if (event.key.toLowerCase() === 'b') setView('back', true);
      else if (event.key.toLowerCase() === 'o') setView('open', true);
      else return;
      event.preventDefault(); event.stopPropagation(); velocityX = velocityY = 0; wake();
    };
    const preference = () => { if (media.matches) wake(); };
    const visibility = () => {
      if (document.hidden) { stop(); drag = null; velocityX = velocityY = 0; delete element.dataset.dragging; }
      else { current.current = { ...target.current }; render(); }
    };
    element.addEventListener('pointerdown', down); element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', up); element.addEventListener('pointercancel', up);
    element.addEventListener('lostpointercapture', up); element.addEventListener('wheel', wheel, { passive: false });
    element.addEventListener('dblclick', double); element.addEventListener('keydown', key);
    media.addEventListener('change', preference); document.addEventListener('visibilitychange', visibility); render();
    return () => {
      stop(); observer.disconnect(); api.current = null;
      element.removeEventListener('pointerdown', down); element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', up); element.removeEventListener('pointercancel', up);
      element.removeEventListener('lostpointercapture', up); element.removeEventListener('wheel', wheel);
      element.removeEventListener('dblclick', double); element.removeEventListener('keydown', key);
      media.removeEventListener('change', preference); document.removeEventListener('visibilitychange', visibility);
    };
  }, []);
  useLayoutEffect(() => { api.current?.setView(view, false); }, [view, viewRevision]);
  useLayoutEffect(() => { api.current?.render(); }, [paint]);
}
