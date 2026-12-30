import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import './book-cold-motion.css';

/** Surface-local light: pointer samples update one CSS layer, never component state. */
export function BookColdLight() {
  const light = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const node = light.current;
    const surface = node?.parentElement;
    if (!node || !surface) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let x = 0, y = 0;
    const move = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || reduced.matches) return;
      const rect = surface.getBoundingClientRect();
      x = event.clientX - rect.left;
      y = event.clientY - rect.top;
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        node.style.setProperty('--glint-x', `${x}px`);
        node.style.setProperty('--glint-y', `${y}px`);
        node.dataset.lit = 'true';
      });
    };
    const leave = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      delete node.dataset.lit;
    };
    surface.addEventListener('pointermove', move);
    surface.addEventListener('pointerleave', leave);
    reduced.addEventListener('change', leave);
    return () => {
      leave();
      surface.removeEventListener('pointermove', move);
      surface.removeEventListener('pointerleave', leave);
      reduced.removeEventListener('change', leave);
    };
  }, []);
  return <span ref={light} className="book-cold-glint" aria-hidden="true"><span className="book-cold-glint-rim" /><span className="book-cold-glint-face" /></span>;
}

export function useBookLiquidLens(active: number | null, axis: 'x' | 'y', onChoose?: (index: number) => void) {
  const trackRef = useRef<HTMLDivElement>(null);
  const lensRef = useRef<HTMLSpanElement>(null);
  const current = useRef(active);
  const choose = useRef(onChoose);
  choose.current = onChoose;
  const drag = useRef<{ id: number; origin: number; center: number; moved: boolean; position: number; centers: number[]; width: number; height: number; top: number } | null>(null);
  const suppressClick = useRef(false);
  const settle = useRef<() => void>(() => {});

  useLayoutEffect(() => {
    const track = trackRef.current, lens = lensRef.current;
    if (!track || !lens) return;
    const previous = current.current;
    current.current = active;
    const place = () => {
      const button = active === null ? null : track.querySelectorAll<HTMLButtonElement>(':scope > button')[active];
      lens.dataset.visible = String(!!button);
      if (!button) return;
      lens.style.width = `${button.offsetWidth}px`;
      lens.style.height = `${button.offsetHeight}px`;
      lens.style.transform = `translate3d(${button.offsetLeft}px,${button.offsetTop}px,0)`;
    };
    settle.current = place;
    place();
    if (previous !== null && active !== null && previous !== active && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const body = lens.firstElementChild;
      body?.getAnimations().forEach((animation) => animation.cancel());
      body?.animate(axis === 'x' ? [
        { transform: 'scale(1,1)' }, { transform: 'scale(1.16,.92)', offset: .3 }, { transform: 'scale(.97,1.03)', offset: .76 }, { transform: 'scale(1,1)' },
      ] : [
        { transform: 'scale(1,1)' }, { transform: 'scale(.91,1.18)', offset: .3 }, { transform: 'scale(1.04,.96)', offset: .76 }, { transform: 'scale(1,1)' },
      ], { duration: 420, easing: 'cubic-bezier(.22,.7,.2,1)' });
    }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const cancelDeformation = () => lens.firstElementChild?.getAnimations().forEach((animation) => animation.cancel());
    reduced.addEventListener('change', cancelDeformation);
    const observer = new ResizeObserver(place);
    observer.observe(track);
    return () => {
      observer.disconnect();
      reduced.removeEventListener('change', cancelDeformation);
      cancelDeformation();
    };
  }, [active, axis]);

  useEffect(() => {
    if (!onChoose) return;
    const track = trackRef.current, lens = lensRef.current;
    if (!track || !lens) return;
    let frame = 0;
    const buttons = () => Array.from(track.querySelectorAll<HTMLButtonElement>(':scope > button'));
    const paint = () => {
      frame = 0;
      const gesture = drag.current;
      if (!gesture) return;
      const position = Math.max(gesture.centers[0], Math.min(gesture.centers[gesture.centers.length - 1], gesture.position));
      const stretch = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : Math.min(7, Math.abs(position - gesture.center) * .15);
      lens.style.transform = `translate3d(${position - gesture.width / 2}px,${gesture.top}px,0) scale(${1 + stretch / gesture.width},${1 - stretch * .35 / gesture.height})`;
    };
    const down = (event: PointerEvent) => {
      const target = (event.target as Element).closest('button');
      if (event.button !== 0 || !event.isPrimary || !target || target.disabled || current.current === null) return;
      const button = buttons()[current.current];
      const list = buttons();
      const centers = list.map((entry) => entry.offsetLeft + entry.offsetWidth / 2);
      const position = centers[current.current];
      drag.current = { id: event.pointerId, origin: event.clientX, center: position, position, moved: false,
        centers, width: button.offsetWidth, height: button.offsetHeight, top: button.offsetTop };
      target.setPointerCapture(event.pointerId);
      suppressClick.current = false;
    };
    const move = (event: PointerEvent) => {
      const gesture = drag.current;
      if (!gesture || gesture.id !== event.pointerId) return;
      const delta = event.clientX - gesture.origin;
      if (!gesture.moved && Math.abs(delta) < 4) return;
      if (!gesture.moved) {
        gesture.moved = true;
        track.dataset.dragging = 'true';
      }
      gesture.position = gesture.center + delta;
      if (!frame) frame = requestAnimationFrame(paint);
      event.preventDefault();
    };
    const finish = (event: PointerEvent) => {
      const gesture = drag.current;
      if (!gesture || gesture.id !== event.pointerId) return;
      cancelAnimationFrame(frame);
      frame = 0;
      drag.current = null;
      delete track.dataset.dragging;
      if (gesture.moved && event.type === 'pointerup') {
        const nearest = gesture.centers.reduce((best, position, index) => Math.abs(position - gesture.position) < Math.abs(gesture.centers[best] - gesture.position) ? index : best, 0);
        suppressClick.current = true;
        choose.current?.(nearest);
      }
      settle.current();
    };
    const click = (event: MouseEvent) => {
      if (!suppressClick.current || event.detail === 0) return;
      suppressClick.current = false;
      event.preventDefault();
      event.stopPropagation();
    };
    const key = (event: KeyboardEvent) => {
      const list = buttons();
      const focused = list.indexOf(document.activeElement as HTMLButtonElement);
      const direction = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (focused < 0 || !direction) return;
      event.preventDefault();
      const index = Math.max(0, Math.min(list.length - 1, focused + direction));
      list[index].focus();
      choose.current?.(index);
    };
    track.addEventListener('pointerdown', down);
    track.addEventListener('pointermove', move);
    track.addEventListener('pointerup', finish);
    track.addEventListener('pointercancel', finish);
    track.addEventListener('lostpointercapture', finish);
    track.addEventListener('click', click, true);
    track.addEventListener('keydown', key);
    return () => {
      cancelAnimationFrame(frame);
      drag.current = null;
      delete track.dataset.dragging;
      track.removeEventListener('pointerdown', down);
      track.removeEventListener('pointermove', move);
      track.removeEventListener('pointerup', finish);
      track.removeEventListener('pointercancel', finish);
      track.removeEventListener('lostpointercapture', finish);
      track.removeEventListener('click', click, true);
      track.removeEventListener('keydown', key);
    };
  }, [axis, !!onChoose, active === null]);
  return { trackRef, lensRef };
}

export function BookLiquidLens({ lensRef }: { lensRef: RefObject<HTMLSpanElement | null> }) {
  return <span ref={lensRef} className="book-liquid-lens" aria-hidden="true"><span /></span>;
}
