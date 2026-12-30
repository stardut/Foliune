import { useCallback, useMemo, useRef, type CSSProperties } from 'react';
import type { BookBinding, VersionInput } from '../../lib/book-types';
import type { Photo } from '../../lib/types';
import { t } from '../../lib/i18n';
import { BookPageView } from './BookPageView';
import { bindingInk } from './book-binding';
import { useBindingCamera, type BindingPose, type BookBindingView } from './use-binding-camera';
import './book-binding-model.css';
import './book-binding-finish.css';

export type { BookBindingView } from './use-binding-camera';
const facetCount = 14;
const stitchPositions = [.12, .275, .44, .60, .765, .91];
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export function BookBindingModel({ draft, photos, binding, view, onView, viewRevision = 0 }: {
  draft: VersionInput; photos: Photo[]; binding: BookBinding; view: BookBindingView;
  onView?: (view: BookBindingView) => void; viewRevision?: number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const front = useRef<HTMLDivElement>(null), back = useRef<HTMLDivElement>(null);
  const block = useRef<HTMLDivElement>(null), lettering = useRef<HTMLDivElement>(null);
  const ground = useRef<HTMLDivElement>(null);
  const caps = useRef<(HTMLDivElement | null)[]>([]);
  const reflections = useRef<(HTMLSpanElement | null)[]>([]);
  const edges = useRef<(HTMLDivElement | null)[]>([]);
  const facets = useRef<(HTMLDivElement | null)[]>([]);
  const geometry = useMemo(() => {
    const width = 1000, height = width * draft.pageHeight / draft.pageWidth;
    const board = binding.kind === 'soft' ? 1.8 : binding.kind === 'sewn' ? 4 : binding.kind === 'paper' ? 11 : 14;
    const paper = clamp(30 + draft.pages.length * (binding.kind === 'soft' ? .26 : .60), binding.kind === 'soft' ? 34 : 42, binding.kind === 'soft' ? 72 : 110) * (binding.kind === 'linen' || binding.kind === 'paper' ? 1.35 : 1);
    const depth = paper + board * 2;
    const radius = depth / 2;
    const rise = depth * (binding.kind === 'soft' ? .10 : binding.kind === 'sewn' ? .14 : .17);
    let spine = 0;
    const curve = Array.from({ length: facetCount }, (_, index) => {
      const from = index / facetCount * Math.PI, to = (index + 1) / facetCount * Math.PI;
      const theta = (from + to) / 2;
      const length = Math.hypot(rise * (Math.sin(to) - Math.sin(from)), radius * (Math.cos(to) - Math.cos(from)));
      const along = spine + length / 2; spine += length;
      return { x: -rise * Math.sin(theta), z: radius * Math.cos(theta), angle: Math.atan2(radius * Math.sin(theta), rise * Math.cos(theta)), length, along };
    });
    return { width, height, board, paper, depth, radius, rise, spine, curve, inset: binding.kind === 'soft' ? 3 : 9 };
  }, [draft.pageWidth, draft.pageHeight, draft.pages.length, binding.kind]);
  const cover = draft.pages.find((page) => page.role === 'cover') ?? draft.pages[0];
  const rear = draft.pages.find((page) => page.role === 'back') ?? draft.pages[draft.pages.length - 1];
  const referencePages = !draft.pages.some((page) => page.role === 'cover') || !draft.pages.some((page) => page.role === 'back');
  const paint = useCallback((pose: BindingPose, width: number, height: number) => {
    if (!world.current || !front.current || !back.current || !block.current || !lettering.current || !ground.current) return;
    const g = geometry, open = pose.open;
    const extent = g.width + open * (g.width + g.spine) + g.rise * (1 - open);
    const fit = Math.min(width / (extent * (1.18 - open * .10)), height / (g.height + g.depth * .7));
    const scale = fit * pose.zoom;
    const camera = `rotateX(${pose.x}deg) rotateY(${pose.y}deg) rotateZ(${pose.z}deg) scale3d(${scale},${scale},${scale}) translateX(${-g.width * (1 - open) / 2}px)`;
    world.current.style.transform = camera;
    front.current.style.transform = `translate3d(${open * g.spine / 2}px,0,${(1 - open) * g.radius}px)`;
    back.current.style.transform = `translate3d(${-g.width - open * g.spine / 2}px,0,${-(1 - open) * g.radius}px) rotateY(${-180 * (1 - open)}deg)`;
    block.current.style.transform = `translateZ(${-open * (g.depth + 12)}px) scaleZ(${1 - open * .98})`;
    block.current.style.opacity = String(1 - open);
    lettering.current.style.transform = `translate3d(${-(1 - open) * (g.rise + .8)}px,0,.8px) rotateY(${-90 * (1 - open)}deg)`;
    const radians = pose.y * Math.PI / 180;
    facets.current.forEach((node, index) => {
      if (!node) return;
      const part = g.curve[index];
      const x = (1 - open) * part.x + open * (g.spine / 2 - part.along);
      node.style.transform = `translate3d(${x}px,0,${(1 - open) * part.z}px) rotateY(${-part.angle * 180 / Math.PI * (1 - open)}deg) translateX(-50%)`;
      node.style.setProperty('--facet-shade', String(.08 + .34 * (1 - Math.max(0, Math.cos(part.angle * (1 - open) - radians - .5)))));
    });
    caps.current.forEach((node) => { if (node) node.style.opacity = String(1 - open); });
    const lightX = clamp(Math.sin(radians) * 28, -34, 34);
    reflections.current.forEach((node) => {
      if (!node) return;
      node.style.transform = `translateX(${lightX}%)`;
      node.style.opacity = String(binding.material === 'gloss' ? .23 : binding.material === 'satin' ? .12 : .055);
    });
    edges.current.forEach((node, index) => {
      if (!node) return;
      const normal = index === 0 ? Math.sin(radians) : Math.sin(pose.x * Math.PI / 180) * (index === 1 ? -1 : 1);
      node.style.setProperty('--edge-shade', String(.22 + .32 * (1 - normal)));
    });
    ground.current.style.transform = `${camera} translate3d(${-open * (g.width + g.spine / 2) - g.depth * .14}px,${g.depth * .28}px,${-g.depth * .68}px) scaleX(${1 + open * (1 + g.spine / g.width)})`;
    ground.current.style.opacity = String(.85 + .15 * Math.abs(Math.sin(pose.x * Math.PI / 180)));
  }, [geometry, binding.material]);
  useBindingCamera(host, view, paint, onView, viewRevision);
  const g = geometry;
  const variables = {
    '--model-width': `${g.width}px`, '--model-height': `${g.height}px`, '--model-depth': `${g.depth}px`,
    '--model-spine-rise': `${g.rise}px`, '--model-board': `${g.board}px`, '--model-paper-depth': `${g.paper}px`, '--model-inset': `${g.inset}px`,
    '--binding-color': binding.color, '--binding-thread': binding.thread, '--binding-paper': binding.paperColor, '--binding-ink': bindingInk(binding),
  } as CSSProperties;
  return <div ref={host} className="binding-model" style={variables}
    data-binding-kind={binding.kind} data-binding-material={binding.material} data-binding-finish={binding.finish}
    tabIndex={0} role="group"
    aria-label={t('画册装帧模型', 'Book binding model')}
    aria-description={referencePages ? t('此版本没有独立封壳，模型以既有首末页作装帧参考。', 'This version has no separate cover; the model uses its existing first and last pages as a binding reference.') : t('拖动旋转，滚轮缩放；方向键旋转，F正面、B背面、O展开、0复位。', 'Drag to rotate, scroll to zoom. Arrow keys rotate, F front, B back, O open, 0 reset.')}>
    {cover && rear ? <>
      <div className="binding-model-scene">
        <div ref={ground} className="binding-model-ground" aria-hidden="true" />
        <div ref={world} className="binding-model-world">
          <div ref={block} className="binding-model-block" aria-hidden="true">
            <div className="binding-model-leaf binding-model-leaf-front" />
            <div className="binding-model-leaf binding-model-leaf-back" />
            <div ref={(node) => { edges.current[0] = node; }} className="binding-model-page-edge binding-model-edge-fore" />
            <div ref={(node) => { edges.current[1] = node; }} className="binding-model-page-edge binding-model-edge-head" />
            <div ref={(node) => { edges.current[2] = node; }} className="binding-model-page-edge binding-model-edge-tail" />
          </div>
          <div ref={front} className="binding-model-board binding-model-front">
            <div className="binding-model-artwork">
              <BookPageView page={cover} nextPage={draft.pages[1]} pageWidth={draft.pageWidth} pageHeight={draft.pageHeight}
                template={draft.template} photos={photos} number={1} binding={binding} />
              <span ref={(node) => { reflections.current[0] = node; }} className="binding-model-reflection" aria-hidden="true" />
              <span className="binding-model-hinge" aria-hidden="true" />
            </div>
            <div className="binding-model-lining" aria-hidden="true" />
            <div className="binding-model-board-edge binding-model-board-top" aria-hidden="true" />
            <div className="binding-model-board-edge binding-model-board-bottom" aria-hidden="true" />
            <div className="binding-model-board-edge binding-model-board-fore" aria-hidden="true" />
          </div>
          <div ref={back} className="binding-model-board binding-model-back">
            <div className="binding-model-artwork">
              <BookPageView page={rear} previousPage={draft.pages[draft.pages.length - 2]} pageWidth={draft.pageWidth} pageHeight={draft.pageHeight}
                template={draft.template} photos={photos} number={draft.pages.length} binding={binding} />
              <span ref={(node) => { reflections.current[1] = node; }} className="binding-model-reflection" aria-hidden="true" />
              <span className="binding-model-hinge" aria-hidden="true" />
            </div>
            <div className="binding-model-lining" aria-hidden="true" />
            <div className="binding-model-board-edge binding-model-board-top" aria-hidden="true" />
            <div className="binding-model-board-edge binding-model-board-bottom" aria-hidden="true" />
            <div className="binding-model-board-edge binding-model-board-fore" aria-hidden="true" />
          </div>
          <div className="binding-model-spine-cap binding-model-spine-cap-head" ref={(node) => { caps.current[0] = node; }} aria-hidden="true" />
          <div className="binding-model-spine-cap binding-model-spine-cap-tail" ref={(node) => { caps.current[1] = node; }} aria-hidden="true" />
          <div className="binding-model-spine" aria-hidden="true">
            {Array.from({ length: facetCount }, (_, index) => <div key={index} ref={(node) => { facets.current[index] = node; }}
              className="binding-model-spine-facet" style={{ width: `${g.curve[index].length + .9}px` }}>
              {binding.kind === 'sewn' && stitchPositions.map((position) => <i key={position} className="binding-model-stitch" style={{ top: `${position * 100}%` }} />)}
            </div>)}
          </div>
          <div ref={lettering} className="binding-model-spine-lettering" style={{ width: `${g.spine * .65}px`, marginLeft: `${-g.spine * .325}px` }}>
            <span>{binding.spine || cover.title}</span>
          </div>
        </div>
      </div>
    </> : <div className="binding-model-empty" role="status">{t('画册还没有封面与封底', 'This book has no front and back covers')}</div>}
  </div>;
}
