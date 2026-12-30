import { useLayoutEffect, useState, type RefObject } from 'react';
import type { BookCaptionStyle, BookPage, BookTextBox, VersionInput } from '../../lib/book-types';
import { readBookTextStyle } from './BookText';

export interface BookTextSelection {
  page: number;
  id: string;
}
export const newTextStyle: BookCaptionStyle = { font: 'template', size: 3, align: 'left', color: '#2c2b29' };
export function textEntries(page: BookPage, selected?: string): { id: string; text: string }[] {
  return [
    ...(page.title || selected === 'title' ? [{ id: 'title', text: page.title }] : []),
    ...(page.caption || selected === 'caption' ? [{ id: 'caption', text: page.caption }] : []),
    ...(page.textBoxes ?? []).map(({ id, text }) => ({ id, text })),
  ];
}
export function useSpreadText({
  draft,
  start,
  stage,
  onChange,
  onSelectPhoto,
  onGestureEnd,
}: {
  draft: VersionInput;
  start: number;
  stage: RefObject<HTMLElement | null>;
  onChange: (draft: VersionInput) => void;
  onSelectPhoto: () => void;
  onGestureEnd?: () => void;
}) {
  const [selection, setSelection] = useState<BookTextSelection | null>(null);
  const [targetPage, setTargetPage] = useState(start);
  const [pending, setPending] = useState<{ page: number; box: BookTextBox } | null>(null);
  const [defaults, setDefaults] = useState<BookCaptionStyle>(newTextStyle);
  const page = selection ? draft.pages[selection.page] : undefined;
  const isPending = !!pending && pending.page === selection?.page && pending.box.id === selection?.id;
  const box = isPending ? pending!.box : page?.textBoxes?.find((entry) => entry.id === selection?.id);
  const key = selection?.id === 'title' ? 'titleStyle' : 'captionStyle';
  const saved =
    box?.style ??
    (page && (selection?.id === 'title' || selection?.id === 'caption') ? page[key] : undefined);
  const style = saved ?? defaults;
  useLayoutEffect(() => {
    setSelection(null);
    setPending(null);
    setTargetPage(start);
  }, [start]);
  useLayoutEffect(() => {
    if (!selection) return;
    const current = draft.pages[selection.page];
    if (
      !current ||
      (selection.id !== 'title' &&
        selection.id !== 'caption' &&
        !isPending &&
        !current.textBoxes?.some((entry) => entry.id === selection.id))
    ) {
      setSelection(null);
      return;
    }
    if (saved) return;
    const node = stage.current?.querySelector<HTMLElement>(
      `.book-page[data-book-drop-page="${selection.page}"] [data-book-text="${CSS.escape(selection.id)}"]`,
    );
    if (node) setDefaults(readBookTextStyle(node));
  }, [selection?.page, selection?.id, saved, draft, isPending]);
  function withoutBox(page: BookPage, id: string) {
    const next = { ...page };
    const remaining = (page.textBoxes ?? []).filter((entry) => entry.id !== id);
    if (remaining.length) next.textBoxes = remaining;
    else delete next.textBoxes;
    return next;
  }
  function select(next: BookTextSelection | null) {
    onGestureEnd?.();
    if (
      !isPending &&
      selection &&
      box &&
      !box.text.trim() &&
      (next?.page !== selection.page || next.id !== selection.id)
    )
      updatePage(selection.page, (page) => withoutBox(page, box.id));
    setSelection(next);
    if (!next || next.id !== pending?.box.id || next.page !== pending.page) setPending(null);
    if (next) {
      setTargetPage(next.page);
      onSelectPhoto();
    }
  }
  function updatePage(index: number, change: (page: BookPage) => BookPage) {
    onChange({
      ...draft,
      pages: draft.pages.map((page, pageIndex) => (pageIndex === index ? change(page) : page)),
    });
  }
  function add(at?: { page: number; x: number; y: number }) {
    onGestureEnd?.();
    onSelectPhoto();
    const index = at ? at.page : draft.pages[targetPage] ? targetPage : start;
    const pages = draft.pages;
    const count = pages[index].textBoxes?.length ?? 0;
    const candidates = [
      { x: 12, y: 82 },
      { x: 12, y: 10 },
      { x: 12, y: 42 },
      { x: 38, y: 82 },
      { x: 12, y: 28 },
    ];
    const frames = [
      ...pages[index].items,
      ...(pages[index].textBoxes ?? []).map((box) => ({ ...box, height: 8 })),
    ];
    const score = (position: { x: number; y: number }) =>
      frames.reduce(
        (sum, frame) =>
          sum +
          Math.max(0, Math.min(position.x + 56, frame.x + frame.width) - Math.max(position.x, frame.x)) *
            Math.max(0, Math.min(position.y + 8, frame.y + frame.height) - Math.max(position.y, frame.y)),
        0,
      );
    const position = at
      ? {
          x: Math.max(0, Math.min(97, at.x)),
          y: Math.max(0, Math.min(100 - newTextStyle.size * 1.65 * draft.pageWidth / draft.pageHeight, at.y)),
        }
      : candidates.reduce(
          (best, position) => (score(position) < score(best) ? position : best),
          candidates[count % candidates.length],
        );
    const paper = stage.current?.querySelector<HTMLElement>(`.book-page[data-book-drop-page="${index}"]`);
    const ink = paper ? getComputedStyle(paper).getPropertyValue('--paper-ink').trim() : '';
    const newBox: BookTextBox = {
      id: crypto.randomUUID(),
      text: '',
      ...position,
      width: at ? Math.min(56, 100 - position.x) : 56,
      style: { ...newTextStyle, ...(/^#[a-f\d]{6}$/i.test(ink) ? { color: ink } : {}) },
    };
    setTargetPage(index);
    setPending({ page: index, box: newBox });
    setSelection({ page: index, id: newBox.id });
  }
  function text(index: number, id: string, value: string) {
    if (pending?.page === index && pending.box.id === id) {
      if (!value.trim()) {
        setPending({ ...pending, box: { ...pending.box, text: value } });
        return;
      }
      updatePage(index, (page) => ({
        ...page,
        textBoxes: [...(page.textBoxes ?? []), { ...pending.box, text: value }],
      }));
      setPending(null);
      return;
    }
    updatePage(index, (page) =>
      id === 'title' || id === 'caption'
        ? { ...page, [id]: value }
        : {
            ...page,
            textBoxes: (page.textBoxes ?? []).map((box) => (box.id === id ? { ...box, text: value } : box)),
          },
    );
  }
  function changeStyle(patch: Partial<BookCaptionStyle>) {
    if (!selection) return;
    if (isPending) {
      setPending({ ...pending!, box: { ...pending!.box, style: { ...pending!.box.style, ...patch } } });
      return;
    }
    updatePage(selection.page, (page) =>
      box
        ? {
            ...page,
            textBoxes: (page.textBoxes ?? []).map((entry) =>
              entry.id === selection.id ? { ...entry, style: { ...entry.style, ...patch } } : entry,
            ),
          }
        : { ...page, [key]: { ...style, ...patch } },
    );
  }
  function geometry(index: number, id: string, position: { x: number; y: number; width: number }) {
    if (pending?.page === index && pending.box.id === id) {
      setPending({ ...pending, box: { ...pending.box, ...position } });
      return;
    }
    updatePage(index, (page) =>
      id === 'title' || id === 'caption'
        ? { ...page, [id === 'title' ? 'titleStyle' : 'captionStyle']: { ...style, ...position } }
        : {
            ...page,
            textBoxes: (page.textBoxes ?? []).map((box) => (box.id === id ? { ...box, ...position } : box)),
          },
    );
  }
  function remove() {
    if (!selection) return;
    onGestureEnd?.();
    if (isPending) {
      setPending(null);
      setSelection(null);
      return;
    }
    updatePage(selection.page, (page) => {
      if (selection.id === 'title' || selection.id === 'caption') {
        const next = { ...page, [selection.id]: '' };
        delete next[selection.id === 'title' ? 'titleStyle' : 'captionStyle'];
        return next;
      }
      return withoutBox(page, selection.id);
    });
    setSelection(null);
  }
  function reset() {
    if (!selection) return;
    if (isPending) {
      setPending({
        ...pending!,
        box: { ...pending!.box, style: { ...newTextStyle, color: pending!.box.style.color } },
      });
      return;
    }
    updatePage(selection.page, (page) => {
      if (box)
        return {
          ...page,
          textBoxes: (page.textBoxes ?? []).map((entry) =>
            entry.id === box.id ? { ...entry, style: { ...newTextStyle, color: entry.style.color } } : entry,
          ),
        };
      const next = { ...page };
      delete next[key];
      return next;
    });
  }
  function done() {
    select(null);
  }
  function displayPage(page: BookPage, index: number) {
    return pending?.page === index ? { ...page, textBoxes: [...(page.textBoxes ?? []), pending.box] } : page;
  }
  return {
    displayPage,
    selection,
    style,
    select,
    add,
    text,
    geometry,
    changeStyle,
    remove,
    reset,
    setTargetPage,
    done,
  };
}
