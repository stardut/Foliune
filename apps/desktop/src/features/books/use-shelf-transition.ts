import { useLayoutEffect, type RefObject } from 'react';
import { flushSync } from 'react-dom';

const motionQuery = '(prefers-reduced-motion: reduce)';
let stopMotion: (() => void) | undefined;

export function previewBookImages(pages: HTMLElement) {
  const pending = new Set<() => void>();
  pages.querySelectorAll<HTMLImageElement>(':scope > .book-page img[data-book-turn-thumbnail]').forEach((image) => {
    const thumbnail = image.dataset.bookTurnThumbnail;
    if (image.complete || !thumbnail) return;
    // A static effect shares the image's zoom and is not copied by the page-turn clone.
    const preview = image.animate([{
      backgroundImage: `url(${JSON.stringify(thumbnail)})`,
      backgroundSize: image.style.objectFit,
      backgroundPosition: image.style.objectPosition,
      backgroundRepeat: 'no-repeat',
    }], { duration: 0, fill: 'forwards' });
    const clear = () => {
      preview.cancel();
      image.removeEventListener('load', clear);
      image.removeEventListener('error', clear);
      pending.delete(clear);
    };
    pending.add(clear);
    image.addEventListener('load', clear);
    image.addEventListener('error', clear);
  });
  return () => pending.forEach((clear) => clear());
}

function travel(reader: HTMLElement, pages: HTMLElement, volume: HTMLElement, entering: boolean, preference: MediaQueryList, editingPaper?: DOMRect) {
  const shelf = volume.getBoundingClientRect();
  // A cover travels directly, so both the paper and the shelf copy must share its zoomed pose.
  if (editingPaper && pages.dataset.view === 'cover') {
    const canvas = pages.parentElement!.getBoundingClientRect();
    Object.assign(pages.style, {
      position: 'absolute', left: `${editingPaper.left - canvas.left}px`, top: `${editingPaper.top - canvas.top}px`, width: `${editingPaper.width}px`,
    });
  }
  const paper = pages.getBoundingClientRect();
  const [left, right] = pages.querySelectorAll<HTMLElement>(':scope > .book-page');
  if (!left || !shelf.width || !shelf.height || !paper.width || !paper.height) {
    if (!entering) reader.remove();
    return;
  }
  const fold = entering || left.dataset.role === 'cover' ? 0 : right ? 620 : 460;
  const duration = entering ? 520 : 470;
  const x = paper.left + paper.width / 2 - shelf.left - shelf.width / 2;
  const y = paper.top + paper.height / 2 - shelf.top - shelf.height / 2;
  const width = paper.width / (right ? 2 : 1);
  const scale = Math.min(width / shelf.width, paper.height / shelf.height);
  const flight = document.createElement('div');
  flight.className = 'book-shelf-flight';
  flight.inert = true;
  flight.setAttribute('aria-hidden', 'true');
  Object.assign(flight.style, { left: `${shelf.left}px`, top: `${shelf.top}px`, width: `${shelf.width}px`, height: `${shelf.height}px` });
  const book = volume.cloneNode(true) as HTMLElement;
  book.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
  book.querySelectorAll('img').forEach((image) => { image.loading = 'eager'; });
  flight.append(book);
  reader.append(flight);

  const animations: Animation[] = [];
  function animate(node: Element, frames: Keyframe[], ms: number, delay = 0, easing = 'linear') {
    const animation = node.animate(frames, { duration: ms, delay, easing, fill: 'both' });
    animation.pause();
    animation.currentTime = 0;
    animations.push(animation);
  }
  const between = (shelf: Keyframe, reading: Keyframe) => entering ? [shelf, reading] : [reading, shelf];
  const ease = entering ? 'cubic-bezier(.28,.12,.2,1)' : 'cubic-bezier(.38,.04,.22,1)';
  const still = { transform: 'none' };
  animate(volume, [{ opacity: 0 }, { opacity: 0 }], fold + duration);
  animate(flight, between(still, { transform: `translate3d(${x}px,${y}px,0) scale(${scale})` }), duration, fold, ease);
  const object = book.querySelector('.book-shelf-object');
  if (object) {
    const pose = getComputedStyle(volume.querySelector('.book-shelf-object')!).transform;
    animate(object, between({ transform: pose }, still), duration * .65, fold + (entering ? 0 : duration * .35), 'ease-in-out');
  }

  if (fold) {
    // Both faces meet edge-on. Center the footprint as the left half rises, then keep
    // the spine fixed while the actual shelf cover descends onto the right page.
    const half = fold / 2;
    const lift = 'cubic-bezier(.4,0,.72,.45)';
    if (right) left.style.transformOrigin = 'right center';
    book.style.transformOrigin = right ? 'left center' : 'center';
    animate(right ? left : pages, [still, { transform: `perspective(${width * 12}px) rotateY(90deg)` }], half, 0, lift);
    animate(book, [{ transform: `perspective(${shelf.width * 12}px) rotateY(-90deg)` }, still], half, half, 'cubic-bezier(.28,.55,.6,1)');
    animate(book, [{ opacity: 0 }, { opacity: 1 }], 1, half);
    if (right) {
      pages.classList.add('book-shelf-fold');
      // Match the projected width (including the slight perspective lift near zero).
      animate(pages, [still, { transform: 'translateX(-25%)' }], half, 0, 'cubic-bezier(.5,0,.68,-.1)');
      const shadow = document.createElement('div');
      shadow.className = 'book-turn-cast-shadow';
      right.append(shadow);
      animate(shadow, [{ opacity: 0, transform: 'scaleX(.02)' }, { opacity: .7, transform: 'scaleX(.65)' },
        { opacity: 1, transform: 'scaleX(1)' }], fold);
    }
    animate(pages, [{ opacity: 1 }, { opacity: 0 }], 1, right ? fold : half);
  } else {
    // Hand off from the shelf thumbnail only when both covers are face-on and aligned.
    animate(pages, between({ transform: `translate3d(${-x}px,${-y}px,0) scale(${1 / scale})` }, still), duration, 0, ease);
    animate(pages, between({ opacity: 0 }, { opacity: 1 }), 1, duration * (entering ? .65 : .35));
    animate(flight, between({ opacity: 1 }, { opacity: 0 }), duration * .3, duration * (entering ? .65 : .05));
  }
  animate(reader, between({ backgroundColor: 'transparent' }, { backgroundColor: getComputedStyle(reader).backgroundColor }), duration * .8, fold, 'ease-in-out');
  function tools(selector: string, translate: string) {
    reader.querySelectorAll(selector).forEach((bar) => {
      animate(bar, between({ opacity: 0, translate }, { opacity: 1, translate: '0 0' }), entering ? 300 : 190, entering ? 175 : 0, 'ease-out');
    });
  }
  tools(':scope > header,.book-desk-heading,.book-error', '0 -12px');
  tools(':scope > footer,.book-desk-bottom,.spread-stage-context', '0 16px');
  if (editingPaper) {
    tools('.book-editor-tools,.spread-stage-side-panel,.spread-stage-layout-panel,.book-desk-turn-controls.is-next', '24px 0');
    tools('.book-desk-turn-controls.is-prev', '-14px 0');
    // The canvas keeps its panel-dependent width. Undo zoom and pan independently of the fold.
    if (fold && editingPaper.width > paper.width) {
      const dx = editingPaper.left + editingPaper.width / 2 - paper.left - paper.width / 2;
      const dy = editingPaper.top + editingPaper.height / 2 - paper.top - paper.height / 2;
      animate(pages, [
        { translate: `${dx}px ${dy}px`, scale: String(editingPaper.width / paper.width) },
        { translate: '0 0', scale: '1' },
      ], 230, 0, 'ease-out');
    }
    animate(pages.parentElement!, [{ clipPath: 'inset(0)' }, { clipPath: 'inset(-45%)' }], 230, 0, 'ease-out');
  }

  // Submit the first pose to WKWebView before advancing the shared clock.
  let timer: number | undefined;
  function play() {
    animations.forEach((animation) => animation.play());
    timer = window.setTimeout(stop, fold + duration + 70);
  }
  let frame = requestAnimationFrame(() => {
    if (editingPaper) frame = requestAnimationFrame(play);
    else play();
  });
  function stop() {
    cancelAnimationFrame(frame);
    window.clearTimeout(timer);
    animations.forEach((animation) => animation.cancel());
    flight.remove();
    if (!entering) reader.remove();
    preference.removeEventListener('change', stop);
    document.removeEventListener('visibilitychange', stop);
    window.removeEventListener('resize', stop);
    for (const event of ['pointerdown', 'keydown', 'wheel']) document.removeEventListener(event, stop, true);
    stopMotion = undefined;
  }
  stopMotion = stop;
  preference.addEventListener('change', stop);
  document.addEventListener('visibilitychange', stop);
  window.addEventListener('resize', stop);
  for (const event of ['pointerdown', 'keydown', 'wheel']) document.addEventListener(event, stop, true);
  return stop;
}

export function returnToShelf(stage: HTMLElement, onClose: () => void, getOrigin: () => HTMLElement | undefined) {
  stopMotion?.();
  const source = stage.closest<HTMLElement>('dialog,.book-desk');
  const pages = stage.querySelector<HTMLElement>('.book-reader-pages,.spread-stage-paper');
  const preference = window.matchMedia(motionQuery);
  if (!source || !pages || preference.matches || document.hidden) return onClose();
  const desk = source.matches('.book-desk') ? source.getBoundingClientRect() : undefined;
  const editingPaper = desk && pages.getBoundingClientRect();

  // Unmount first, then reuse the detached artwork without decoding the photos again.
  flushSync(onClose);
  const volume = getOrigin()?.closest<HTMLElement>('.book-shelf-volume');
  if (!volume?.isConnected) return;
  const reader = document.createElement('div');
  reader.className = 'book-reader book-shelf-return';
  reader.inert = true;
  reader.setAttribute('aria-hidden', 'true');
  if (desk && editingPaper) {
    Object.assign(source.style, { position: 'absolute', left: `${desk.left}px`, top: `${desk.top}px`, width: `${desk.width}px`, height: `${desk.height}px` });
    pages.style.maxWidth = `${editingPaper.width}px`;
    reader.append(source);
  } else reader.append(...source.children);
  reader.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
  document.body.append(reader);
  travel(reader, pages, volume, false, preference, editingPaper);
}

export function useShelfTransition(
  origin: HTMLElement | undefined, stage: RefObject<HTMLDivElement | null>, onClose: () => void,
  getOrigin?: () => HTMLElement | undefined,
): () => void {
  useLayoutEffect(() => {
    const reader = stage.current?.closest('dialog');
    const pages = stage.current?.querySelector<HTMLElement>('.book-reader-pages');
    const volume = origin?.closest<HTMLElement>('.book-shelf-volume');
    if (!reader || !volume || !pages) return;
    stopMotion?.();
    const clearPreview = previewBookImages(pages);
    const preference = window.matchMedia(motionQuery);
    if (preference.matches || document.hidden) return clearPreview;

    // Let the page-turn observer capture the untransformed spine before the first paint.
    let stop: (() => void) | undefined;
    const observer = new ResizeObserver(() => {
      observer.disconnect();
      if (!preference.matches && !document.hidden) stop = travel(reader, pages, volume, true, preference);
    });
    observer.observe(pages);
    return () => { observer.disconnect(); stop?.(); clearPreview(); };
  }, [origin, stage]);

  return () => {
    if (!stage.current || (!origin && !getOrigin)) return onClose();
    returnToShelf(stage.current, onClose, getOrigin ?? (() => origin));
  };
}
