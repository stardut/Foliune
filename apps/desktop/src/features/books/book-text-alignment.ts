export interface AlignmentRect {
  left: number;
  top: number;
  width: number;
  height: number;
}
export interface TextAlignmentReference {
  key: string;
  label: string;
  rect: AlignmentRect;
  actual?: AlignmentRect;
  projected: boolean;
}
export interface TextAlignmentMatch {
  axis: 'x' | 'y';
  coordinate: number;
  correction: number;
  anchor: number;
  reference: TextAlignmentReference;
}
export function textInkBounds(element: HTMLElement): DOMRect {
  const content = element.querySelector<HTMLElement>('[data-book-text-content]');
  if (!content?.textContent) return element.getBoundingClientRect();
  const range = document.createRange();
  range.selectNodeContents(content);
  return range.getBoundingClientRect();
}
const anchors = (rect: AlignmentRect, axis: 'x' | 'y') => {
  const start = axis === 'x' ? rect.left : rect.top;
  const size = axis === 'x' ? rect.width : rect.height;
  return [start, start + size / 2, start + size];
};
// Distances stay in screen pixels so the gesture feels the same at every zoom.
export function matchTextAlignment(
  moving: AlignmentRect,
  references: TextAlignmentReference[],
  axis: 'x' | 'y',
  previous?: TextAlignmentMatch,
): TextAlignmentMatch | undefined {
  const source = anchors(moving, axis);
  if (previous) {
    const correction = previous.coordinate - source[previous.anchor];
    if (Math.abs(correction) <= 10) return { ...previous, correction };
  }
  let best: TextAlignmentMatch | undefined;
  for (const reference of references) {
    for (const coordinate of anchors(reference.rect, axis)) {
      source.forEach((value, anchor) => {
        const correction = coordinate - value;
        if (Math.abs(correction) <= 6 && (!best || Math.abs(correction) < Math.abs(best.correction)))
          best = { axis, coordinate, correction, anchor, reference };
      });
    }
  }
  return best;
}
