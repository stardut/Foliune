import { flushSync } from 'react-dom';
import { previewBookImages } from './use-shelf-transition';

const duration = 430;
const easing = 'cubic-bezier(.30,.12,.21,1)';
let stopMotion: (() => void) | undefined;

function pageAt(surface: Element, page: number) {
  return surface.querySelector<HTMLElement>(
    `:scope > .book-page[data-book-drop-page="${page}"]`,
  );
}

// React has already dismissed the dialog. Only the two inert strips leave the window.
function departingBars(reader: HTMLElement, desk: HTMLElement) {
  const bars = document.createElement('div');
  bars.className = 'book-reader book-reader-departing';
  bars.inert = true;
  bars.setAttribute('aria-hidden', 'true');
  bars.append(...reader.querySelectorAll(':scope > header, :scope > footer'));
  bars.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
  desk.append(bars);
  return bars;
}

export function switchBookMode(source: HTMLElement, page: number, change: () => void) {
  const opening = !source.matches('dialog');
  const shell = source.closest('.app-shell');
  const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
  const paper = source.querySelector('.spread-stage-paper,.book-reader-pages');
  const from = paper && pageAt(paper, page)?.getBoundingClientRect();
  const viewport = source.querySelector('.spread-stage-canvas')?.getBoundingClientRect();
  stopMotion?.();
  // Commit the new mode, including showModal and the selected spread, before measuring it.
  flushSync(change);
  const desk = shell?.querySelector<HTMLElement>('.book-desk');
  const reader = opening ? shell?.querySelector<HTMLElement>('dialog.book-reader[open]') : source;
  if (!desk || !reader) return;
  const target = opening ? reader : desk;
  const pages = target.querySelector<HTMLElement>('.spread-stage-paper,.book-reader-pages');
  if (pages) previewBookImages(pages);
  if (preference.matches || document.hidden) return;

  const bars = opening ? reader : departingBars(reader, desk);
  const animations: Animation[] = [];
  const animate = (element: Element, frames: Keyframe[], timing: KeyframeAnimationOptions) => {
    const animation = element.animate(frames, { easing, ...timing });
    animation.pause();
    animation.currentTime = 0;
    animations.push(animation);
  };
  const tools = (root: Element, selector: string, entering: boolean, pose: Keyframe = {}) => {
    const outside = { ...pose, opacity: 0 };
    const inside = { opacity: 1 };
    root.querySelectorAll(selector).forEach((element) => {
      if (entering) animate(element, [outside, inside], { duration: 315, delay: 70, fill: 'backwards' });
      else animate(element, [inside, outside], { duration: 190, fill: 'forwards' });
    });
  };
  tools(bars, '.book-reader-options', opening);
  tools(bars, '.book-reader-footer', opening, { translate: '0px 20px' });
  tools(desk, '.book-desk-heading .book-editor-primary', !opening);
  tools(desk, '.book-workspace-nav', !opening, { scale: '.96 1' });
  tools(desk, '.book-desk-bottom,.spread-stage-context', !opening, { translate: '0px 16px' });
  tools(desk, '.book-editor-tools,.spread-stage-side-panel,.spread-stage-layout-panel,.book-desk-turn-controls.is-next', !opening, { translate: '24px 0px' });
  tools(desk, '.book-desk-turn-controls.is-prev', !opening, { translate: '-14px 0px' });

  if (opening) {
    animate(reader, [{ backgroundColor: 'transparent' }, { backgroundColor: getComputedStyle(reader).backgroundColor }], { duration: 290 });
    // Without a layout spread, hide the whole workspace while the reader background settles.
    const surface = desk.querySelector(viewport ? '.spread-stage-canvas' : '.book-desk-content');
    if (surface) animate(surface, [{ opacity: 0 }, { opacity: 0 }], { duration: 300 });
    if (!viewport && pages) animate(pages, [{ opacity: .76 }, { opacity: 1 }], { duration: 180 });
  } else {
    animate(bars, [{ opacity: 1 }, { opacity: 0 }], { duration: 290, fill: 'forwards' });
  }

  // The page-turn observer must see the resting spine before we apply the inverse transform.
  let frame = 0;
  let timer: number | undefined;
  const observer = new ResizeObserver(() => {
    observer.disconnect();
    // WKWebView can spend most of the transition rasterising the first spread.
    // Submit its starting pose before advancing the shared clock.
    frame = requestAnimationFrame(() => {
      animations.forEach((animation) => animation.play());
      timer = window.setTimeout(stop, duration + 70);
    });
    if (!pages || !from?.width) return;
    const to = pageAt(pages, page)?.getBoundingClientRect();
    if (!to?.width) return;
    const layer = opening ? pages : pages.parentElement!;
    const bounds = layer.getBoundingClientRect();
    const spread = pages.getBoundingClientRect();
    const scale = from.width / to.width;
    const fit = Math.min(1, bounds.width / spread.width, bounds.height / spread.height);
    const centerX = bounds.left + bounds.width / 2;
    const centerY = bounds.top + bounds.height / 2;
    let x = from.left + (centerX - to.left) * scale - centerX;
    let y = from.top + (centerY - to.top) * scale - centerY;

    if (viewport && (spread.width * scale > viewport.width || spread.height * scale > viewport.height)) {
      // Reveal the part of the enlarged paper that was outside the editor's scrollport.
      const stage = reader.querySelector('.book-reader-stage')!;
      const box = stage.getBoundingClientRect();
      const inset = [viewport.top - box.top, box.right - viewport.right, box.bottom - viewport.bottom, viewport.left - box.left];
      animate(stage, [{ clipPath: `inset(${inset.join('px ')}px)` }, { clipPath: 'inset(-10%)' }], { duration });
    }
    if (fit < 1) {
      // Expand the scrollport and counter-scale the paper without changing zoom or scroll offsets.
      const dx = centerX - spread.left - spread.width / 2;
      const dy = centerY - spread.top - spread.height / 2;
      x -= dx * scale;
      y -= dy * scale;
      animate(pages, [
        { translate: `${dx}px ${dy}px`, scale: String(fit) },
        { scale: String((1 + scale) / (1 + scale / fit)) },
        { translate: '0px 0px', scale: '1' },
      ], { duration });
    }
    animate(layer, [
      { transform: `translate3d(${x}px,${y}px,0) scale(${scale / fit})` },
      { transform: 'none' },
    ], { duration });
  });
  observer.observe(pages ?? target);

  function stop() {
    observer.disconnect();
    animations.forEach((animation) => animation.cancel());
    if (!opening) bars.remove();
    cancelAnimationFrame(frame);
    window.clearTimeout(timer);
    document.removeEventListener('visibilitychange', stop);
    preference.removeEventListener('change', stop);
    window.removeEventListener('resize', stop);
    document.removeEventListener('pointerdown', interrupt, true);
    document.removeEventListener('keydown', interrupt, true);
    stopMotion = undefined;
  }
  function interrupt(event: Event) {
    if (!(event.target instanceof Element && event.target.closest('.book-mode-switch'))) stop();
  }
  stopMotion = stop;
  document.addEventListener('visibilitychange', stop);
  preference.addEventListener('change', stop);
  window.addEventListener('resize', stop);
  document.addEventListener('pointerdown', interrupt, true);
  document.addEventListener('keydown', interrupt, true);
}
