import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { GripVertical, MoveHorizontal } from 'lucide-react';
import { bookFontFamilies, type BookCaptionStyle } from '../../lib/book-types';
import { t } from '../../lib/i18n';
import { useBookTextAlignment } from './BookTextAlignment';

export function readBookTextStyle(element: HTMLElement): BookCaptionStyle {
  const computed = getComputedStyle(element);
  const page = element.closest<HTMLElement>('.book-page')!;
  const channels = computed.color.match(/[\d.]+/g)!;
  return {
    font: 'template',
    size: Number(((parseFloat(computed.fontSize) / page.clientWidth) * 100).toFixed(4)),
    align: computed.textAlign === 'center' || computed.textAlign === 'right' ? computed.textAlign : 'left',
    color:
      '#' +
      channels
        .slice(0, 3)
        .map((channel) => Math.round(Number(channel)).toString(16).padStart(2, '0'))
        .join(''),
  };
}
interface BookTextProps {
  kind: 'title' | 'caption' | 'box';
  id: string;
  value: string;
  style?: BookCaptionStyle;
  position?: { x: number; y: number; width: number };
  selected?: boolean;
  onSelect?: () => void;
  onChange?: (text: string) => void;
  onGeometry?: (geometry: { x: number; y: number; width: number }) => void;
  onFocus?: () => void;
  onBlur?: () => void;
}
export function BookText({
  kind,
  id,
  value,
  style,
  position,
  selected,
  onSelect,
  onChange,
  onGeometry,
  onFocus,
  onBlur,
}: BookTextProps) {
  const geometry =
    position ??
    (style?.x !== undefined && style.y !== undefined
      ? { x: style.x, y: style.y, width: style.width }
      : undefined);
  const css: CSSProperties = style
    ? {
        fontFamily: style.font === 'template' ? undefined : bookFontFamilies[style.font],
        fontSize: `${style.size}cqw`,
        textAlign: style.align,
        color: style.color,
      }
    : {};
  if (geometry)
    Object.assign(css, {
      left: `${geometry.x}%`,
      top: `${geometry.y}%`,
      right: 'auto',
      bottom: 'auto',
      width: geometry.width !== undefined ? `${geometry.width}%` : 'max-content',
      maxWidth: geometry.width !== undefined ? 'none' : `min(86%,calc(100% - ${geometry.x}%))`,
      transform: 'none',
    });
  const Tag = kind === 'title' ? 'h2' : kind === 'caption' ? 'p' : 'div';
  return (
    <Tag
      className={kind === 'caption' ? 'book-caption' : kind === 'box' ? 'book-text-box' : undefined}
      data-book-text={id}
      data-book-text-selectable={!!onSelect || undefined}
      data-book-text-editing={selected || undefined}
      style={css}
      tabIndex={onSelect && !selected ? 0 : undefined}
      onClick={
        onSelect
          ? (event) => {
              event.stopPropagation();
              if (!selected) onSelect();
            }
          : undefined
      }
      onKeyDown={
        onSelect && !selected
          ? (event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                event.stopPropagation();
                onSelect();
              }
            }
          : undefined
      }
    >
      {selected && onChange ? (
        <BookEditableText value={value} onChange={onChange} onFocus={onFocus} onBlur={onBlur} />
      ) : (
        <span data-book-text-content>{value}</span>
      )}
      {selected && onGeometry && (
        <BookTextHandles
          x={geometry?.x}
          y={geometry?.y}
          width={geometry?.width}
          onGeometry={onGeometry}
          onStart={onFocus}
          onEnd={onBlur}
        />
      )}
    </Tag>
  );
}
function BookEditableText({
  value,
  onChange,
  onFocus,
  onBlur,
}: {
  value: string;
  onChange: (value: string) => void;
  onFocus?: () => void;
  onBlur?: () => void;
}) {
  const content = useRef<HTMLSpanElement>(null);
  const composing = useRef(false);
  useLayoutEffect(() => {
    const node = content.current!;
    node.textContent = value;
    node.focus();
    const range = document.createRange();
    range.selectNodeContents(node);
    range.collapse(false);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }, []);
  useLayoutEffect(() => {
    if (content.current && !composing.current && content.current.innerText !== value)
      content.current.textContent = value;
  }, [value]);
  function input() {
    if (composing.current || !content.current) return;
    const node = content.current;
    const text = node.innerText;
    const limited = Array.from(text).slice(0, 5000).join('');
    if (limited !== text) {
      node.textContent = limited;
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(node);
      range.collapse(false);
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
    onChange(limited);
  }
  return (
    <span
      ref={content}
      data-book-text-content
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      aria-label={t('文字', 'Text')}
      data-placeholder={t('输入文字…', 'Write something…')}
      onFocus={onFocus}
      onBlur={() => {
        input();
        onBlur?.();
      }}
      onInput={input}
      onCompositionStart={() => {
        composing.current = true;
      }}
      onCompositionEnd={() => {
        composing.current = false;
        input();
      }}
    />
  );
}
function BookTextHandles({
  x,
  y,
  width,
  onGeometry,
  onStart,
  onEnd,
}: {
  x?: number;
  y?: number;
  width?: number;
  onGeometry: (geometry: { x: number; y: number; width: number }) => void;
  onStart?: () => void;
  onEnd?: () => void;
}) {
  const moveButton = useRef<HTMLButtonElement>(null);
  const alignment = useBookTextAlignment();
  const finishDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => finishDrag.current?.(), []);
  const [handleStyle, setHandleStyle] = useState<CSSProperties>({ left: 0, top: 0 });
  const [resizeStyle, setResizeStyle] = useState<CSSProperties>({ right: -24, bottom: 0 });
  useLayoutEffect(() => {
    const element = moveButton.current!.closest<HTMLElement>('[data-book-text]')!;
    const paper = element.closest<HTMLElement>('.book-page')!;
    const rect = element.getBoundingClientRect();
    const bounds = paper.getBoundingClientRect();
    const scale = bounds.width / paper.clientWidth;
    setHandleStyle(
      rect.top - bounds.top >= 24 * scale
        ? { left: 0, top: -24 }
        : rect.left - bounds.left >= 24 * scale
          ? { left: -24, top: 0 }
          : { left: 0, top: 0 },
    );
    setResizeStyle(
      bounds.right - rect.right >= 24 * scale
        ? { right: -24, bottom: 0 }
        : rect.top - bounds.top >= 24 * scale
          ? { right: 0, top: -24, bottom: 'auto' }
          : bounds.bottom - rect.bottom >= 24 * scale
            ? { right: 0, bottom: -24 }
            : { left: -24, right: 'auto', bottom: 0 },
    );
  }, [x, y, width, onGeometry]);
  function measure() {
    const element = moveButton.current!.closest<HTMLElement>('[data-book-text]')!;
    const page = element.closest<HTMLElement>('.book-page')!;
    const paper = page.getBoundingClientRect();
    const bounds = element.getBoundingClientRect();
    const left = x ?? Math.max(0, ((bounds.left - paper.left) / paper.width) * 100);
    const top = y ?? Math.max(0, ((bounds.top - paper.top) / paper.height) * 100);
    return {
      element,
      paper,
      x: left,
      y: top,
      maxY: Math.max(0, 100 - (bounds.height / paper.height) * 100),
      width: width ?? Math.max(3, Math.min(100 - left, (bounds.width / paper.width) * 100)),
    };
  }
  function drag(event: PointerEvent<HTMLButtonElement>, mode: 'move' | 'resize') {
    if (event.button !== 0 || event.ctrlKey) return;
    event.preventDefault();
    event.stopPropagation();
    finishDrag.current?.();
    event.currentTarget.focus();
    const initial = measure();
    const origin = { x: event.clientX, y: event.clientY };
    const button = event.currentTarget;
    onStart?.();
    const snapping = mode === 'move' ? alignment?.(initial.element) : undefined;
    button.setPointerCapture(event.pointerId);
    let last = { x: event.clientX, y: event.clientY };
    let stopped = false;
    function update(free: boolean) {
      const rawX = Math.max(0, Math.min(100 - initial.width, initial.x + ((last.x - origin.x) / initial.paper.width) * 100));
      const rawY = Math.max(0, Math.min(initial.maxY, initial.y + ((last.y - origin.y) / initial.paper.height) * 100));
      const pixels = snapping?.move(((rawX - initial.x) / 100) * initial.paper.width, ((rawY - initial.y) / 100) * initial.paper.height, free, {
        x: [(-initial.x / 100) * initial.paper.width, ((100 - initial.width - initial.x) / 100) * initial.paper.width],
        y: [(-initial.y / 100) * initial.paper.height, ((initial.maxY - initial.y) / 100) * initial.paper.height],
      });
      onGeometry(
        mode === 'move'
          ? {
              x: Math.max(0, Math.min(100 - initial.width, pixels ? initial.x + (pixels.dx / initial.paper.width) * 100 : rawX)),
              y: Math.max(0, Math.min(initial.maxY, pixels ? initial.y + (pixels.dy / initial.paper.height) * 100 : rawY)),
              width: initial.width,
            }
          : { x: initial.x, y: initial.y, width: Math.max(3, Math.min(100 - initial.x, initial.width + ((last.x - origin.x) / initial.paper.width) * 100)) },
      );
    }
    const move = (event: globalThis.PointerEvent) => {
      last = { x: event.clientX, y: event.clientY };
      update(event.altKey);
    };
    const modifier = (event: KeyboardEvent) => {
      if (event.key === 'Alt' && (last.x !== origin.x || last.y !== origin.y)) update(event.altKey);
    };
    const stop = () => {
      if (stopped) return;
      stopped = true;
      finishDrag.current = null;
      button.removeEventListener('pointermove', move);
      button.removeEventListener('pointerup', stop);
      button.removeEventListener('pointercancel', stop);
      button.removeEventListener('lostpointercapture', stop);
      window.removeEventListener('keydown', modifier);
      window.removeEventListener('keyup', modifier);
      window.removeEventListener('blur', stop);
      snapping?.end();
      if (button.hasPointerCapture(event.pointerId)) button.releasePointerCapture(event.pointerId);
      onEnd?.();
    };
    finishDrag.current = stop;
    button.addEventListener('pointermove', move);
    button.addEventListener('pointerup', stop);
    button.addEventListener('pointercancel', stop);
    button.addEventListener('lostpointercapture', stop);
    window.addEventListener('keydown', modifier);
    window.addEventListener('keyup', modifier);
    window.addEventListener('blur', stop);
  }

  return (
    <>
      <button
        ref={moveButton}
        type="button"
        className="book-text-move-handle"
        style={handleStyle}
        aria-label={t('移动文字，按住 Option 或 Alt 暂停对齐', 'Move Text; hold Option or Alt to suspend snapping')}
        onPointerDown={(event) => drag(event, 'move')}
        onKeyDown={(event) => {
          const delta = (
            { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<
              string,
              number[]
            >
          )[event.key];
          if (!delta) return;
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) onStart?.();
          const current = measure();
          const step = event.shiftKey ? 2 : 0.5;
          onGeometry({
            x: Math.max(0, Math.min(100 - current.width, current.x + delta[0] * step)),
            y: Math.max(0, Math.min(current.maxY, current.y + delta[1] * step)),
            width: current.width,
          });
        }}
        onKeyUp={(event) => {
          if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) onEnd?.();
        }}
      >
        <GripVertical size={13} />
      </button>
      <button
        type="button"
        className="book-text-resize-handle"
        style={resizeStyle}
        aria-label={t('调整文字框宽度', 'Resize Text Width')}
        onPointerDown={(event) => drag(event, 'resize')}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) onStart?.();
          const current = measure();
          onGeometry({
            x: current.x,
            y: current.y,
            width: Math.max(
              3,
              Math.min(100 - current.x, current.width + (event.key === 'ArrowLeft' ? -1 : 1)),
            ),
          });
        }}
        onKeyUp={(event) => {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') onEnd?.();
        }}
      >
        <MoveHorizontal size={12} />
      </button>
    </>
  );
}
