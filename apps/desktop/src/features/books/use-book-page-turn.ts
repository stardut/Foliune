import { useLayoutEffect, useRef } from 'react';
import { createBookPaperFlex } from './book-paper-flex';

interface PaperFrame {
  key: string;
  position: number;
  pages: HTMLElement[];
  width: number;
  height: number;
  left: number;
  top: number;
  view: string;
  binding: string;
  material: boolean;
}

function readPaper(root: HTMLElement, key: string, position: number): PaperFrame | null {
  const pages = [...root.children].filter((node): node is HTMLElement => node instanceof HTMLElement && node.classList.contains('book-page'));
  const rect = root.getBoundingClientRect();
  const paper = window.getComputedStyle(root);
  const width = parseFloat(paper.width), height = parseFloat(paper.height);
  // A closed dialog has no real paper geometry. Capture it after showModal lays it out.
  if (!rect.width || !rect.height || !(width > 0 && height > 0)) return null;
  return { key, position, pages, width, height, left: rect.left, top: rect.top,
    view: root.dataset.view ?? pages[0]?.dataset.role ?? (pages.length === 2 ? 'spread' : 'single'),
    binding: root.dataset.binding ?? '', material: root.classList.contains('book-material') };
}

// Preserve the real page finish before its content or editing state changes.
function copyPage(page: HTMLElement) {
  const copy = page.cloneNode(true) as HTMLElement;
  const originals = page.querySelectorAll<HTMLImageElement>('img');
  copy.querySelectorAll<HTMLImageElement>('img').forEach((image, index) => {
    if (originals[index].complete && originals[index].naturalWidth > 0)
      image.dataset.bookTurnOriginalReady = 'true';
  });
  const paper = window.getComputedStyle(page);
  copy.style.backgroundColor = paper.backgroundColor;
  copy.style.borderRadius = paper.borderRadius;
  const originalSurface = page.querySelector<HTMLElement>('.book-surface');
  const surface = copy.querySelector<HTMLElement>('.book-surface');
  if (originalSurface && surface) {
    for (const [part, pseudo] of [['grain', '::before'], ['stock', '::after']] as const) {
      const finish = window.getComputedStyle(originalSurface, pseudo);
      surface.style.setProperty(`--turn-${part}-background`, finish.background);
      surface.style.setProperty(`--turn-${part}-opacity`, finish.opacity);
      surface.style.setProperty(`--turn-${part}-transform`, finish.transform);
      surface.style.setProperty(`--turn-${part}-shadow`, finish.boxShadow);
    }
  }
  copy.querySelectorAll('button,input,textarea,select,.book-crop-grid,.book-text-alignment').forEach((node) => node.remove());
  for (const node of [copy, ...copy.querySelectorAll<HTMLElement>('*')]) {
    for (const attribute of [...node.attributes]) {
      if (attribute.name === 'id' || attribute.name === 'tabindex' || attribute.name === 'contenteditable'
        || attribute.name.startsWith('data-book-drop-') || attribute.name.startsWith('data-book-text-')
        || attribute.name.startsWith('aria-')) node.removeAttribute(attribute.name);
    }
    node.classList.remove('book-photo-selected', 'book-photo-cropping');
  }
  return copy;
}

/** Preserve the keys owned by editing controls and temporary menus. */
export function allowsBookPageKey(event: { key: string; target: EventTarget | null; defaultPrevented: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || (event.shiftKey && event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return false;
  if (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[data-book-text],.book-text-move-handle,.book-text-resize-handle,[role="slider"],[role="spinbutton"],[role="combobox"],[role="listbox"],[role="menu"],[role="radio"],[role="tablist"]')) return false;
  return !document.querySelector('[role="menu"],[role="listbox"],.book-desk-popup');
}

export function useBookPageTurn({ pageKey, position, disabled = false }: { pageKey: string; position: number; disabled?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const previous = useRef<PaperFrame | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useLayoutEffect(() => () => { stop.current?.(); previous.current = null; }, []);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const observer = new window.ResizeObserver(() => {
      const paper = readPaper(root, pageKey, position);
      if (!paper) return;
      const prior = previous.current;
      if (prior && prior.key !== pageKey) return;
      if (stop.current) {
        if (prior?.width === paper.width && prior.height === paper.height) return;
        stop.current();
      }
      previous.current = { ...paper, pages: paper.pages.map(copyPage) };
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [pageKey, position]);

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) { stop.current?.(); previous.current = null; return; }
    // Remove the prior visual child before sampling :first-child / :nth-child(2) finishes.
    if (previous.current?.key !== pageKey || disabled) stop.current?.();
    const paper = readPaper(root, pageKey, position);
    if (!paper) { previous.current = null; return; }
    const current = { ...paper, pages: paper.pages.map(copyPage) };
    const old = previous.current;
    previous.current = current;
    if (old?.key === pageKey) return;
    if (!old || !old.pages.length || !current.pages.length || disabled || document.hidden || old.position === position
      || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const forward = position > old.position;
    const source = old.pages[forward ? old.pages.length - 1 : 0];
    const destination = current.pages[forward ? 0 : current.pages.length - 1];
    const openingCover = (old.view === 'cover' || old.view === 'back') && current.pages.length === 2;
    const closingCover = (current.view === 'cover' || current.view === 'back') && old.pages.length === 2;
    const coverSpread = openingCover || closingCover;
    const opened = openingCover ? current : old;
    const closed = openingCover ? old : current;
    const backCover = closed.view === 'back';
    const width = coverSpread ? opened.width / 2 : current.width / current.pages.length;
    const height = coverSpread ? opened.height : current.height;
    const sourceWidth = old.width / old.pages.length;
    const rootRect = root.getBoundingClientRect();
    const scale = rootRect.width / current.width;
    const sourceHinge = (old.left - current.left) / scale + (forward ? old.pages.length === 2 || old.view === 'back' ? sourceWidth : 0 : sourceWidth);
    const targetHinge = current.pages.length === 2 ? width : forward ? current.view === 'back' ? width : 0 : current.view === 'cover' ? 0 : width;
    const layer = document.createElement('div');
    layer.className = 'book-turn-layer';
    layer.setAttribute('aria-hidden', 'true');
    layer.inert = true;
    layer.style.perspective = `${width * 6}px`;
    layer.style.setProperty('--turn-width', `${width}px`);

    function face(page: HTMLElement, snapshot: PaperFrame, className: string) {
      const surface = document.createElement('div');
      surface.className = `${className}${snapshot.material ? ' book-material' : ''}`;
      surface.dataset.binding = snapshot.binding;
      surface.dataset.view = snapshot.view;
      const copy = page.cloneNode(true) as HTMLElement;
      if (openingCover && snapshot === current) {
        copy.querySelectorAll<HTMLImageElement>('img[data-book-turn-thumbnail]').forEach((image) => {
          if (image.dataset.bookTurnOriginalReady === 'true') return;
          image.src = image.dataset.bookTurnThumbnail!;
          image.loading = 'eager';
          image.decoding = 'sync';
        });
      }
      copy.style.width = `${width}px`;
      copy.style.height = `${height}px`;
      surface.append(copy);
      return surface;
    }
    if (!coverSpread && old.pages.length === 2 && current.pages.length === 2) {
      const stationary = face(old.pages[forward ? 0 : 1], old, 'book-turn-stationary');
      stationary.style.width = `${width}px`;
      stationary.style.left = forward ? '0' : `${width}px`;
      layer.append(stationary);
    }
    const core = coverSpread ? face(opened.pages[backCover ? 0 : 1], opened, 'book-turn-cover-core') : null;
    const ground = coverSpread ? document.createElement('div') : null;
    if (core && ground) {
      const finish = window.getComputedStyle(root);
      layer.classList.add('book-turn-cover');
      if (backCover) layer.classList.add('book-turn-cover-back');
      layer.style.perspective = `${width * 24}px`;
      layer.style.filter = finish.filter;
      ground.className = `book-turn-cover-ground${opened.material ? ' book-material' : ''}`;
      ground.dataset.binding = opened.binding;
      ground.dataset.view = opened.view;
      ground.style.boxShadow = finish.boxShadow;
      core.style.width = `${width}px`;
      core.style.height = `${height}px`;
      layer.append(ground, core);
    }
    const shadow = document.createElement('div');
    shadow.className = 'book-turn-cast-shadow';
    shadow.style.width = `${width}px`;
    layer.append(shadow);
    const sheet = document.createElement('div');
    sheet.className = `book-turn-sheet${coverSpread ? ' book-turn-cover-sheet' : ''}`;
    sheet.style.width = `${width}px`;
    sheet.style.height = `${height}px`;
    const front = face(forward ? source : destination, forward ? old : current, 'book-turn-face');
    const back = face(forward ? destination : source, forward ? current : old, 'book-turn-face book-turn-back');
    sheet.append(front, back);
    layer.append(sheet);
    // The real spread keeps its layout, but must not appear underneath the opening cover.
    if (coverSpread) root.dataset.bookCoverTurn = 'true';
    root.append(layer);
    // Sample just the two shell geometries once; their material still comes from book-material.
    function shellInsets(snapshot: PaperFrame) {
      ground!.dataset.view = snapshot.view;
      ground!.style.width = `${snapshot.width}px`;
      ground!.style.height = `${snapshot.height}px`;
      return ['::before', '::after'].map((pseudo) => {
        const shell = window.getComputedStyle(ground!, pseudo);
        return [shell.top, shell.right, shell.bottom, shell.left].map(parseFloat);
      });
    }
    const shell = coverSpread && ground && opened.material
      ? { closed: shellInsets(closed), opened: shellInsets(opened) } : null;
    if (shell && ground) ground.dataset.bookShellReady = 'true';
    let frame = 0;
    let began: number | null = null;
    const cover = !!source.dataset.role || !!destination.dataset.role;
    const flex = !coverSpread && !cover ? createBookPaperFlex(layer, front, back, width, height, forward) : null;
    const duration = coverSpread ? 940 : cover ? 820 : 720;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const cancel = () => {
      cancelAnimationFrame(frame);
      layer.remove();
      if (coverSpread) delete root.dataset.bookCoverTurn;
      root.removeEventListener('pointerdown', cancel, true);
      reduced.removeEventListener('change', cancel);
      document.removeEventListener('visibilitychange', cancel);
      if (stop.current === cancel) stop.current = null;
    };
    stop.current = cancel;
    root.addEventListener('pointerdown', cancel, true);
    reduced.addEventListener('change', cancel);
    document.addEventListener('visibilitychange', cancel);
    const smooth = (value: number) => value * value * (3 - 2 * value);
    const draw = (now: number, initial = false) => {
      if (began === null && !initial) began = now;
      const time = initial ? 0 : Math.min(1, (now - began!) / duration);
      const progress = smooth(time);
      if (coverSpread && core && ground) {
        const openness = openingCover ? progress : 1 - progress;
        const angle = -(backCover ? 1 - openness : openness) * Math.PI;
        const cosine = Math.cos(angle);
        const paperWidth = closed.width + (width - closed.width) * openness;
        const paperHeight = closed.height + (height - closed.height) * openness;
        const widthScale = paperWidth / width;
        const heightScale = paperHeight / height;
        const closedCenter = (closed.left - current.left) / scale + closed.width / 2;
        const openedCenter = (opened.left - current.left) / scale + opened.width / 2;
        const center = closedCenter + (openedCenter - closedCenter) * openness;
        // Follow the actual projected footprint; the rotation already has its own easing.
        const mirror = backCover ? -1 : 1;
        const reach = Math.max(0, -cosine * mirror);
        const hinge = center - mirror * paperWidth * (1 - reach) / 2;
        const coreX = backCover ? hinge - paperWidth : hinge;
        const y = (closed.top - current.top + (opened.top - closed.top) * openness) / scale;
        layer.style.perspectiveOrigin = `${hinge}px ${y + paperHeight / 2}px`;
        core.style.transform = `translate3d(${coreX}px,${y}px,0) scale(${widthScale},${heightScale})`;
        sheet.style.transform = `translate3d(${hinge}px,${y}px,0) rotateY(${angle}rad) scale(${widthScale},${heightScale})`;
        front.style.visibility = cosine >= 0 ? 'visible' : 'hidden';
        back.style.visibility = cosine < 0 ? 'visible' : 'hidden';
        const lift = Math.sin(openness * Math.PI);
        const light = lift * lift;
        layer.style.setProperty('--turn-shade', String(light * .12));
        layer.style.setProperty('--turn-light', String(light * .055));
        layer.style.setProperty('--turn-crest', `${backCover ? 72 - openness * 42 : 28 + openness * 42}%`);
        layer.style.setProperty('--cover-edge-opacity', String(lift * .5));
        ground.style.left = `${backCover ? coreX : hinge + Math.min(0, cosine) * paperWidth}px`;
        ground.style.top = `${y}px`;
        ground.style.width = `${paperWidth * (1 + reach)}px`;
        ground.style.height = `${paperHeight}px`;
        if (shell) {
          ['--cover-board-inset', '--cover-edge-inset'].forEach((property, part) => {
            const inset = shell.closed[part].map((value, edge) =>
              `${value + (shell.opened[part][edge] - value) * openness}px`).join(' ');
            ground.style.setProperty(property, inset);
          });
        }
        shadow.style.left = `${coreX}px`;
        shadow.style.top = `${y}px`;
        shadow.style.width = `${paperWidth}px`;
        shadow.style.height = `${paperHeight}px`;
        shadow.style.opacity = String(light * .18);
        shadow.style.transform = `scaleX(${.03 + lift * .72})`;
        shadow.style.filter = `blur(${2 + lift * 11}px)`;
      } else {
        const bend = Math.sin(progress * Math.PI);
        // As the leaf approaches the receiving page its shadow contracts and dissipates.
        const airborne = 1 - smooth(Math.max(0, (progress - .55) / .45));
        const angle = (forward ? -progress : progress - 1) * Math.PI;
        const hinge = sourceHinge + (targetHinge - sourceHinge) * progress;
        const y = (old.top - current.top) / scale * (1 - progress);
        const widthScale = sourceWidth / width + (1 - sourceWidth / width) * progress;
        const heightScale = old.height / current.height + (1 - old.height / current.height) * progress;
        const tilt = (forward ? 1 : -1) * bend * (cover ? .3 : .22);
        sheet.style.transform = `translate3d(${hinge}px,${y}px,0) rotateZ(${tilt}deg) rotateY(${angle}rad) scale(${widthScale},${heightScale})`;
        front.style.visibility = Math.cos(angle) >= 0 ? 'visible' : 'hidden';
        back.style.visibility = Math.cos(angle) < 0 ? 'visible' : 'hidden';
        layer.style.setProperty('--turn-shade', String(bend * (cover ? .11 : .16) * airborne));
        layer.style.setProperty('--turn-light', String(bend * .12 * airborne));
        shadow.style.opacity = String(bend * .21 * airborne);
        shadow.style.filter = `blur(${2 + bend * 13}px)`;
        if (flex) {
          flex(progress, hinge, y, airborne);
          const projected = Math.cos(angle) * width;
          shadow.style.left = `${hinge + Math.min(0, projected) - width * .06}px`;
          shadow.style.width = `${Math.abs(projected) + width * .12}px`;
          shadow.style.transform = `scaleX(${.85 + bend * .15})`;
        } else {
          layer.style.setProperty('--turn-crest', `${22 + progress * 56}%`);
          shadow.style.left = `${hinge - width * (forward ? .84 : .16)}px`;
          shadow.style.transform = `scaleX(${.035 + bend * .6})`;
        }
      }
      if (time < 1) frame = requestAnimationFrame(draw);
      else cancel();
    };
    draw(performance.now(), true);
  });
  return ref;
}
