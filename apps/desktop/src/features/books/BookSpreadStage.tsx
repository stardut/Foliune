import { bindingFor, pageSide } from './book-binding';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { Crop, Trash2 } from 'lucide-react';
import type { BookItem, VersionInput } from '../../lib/book-types';
import type { Photo } from '../../lib/types';
import { t } from '../../lib/i18n';
import { BookPageView } from './BookPageView';
import { useBookPageTurn } from './use-book-page-turn';
import { BookTextAlignmentProvider } from './BookTextAlignment';
import { useSpreadText, textEntries } from './use-spread-text';
import { BookEditorTools } from './BookEditorTools';
import './book-text-editor.css';
import { removeFrame, type BookFrame, type SpreadLayout } from './book-spreads';
import { SpreadCropTools, SpreadTextTools, SpreadLayoutPanel } from './SpreadStagePanels';
import './spread-stage.css';
import type { BookMenuEvent } from './use-book-desk-menus';

export interface BookSpreadStageProps {
  draft: VersionInput;
  photos: Photo[];
  start: number;
  selected: BookFrame | null;
  busy: boolean;
  turningDisabled?: boolean;
  onSelect: (selection: BookFrame | null) => void;
  onChange: (next: VersionInput) => void;
  onRelink?: (photo: Photo) => Promise<void>;
  onPhotoPointerDown?: (event: PointerEvent, selection: BookFrame) => void;
  onFrameContextMenu: (event: BookMenuEvent, frame: BookFrame) => void;
  onPageContextMenu: (event: BookMenuEvent, pageId: string, addText: () => void) => void;
  zoom?: number;
  onZoomChange: (zoom: number) => void;
  onGestureStart?: () => void;
  onGestureEnd?: () => void;
}
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function BookSpreadStage({
  draft,
  photos,
  start,
  selected,
  busy,
  turningDisabled = false,
  onSelect,
  onChange,
  onRelink,
  onPhotoPointerDown,
  onFrameContextMenu,
  onPageContextMenu,
  zoom = 1,
  onZoomChange,
  onGestureStart,
  onGestureEnd,
}: BookSpreadStageProps) {
  const stage = useRef<HTMLElement>(null);
  const cropOriginal = useRef<VersionInput | null>(null);
  useEffect(() => () => onGestureEnd?.(), []);
  const [tool, setTool] = useState<'layout' | 'pendingLayout' | 'text' | 'crop' | null>(null);
  const [layout, setLayout] = useState<SpreadLayout>('auto');
  const visible =
    draft.pages[start]?.role || !draft.pages[start + 1] || draft.pages[start + 1]?.role
      ? [start]
      : [start, start + 1];
  useEffect(() => {
    cropOriginal.current = null;
    onGestureEnd?.();
    setTool((current) => (current === 'layout' ? current : null));
    setLayout('auto');
    if (selected && !visible.includes(selected.page)) onSelect(null);
  }, [start]);
  useEffect(() => {
    if (tool !== 'pendingLayout') return;
    // Keep the frame under the pointer for a second press to start cropping.
    const timer = window.setTimeout(() => setTool('layout'), 220);
    const cancel = () => setTool(null);
    window.addEventListener('pointerdown', cancel, true);
    window.addEventListener('keydown', cancel, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', cancel, true);
      window.removeEventListener('keydown', cancel, true);
    };
  }, [tool]);
  useEffect(() => {
    if (!selected && cropOriginal.current) {
      cropOriginal.current = null;
      onGestureEnd?.();
      setTool(null);
    }
  }, [selected?.page, selected?.item]);
  useLayoutEffect(() => {
    const canvas = stage.current?.querySelector<HTMLElement>('.spread-stage-canvas');
    const photo = canvas?.querySelector<HTMLElement>('.book-photo-selected');
    if (!canvas || !photo) return;
    const outer = canvas.getBoundingClientRect(), inner = photo.getBoundingClientRect();
    if (inner.left < outer.left + 6) canvas.scrollLeft += inner.left - outer.left - 6;
    else if (inner.right > outer.right - 6) canvas.scrollLeft += inner.right - outer.right + 6;
    if (inner.top < outer.top + 6) canvas.scrollTop += inner.top - outer.top - 6;
    else if (inner.bottom > outer.bottom - 6) canvas.scrollTop += inner.bottom - outer.bottom + 6;
  }, [start, selected?.page, selected?.item, zoom]);
  const pageTurn = useBookPageTurn({ pageKey: visible.map((index) => draft.pages[index].id).join(':'), position: start, disabled: busy || turningDisabled });
  const frame = selected && visible.includes(selected.page) ? selected : null;
  const item = frame ? draft.pages[frame.page]?.items[frame.item] : undefined;
  const current =
    tool === 'crop' && frame
      ? {
          ...draft,
          pages: draft.pages.map((page, index) =>
            index === frame.page
              ? {
                  ...page,
                  items: page.items.map((entry, index) =>
                    index === frame.item ? { ...entry, fit: 'cover' as const } : entry,
                  ),
                }
              : page,
          ),
        }
      : draft;
  const text = useSpreadText({
    draft,
    start,
    stage,
    onChange,
    onSelectPhoto: () => onSelect(null),
    onGestureEnd,
  });
  useEffect(() => {
    if (turningDisabled || !selected) return;
    if (text.selection) text.done();
    text.setTargetPage(selected.page);
    if (tool === 'text') setTool(null);
  }, [selected?.page, selected?.item, turningDisabled]);
  const textChoices = visible
    .flatMap((page) =>
      textEntries(
        text.displayPage(draft.pages[page], page),
        text.selection?.page === page ? text.selection.id : undefined,
      ).map((entry) => ({
        selection: { page, id: entry.id },
        label: Array.from(entry.text.trim().replace(/\s+/g, ' ')).slice(0, 16).join(''),
      })),
    )
    .map((entry, index) => ({
      ...entry,
      value: String(index),
      label: entry.label || t(`文字 ${index + 1}`, `Text ${index + 1}`),
    }));
  function selectText(page: number, id: string) {
    if (tool === 'crop') finishCrop();
    text.select({ page, id });
    setTool('text');
  }
  function addText(at?: { page: number; x: number; y: number }) {
    if (tool === 'crop') finishCrop();
    text.add(at);
    setTool('text');
  }
  function pageMenu(event: BookMenuEvent, page: number, paper: HTMLElement) {
    const bounds = paper.getBoundingClientRect();
    const position = 'clientX' in event
      ? { x: ((event.clientX - bounds.left) / bounds.width) * 100, y: ((event.clientY - bounds.top) / bounds.height) * 100 }
      : { x: 12, y: 12 };
    onPageContextMenu(event, draft.pages[page].id, () => addText({ page, ...position }));
  }
  const margins = visible.flatMap((index) =>
    draft.pages[index].items.flatMap((item) => [
      item.x,
      item.y,
      100 - item.x - item.width,
      100 - item.y - item.height,
    ]),
  );
  const whitespace = margins.length ? clamp(Math.round(Math.min(...margins)), 0, 24) : 7;
  function changeItem(patch: Partial<BookItem>) {
    if (!frame) return;
    onChange({
      ...draft,
      pages: draft.pages.map((page, pageIndex) =>
        pageIndex === frame.page
          ? {
              ...page,
              items: page.items.map((entry, itemIndex) =>
                itemIndex === frame.item ? { ...entry, ...patch } : entry,
              ),
            }
          : page,
      ),
    });
  }
  function finishCrop(cancel = false) {
    if (cancel && cropOriginal.current) onChange(cropOriginal.current);
    cropOriginal.current = null;
    onGestureEnd?.();
    setTool(null);
  }
  function beginCrop() {
    if (!item || tool === 'crop') return;
    cropOriginal.current = structuredClone(draft);
    onGestureStart?.();
    setTool('crop');
  }
  function photoPointer(event: PointerEvent, page: number) {
    if (event.button !== 0 || event.ctrlKey) return;
    const node = (event.target as HTMLElement).closest<HTMLElement>('[data-book-drop-item]');
    if (!node || busy) return;
    const target = {
      page: draft.pages[page]?.motif === 'continuation' ? page - 1 : page,
      item: Number(node.dataset.bookDropItem),
    };
    if (tool === 'crop' && frame && (frame.page !== target.page || frame.item !== target.item)) {
      finishCrop();
      onSelect(target);
      return;
    }
    text.done();
    text.setTargetPage(target.page);
    if (tool === 'text') setTool(null);
    onSelect(target);
    if (tool !== 'crop' || !frame || frame.page !== target.page || frame.item !== target.item || !item) {
      onPhotoPointerDown?.(event, target);
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const initial = {
      x: event.clientX,
      y: event.clientY,
      cropX: item.cropX,
      cropY: item.cropY,
    };
    const box = node.getBoundingClientRect();
    const photo = photos.find((photo) => photo.id === item.photoId);
    if (!photo) return;
    const frameWidth = draft.pages[target.page]?.motif === 'panorama' ? box.width * 2 : box.width;
    const scale = Math.max(frameWidth / photo.width, box.height / photo.height) * (item.zoom ?? 1);
    const overflowX = Math.max(0, photo.width * scale - frameWidth),
      overflowY = Math.max(0, photo.height * scale - box.height);
    node.setPointerCapture(event.pointerId);
    const move = (moveEvent: globalThis.PointerEvent) => {
      const cropX =
        overflowX > 0.5
          ? clamp(initial.cropX - ((moveEvent.clientX - initial.x) / overflowX) * 100, 0, 100)
          : 50;
      const cropY =
        overflowY > 0.5
          ? clamp(initial.cropY - ((moveEvent.clientY - initial.y) / overflowY) * 100, 0, 100)
          : 50;
      onChange({
        ...draft,
        pages: draft.pages.map((entry, index) =>
          index === target.page
            ? {
                ...entry,
                items: entry.items.map((photoItem, index) =>
                  index === target.item
                    ? {
                        ...photoItem,
                        fit: 'cover' as const,
                        cropX,
                        cropY,
                      }
                    : photoItem,
                ),
              }
            : entry,
        ),
      });
    };
    const stop = () => {
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerup', stop);
      node.removeEventListener('pointercancel', stop);
    };
    node.addEventListener('pointermove', move);
    node.addEventListener('pointerup', stop);
    node.addEventListener('pointercancel', stop);
  }
  return (
    <BookTextAlignmentProvider draft={draft} visible={visible} stage={stage}>
    <section
      ref={stage}
      className={`spread-stage ${tool === 'layout' || text.selection ? 'spread-stage-panel-open' : ''}`}
      aria-label={t('跨页编辑', 'Spread Editor')}
      data-book-keyboard-editing={tool === 'crop' || !!text.selection || undefined}
      onKeyDown={(event) => {
        if (tool !== 'crop' || !item || (event.target as HTMLElement).closest('input,textarea,select'))
          return;
        const step = event.shiftKey ? 5 : 1;
        const delta = (
          {
            ArrowLeft: [-step, 0],
            ArrowRight: [step, 0],
            ArrowUp: [0, -step],
            ArrowDown: [0, step],
          } as Record<string, number[]>
        )[event.key];
        if (delta) {
          event.preventDefault();
          changeItem({
            fit: 'cover',
            cropX: clamp(item.cropX + delta[0], 0, 100),
            cropY: clamp(item.cropY + delta[1], 0, 100),
          });
        }
      }}
    >
      <div className="spread-stage-canvas">
        <div
          ref={pageTurn}
          className="spread-stage-paper book-page-turn-root book-material"
          tabIndex={0}
          aria-label={t('当前跨页，右键或菜单键打开操作', 'Current spread; open actions with the context menu key')}
          data-binding={draft.template}
          data-view={draft.pages[start]?.role ?? (visible.length === 2 ? 'spread' : 'single')}
          onContextMenu={(event) => {
            const target = event.target as HTMLElement;
            if (target.closest('input,textarea,[contenteditable],[data-book-text]')) return;
            const leaf = target.closest<HTMLElement>('[data-book-drop-page]');
            if (!leaf) return;
            const page = Number(leaf.dataset.bookDropPage);
            const photo = target.closest<HTMLElement>('[data-book-drop-item]');
            if (tool === 'crop') finishCrop();
            if (photo) onFrameContextMenu(event, { page: draft.pages[page].motif === 'continuation' ? page - 1 : page, item: Number(photo.dataset.bookDropItem) });
            else pageMenu(event, page, leaf);
          }}
          onKeyDown={(event) => {
            if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return;
            if ((event.target as HTMLElement).closest('input,textarea,[contenteditable],[data-book-text]')) return;
            const photo = (event.target as HTMLElement).closest<HTMLElement>('[data-book-drop-item]');
            if (tool === 'crop') finishCrop();
            if (photo) {
              const page = Number(photo.dataset.bookDropPage);
              onFrameContextMenu(event, { page: draft.pages[page].motif === 'continuation' ? page - 1 : page, item: Number(photo.dataset.bookDropItem) });
            } else {
              const paper = (event.target as HTMLElement).closest<HTMLElement>('.book-page')
                ?? event.currentTarget.querySelector<HTMLElement>('.book-page')!;
              pageMenu(event, Number(paper.dataset.bookDropPage), paper);
            }
          }}
          onPointerDown={(event) => {
            const page = (event.target as HTMLElement).closest<HTMLElement>('[data-book-drop-page]');
            if (page) photoPointer(event, Number(page.dataset.bookDropPage));
          }}
          onDoubleClick={(event) => {
            if ((event.target as HTMLElement).closest('[data-book-drop-item]')) beginCrop();
          }}
          onClick={(event) => {
            const target = event.target as HTMLElement;
            if (target.closest('.book-photo-target') && tool !== 'crop' && tool !== 'layout') {
              setTool(event.detail ? 'pendingLayout' : 'layout');
            }
            if (target.closest('[data-book-drop-item],[contenteditable],.book-text-move-handle')) return;
            const page = target.closest<HTMLElement>('[data-book-drop-page]');
            if (page) text.setTargetPage(Number(page.dataset.bookDropPage));
            if (tool === 'crop') finishCrop();
            if (text.selection) {
              text.done();
              setTool(null);
            }
            onSelect(null);
          }}
          style={
            {
              '--binding-user-color':bindingFor(draft).color,
              '--spread-ratio': draft.pageWidth / draft.pageHeight,
              '--spread-columns': visible.length,
              '--spread-zoom': zoom,
            } as CSSProperties
          }
        >
          {visible.map((index) => (
            <BookPageView side={pageSide(draft,index)} binding={bindingFor(draft)}
              key={draft.pages[index].id}
              page={text.displayPage(current.pages[index], index)}
              previousPage={current.pages[index - 1]}
              nextPage={current.pages[index + 1]}
              template={draft.template}
              pageWidth={draft.pageWidth}
              pageHeight={draft.pageHeight}
              photos={photos}
              number={index + 1}
              selectedItem={
                frame &&
                (frame.page === index ||
                  (draft.pages[index].motif === 'continuation' && frame.page === index - 1))
                  ? frame.item
                  : undefined
              }
              onSelectItem={
                busy
                  ? undefined
                  : (item) =>
                      onSelect({
                        page: draft.pages[index].motif === 'continuation' ? index - 1 : index,
                        item,
                      })
              }
              cropItem={
                tool === 'crop' &&
                frame &&
                (frame.page === index ||
                  (draft.pages[index].motif === 'continuation' && frame.page === index - 1))
                  ? frame.item
                  : undefined
              }
              selectedText={text.selection?.page === index ? text.selection.id : undefined}
              onSelectText={busy ? undefined : (id) => selectText(index, id)}
              onTextChange={(id, value) => text.text(index, id, value)}
              onTextGeometry={(id, geometry) => text.geometry(index, id, geometry)}
              onTextFocus={onGestureStart}
              onTextBlur={onGestureEnd}
              onRelink={onRelink}
            />
          ))}
        </div>
        {item && tool !== 'crop' && tool !== 'text' && (
          <div
            className="spread-stage-context spread-stage-photo-tools"
            role="toolbar"
            aria-label={t('照片工具', 'Photo Tools')}
          >
            <button type="button" disabled={busy} onClick={beginCrop}>
              <Crop size={15} />
              {t('构图', 'Crop')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                onChange(removeFrame(draft, frame!, photos));
                onSelect(null);
              }}
            >
              <Trash2 size={15} />
              {t('移除', 'Remove')}
            </button>
          </div>
        )}
        {tool === 'crop' && item && (
          <SpreadCropTools item={item} busy={busy} changeItem={changeItem} finishCrop={finishCrop} />
        )}
      </div>
      {tool === 'layout' && (
        <SpreadLayoutPanel
          draft={draft}
          photos={photos}
          start={start}
          visible={visible}
          busy={busy}
          layout={layout}
          whitespace={whitespace}
          setLayout={setLayout}
          onChange={onChange}
          onClose={() => setTool(null)}
          onGestureStart={onGestureStart}
          onGestureEnd={onGestureEnd}
        />
      )}
      {text.selection && tool !== 'layout' && (
        <SpreadTextTools
          textStyle={text.style}
          busy={busy}
          choices={textChoices}
          selected={String(
            textChoices.findIndex(
              (choice) =>
                choice.selection.page === text.selection!.page && choice.selection.id === text.selection!.id,
            ),
          )}
          onSelect={(value) => {
            const selection = textChoices[Number(value)].selection;
            selectText(selection.page, selection.id);
          }}
          changeTextStyle={text.changeStyle}
          onReset={text.reset}
          onDelete={() => {
            text.remove();
            setTool(null);
          }}
          onDone={() => {
            text.done();
            setTool(null);
          }}
        />
      )}
      <BookEditorTools
        busy={busy}
        layoutOpen={tool === 'layout'}
        textOpen={tool === 'text'}
        onAddText={() => addText()}
        onToggleLayout={() => {
          if (tool === 'crop') finishCrop();
          text.done();
          setTool(tool === 'layout' ? null : 'layout');
        }}
        zoom={zoom}
        onZoomChange={onZoomChange}
      />
    </section>
    </BookTextAlignmentProvider>
  );
}
