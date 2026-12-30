import { LayoutPanelTop, Minus, Plus, Type } from 'lucide-react';
import { t } from '../../lib/i18n';
import './book-editor-tools.css';
import { BookColdLight, BookLiquidLens, useBookLiquidLens } from './BookLiquidLens';

interface Props {
  busy: boolean;
  layoutOpen: boolean;
  textOpen: boolean;
  onAddText: () => void;
  onToggleLayout: () => void;
  zoom: number;
  onZoomChange: (zoom: number) => void;
}

export function BookEditorTools({ busy, layoutOpen, textOpen, onAddText, onToggleLayout, zoom, onZoomChange }: Props) {
  const liquid = useBookLiquidLens(textOpen ? 0 : layoutOpen ? 1 : null, 'y');
  return <aside className="book-editor-tools" aria-label={t('画册编辑工具', 'Book Editing Tools')}>
    <BookColdLight />
    <div ref={liquid.trackRef} className="book-editor-tools-main book-liquid-rail" role="toolbar" aria-label={t('编辑', 'Edit')}>
      <BookLiquidLens lensRef={liquid.lensRef} />
      <button type="button" disabled={busy} className={textOpen ? 'active' : ''} aria-pressed={textOpen} aria-label={t('添加文字', 'Add Text')}
        title={t('添加文字', 'Add Text')} onClick={onAddText}>
        <Type size={17} /><span className="book-editor-tool-add" aria-hidden="true">+</span>
      </button>
      <button type="button" disabled={busy} className={layoutOpen ? 'active' : ''} aria-pressed={layoutOpen}
        aria-label={t('版式', 'Layout')} title={t('版式', 'Layout')} onClick={onToggleLayout}>
        <LayoutPanelTop size={17} />
      </button>
    </div>
    <div className="book-editor-tools-zoom" role="group" aria-label={t('画册缩放', 'Book Zoom')}>
      <button type="button" disabled={zoom >= 1.4} aria-label={t('放大画册', 'Zoom In')}
        title={t('放大画册', 'Zoom In')} onClick={() => onZoomChange(Math.min(1.4, Math.round((zoom + .1) * 100) / 100))}>
        <Plus size={14} />
      </button>
      <button type="button" className="book-editor-tools-scale" aria-label={t('重置缩放', 'Reset Zoom')}
        title={t('重置缩放', 'Reset Zoom')} onClick={() => onZoomChange(1)}>{Math.round(zoom * 100)}%</button>
      <button type="button" disabled={zoom <= .6} aria-label={t('缩小画册', 'Zoom Out')}
        title={t('缩小画册', 'Zoom Out')} onClick={() => onZoomChange(Math.max(.6, Math.round((zoom - .1) * 100) / 100))}>
        <Minus size={14} />
      </button>
    </div>
  </aside>;
}
