import { bindingFor, pageSide } from './book-binding';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal, flushSync } from 'react-dom';
import type { VersionInput } from '../../lib/book-types';
import { t } from '../../lib/i18n';
import { BookPageView } from './BookPageView';
import { matchTextAlignment, textInkBounds, type AlignmentRect, type TextAlignmentMatch, type TextAlignmentReference } from './book-text-alignment';

interface TextAlignmentGesture {
  move: (dx: number, dy: number, free: boolean, limits: { x: [number, number]; y: [number, number] }) => { dx: number; dy: number };
  end: () => void;
}
const AlignmentContext = createContext<((element: HTMLElement) => TextAlignmentGesture) | null>(null);
export const useBookTextAlignment = () => useContext(AlignmentContext);
interface Measurement { page: number; width: number; }
interface Feedback { moving: AlignmentRect; matches: TextAlignmentMatch[]; }

export function BookTextAlignmentProvider({ draft, visible, stage, children }: {
  draft: VersionInput;
  visible: number[];
  stage: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const measurements = useRef<HTMLDivElement>(null);
  const active = useRef<TextAlignmentGesture | null>(null);
  const [measurement, setMeasurement] = useState<Measurement | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const neighbours = measurement
    ? [measurement.page - 1, measurement.page + 1].filter((page) => draft.pages[page] && !visible.includes(page))
    : [];
  useEffect(() => {
    active.current?.end();
  }, [visible.join(','), draft.pageWidth, draft.pageHeight]);
  useEffect(() => () => active.current?.end(), []);

  function begin(element: HTMLElement): TextAlignmentGesture {
    active.current?.end();
    const pageElement = element.closest<HTMLElement>('.book-page')!;
    const pageIndex = Number(pageElement.dataset.bookDropPage);
    const paper = pageElement.getBoundingClientRect();
    const ink = textInkBounds(element);
    // Mount only while dragging, before the first sample. The shared page renderer
    // keeps template fonts, wrapping and automatic title sizing exact.
    flushSync(() => setMeasurement({ page: pageIndex, width: parseFloat(getComputedStyle(pageElement).width) }));
    const references: TextAlignmentReference[] = [];
    function collect(page: HTMLElement, index: number, hidden: boolean) {
      const bounds = page.getBoundingClientRect();
      const scaleX = paper.width / bounds.width;
      const scaleY = paper.height / bounds.height;
      function reference(node: HTMLElement, kind: 'text' | 'photo', order: number) {
        if (node === element) return;
        if (kind === 'text' && !node.querySelector('[data-book-text-content]')?.textContent?.trim()) return;
        const rect = kind === 'text' ? textInkBounds(node) : photoBounds(node);
        const projected = index !== pageIndex;
        const projectedRect = {
          left: paper.left + (rect.left - bounds.left) * scaleX,
          top: paper.top + (rect.top - bounds.top) * scaleY,
          width: rect.width * scaleX,
          height: rect.height * scaleY,
        };
        const value = node.querySelector('[data-book-text-content]')?.textContent?.trim().replace(/\s+/g, ' ');
        const name = kind === 'text'
          ? `“${Array.from(value ?? '').slice(0, 16).join('')}${Array.from(value ?? '').length > 16 ? '…' : ''}”`
          : t(`照片 ${order + 1}`, `Photo ${order + 1}`);
        const bookPage = draft.pages[index];
        const designed = !['draft', 'white', 'full', 'pair'].includes(draft.template);
        const pageLabel = bookPage.role === 'cover' ? t('封面', 'Cover') : bookPage.role === 'back' ? t('封底', 'Back Cover') : t(`第 ${designed ? index : index + 1} 页`, `Page ${designed ? index : index + 1}`);
        references.push({
          key: `${index}:${kind}:${kind === 'text' ? node.dataset.bookText : order}`,
          label: `${pageLabel} · ${name}`,
          rect: projected ? projectedRect : rect,
          actual: !hidden && projected ? rect : undefined,
          projected,
        });
      }
      page.querySelectorAll<HTMLElement>(':scope > [data-book-text]').forEach((node, order) => reference(node, 'text', order));
      if (!hidden) page.querySelectorAll<HTMLElement>(':scope > .book-photo').forEach((node, order) => reference(node, 'photo', order));
    }
    stage.current?.querySelectorAll<HTMLElement>('.spread-stage-paper > .book-page').forEach((page) => {
      collect(page, Number(page.dataset.bookDropPage), false);
    });
    measurements.current?.querySelectorAll<HTMLElement>('[data-alignment-page]').forEach((container) => {
      const page = container.querySelector<HTMLElement>('.book-page');
      if (page) collect(page, Number(container.dataset.alignmentPage), true);
    });
    let x: TextAlignmentMatch | undefined;
    let y: TextAlignmentMatch | undefined;
    let ended = false;
    const gesture: TextAlignmentGesture = {
      move(dx, dy, free, limits) {
        if (ended) return { dx, dy };
        const moving = { left: ink.left + dx, top: ink.top + dy, width: ink.width, height: ink.height };
        x = free ? undefined : matchTextAlignment(moving, references, 'x', x);
        y = free ? undefined : matchTextAlignment(moving, references, 'y', y);
        if (x && (dx + x.correction < limits.x[0] || dx + x.correction > limits.x[1])) x = undefined;
        if (y && (dy + y.correction < limits.y[0] || dy + y.correction > limits.y[1])) y = undefined;
        const corrected = { dx: dx + (x?.correction ?? 0), dy: dy + (y?.correction ?? 0) };
        setFeedback({ moving: { ...moving, left: ink.left + corrected.dx, top: ink.top + corrected.dy }, matches: [x, y].filter((match): match is TextAlignmentMatch => !!match) });
        return corrected;
      },
      end() {
        if (ended) return;
        ended = true;
        active.current = null;
        setFeedback(null);
        setMeasurement(null);
      },
    };
    active.current = gesture;
    return gesture;
  }
  return (
    <AlignmentContext.Provider value={begin}>
      {children}
      {measurement && <div ref={measurements} className="book-text-measurements" aria-hidden="true" inert>
        {neighbours.map((page) => <div key={draft.pages[page].id} data-alignment-page={page} style={{ width: measurement.width }}>
          <BookPageView side={pageSide(draft,page)} binding={bindingFor(draft)} page={draft.pages[page]} previousPage={draft.pages[page - 1]} nextPage={draft.pages[page + 1]} template={draft.template} pageWidth={draft.pageWidth} pageHeight={draft.pageHeight} photos={[]} number={page + 1} measurement />
        </div>)}
      </div>}
      {feedback && feedback.matches.length > 0 && createPortal(<AlignmentFeedback feedback={feedback} />, document.body)}
    </AlignmentContext.Provider>
  );
}
function AlignmentFeedback({ feedback }: { feedback: Feedback }) {
  const references = [...new Map(feedback.matches.map((match) => [match.reference.key, match.reference])).values()];
  const labels: { left: number; top: number }[] = [];
  function labelPosition(rect: AlignmentRect) {
    const left = Math.max(6, Math.min(window.innerWidth - 230, rect.left));
    let top = Math.max(6, rect.top - 25);
    for (const label of labels) {
      if (Math.abs(left - label.left) < 230 && Math.abs(top - label.top) < 25) top = label.top + 25;
    }
    const position = { left, top };
    labels.push(position);
    return position;
  }
  return <div className="book-text-alignment" aria-hidden="true">
    {references.map((reference) => <div key={reference.key}>
      <div className={`book-text-alignment-reference ${reference.projected ? 'is-projected' : ''}`} style={rectStyle(reference.rect)} />
      {reference.actual && <div className="book-text-alignment-reference" style={rectStyle(reference.actual)} />}
      <span className="book-text-alignment-label" style={labelPosition(reference.rect)}>{reference.label}{reference.projected && <small>{t('对应位置', 'Projected')}</small>}</span>
    </div>)}
    {feedback.matches.map((match) => {
      const moving = feedback.moving, reference = match.reference.rect;
      const vertical = match.axis === 'x';
      const start = vertical ? Math.min(moving.top, reference.top) - 8 : Math.min(moving.left, reference.left) - 8;
      const end = vertical ? Math.max(moving.top + moving.height, reference.top + reference.height) + 8 : Math.max(moving.left + moving.width, reference.left + reference.width) + 8;
      return <div key={match.axis} className={`book-text-alignment-line ${vertical ? 'is-vertical' : 'is-horizontal'}`} style={vertical ? { left: match.coordinate, top: start, height: end - start } : { top: match.coordinate, left: start, width: end - start }} />;
    })}
  </div>;
}
const rectStyle = (rect: AlignmentRect) => ({ left: rect.left, top: rect.top, width: rect.width, height: rect.height });

function photoBounds(element: HTMLElement): AlignmentRect {
  const frame = element.getBoundingClientRect();
  const image = element.querySelector('img');
  if (!image?.naturalWidth || getComputedStyle(image).objectFit !== 'contain') return frame;
  const bounds = image.getBoundingClientRect();
  const scale = Math.min(bounds.width / image.naturalWidth, bounds.height / image.naturalHeight);
  const width = image.naturalWidth * scale, height = image.naturalHeight * scale;
  const position = getComputedStyle(image).objectPosition.split(' ').map(parseFloat);
  const left = Math.max(frame.left, bounds.left + (bounds.width - width) * position[0] / 100);
  const top = Math.max(frame.top, bounds.top + (bounds.height - height) * position[1] / 100);
  const right = Math.min(frame.right, bounds.left + (bounds.width - width) * position[0] / 100 + width);
  const bottom = Math.min(frame.bottom, bounds.top + (bounds.height - height) * position[1] / 100 + height);
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}
