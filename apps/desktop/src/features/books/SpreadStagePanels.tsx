import type { CSSProperties } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Check,
  Crop,
  FlipHorizontal2,
  Minus,
  Plus,
  RotateCcw,
  X,
  Shuffle,
  Trash2,
} from 'lucide-react';
import {
  bookFontOptions,
  bookFontFamilies,
  type BookCaptionStyle,
  type BookItem,
  type VersionInput,
} from '../../lib/book-types';
import type { Photo } from '../../lib/types';
import { t } from '../../lib/i18n';
import { DropdownSelect } from '../../components/DropdownSelect';
import { BookColdLight } from './BookLiquidLens';
import {
  setSpreadLayout,
  cycleSpreadLayout,
  setSpreadWhitespace,
  mirrorSpread,
  spreadLayouts,
  type SpreadLayout,
} from './book-spreads';
import './spread-text-tools.css';
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function SpreadCropTools({
  item,
  busy,
  changeItem,
  finishCrop,
}: {
  item: BookItem;
  busy: boolean;
  changeItem: (patch: Partial<BookItem>) => void;
  finishCrop: (cancel?: boolean) => void;
}) {
  return (
    <div
      className="spread-stage-context spread-stage-crop-tools"
      role="toolbar"
      aria-label={t('构图工具', 'Crop Tools')}
    >
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          changeItem({
            fit: 'contain',
            cropX: 50,
            cropY: 50,
            zoom: 1,
          });
          finishCrop();
        }}
      >
        <Crop size={15} />
        {t('适应', 'Fit')}
      </button>
      <button
        type="button"
        disabled={busy}
        aria-label={t('缩小照片', 'Zoom Photo Out')}
        onClick={() =>
          changeItem({
            fit: 'cover',
            zoom: clamp((item.zoom ?? 1) - 0.1, 1, 3),
          })
        }
      >
        <Minus size={15} />
      </button>
      <input
        aria-label={t('照片缩放', 'Photo Zoom')}
        type="range"
        min={1}
        max={3}
        step={0.01}
        value={item.zoom ?? 1}
        disabled={busy}
        onChange={(event) =>
          changeItem({
            fit: 'cover',
            zoom: Number(event.target.value),
          })
        }
      />
      <button
        type="button"
        disabled={busy}
        aria-label={t('放大照片', 'Zoom Photo In')}
        onClick={() =>
          changeItem({
            fit: 'cover',
            zoom: clamp((item.zoom ?? 1) + 0.1, 1, 3),
          })
        }
      >
        <Plus size={15} />
      </button>
      <button
        type="button"
        disabled={busy}
        aria-label={t('重置构图', 'Reset Crop')}
        onClick={() => changeItem({ cropX: 50, cropY: 50, zoom: 1 })}
      >
        <RotateCcw size={15} />
      </button>
      <button
        type="button"
        aria-label={t('取消构图修改', 'Cancel Crop Changes')}
        onClick={() => finishCrop(true)}
      >
        <X size={15} />
      </button>
      <button type="button" className="spread-stage-done" onClick={() => finishCrop()}>
        <Check size={13} />
        {t('完成', 'Done')}
      </button>
    </div>
  );
}

export function SpreadTextTools({
  textStyle,
  busy,
  choices,
  selected,
  onSelect,
  changeTextStyle,
  onReset,
  onDelete,
  onDone,
}: {
  textStyle: BookCaptionStyle;
  busy: boolean;
  choices: { value: string; label: string }[];
  selected: string;
  onSelect: (value: string) => void;
  changeTextStyle: (patch: Partial<BookCaptionStyle>) => void;
  onReset: () => void;
  onDelete: () => void;
  onDone: () => void;
}) {
  const sizes = [...new Set([1.5, 2, 2.5, 3, 4, 5, 6.5, 8, 10, 15, 20, 30, 40, 50, textStyle.size])].sort((a, b) => a - b);
  const sizeIndex = sizes.indexOf(textStyle.size);
  const sample = choices.find((choice) => choice.value === selected)?.label || t('十月，新疆', 'October, Xinjiang');
  const colors = [
    { value: '#20211f', label: t('墨黑', 'Ink') },
    { value: '#f8f2e6', label: t('纸白', 'Paper') },
    { value: '#8f949a', label: t('银灰', 'Silver') },
    { value: '#986c51', label: t('陶棕', 'Clay') },
    { value: '#577278', label: t('灰蓝', 'Slate') },
    { value: '#946068', label: t('玫瑰灰', 'Rose') },
  ];
  return (
    <aside
      className="spread-stage-side-panel spread-stage-text-panel"
      aria-label={t('文字格式', 'Text Format')}
    >
      <BookColdLight />
      <div className="spread-stage-panel-scroll">
        <header>
          <h3>{t('文字', 'Text')}</h3>
          <button type="button" onClick={onDone}>
            <Check size={14} />
            {t('完成', 'Done')}
          </button>
        </header>
        <DropdownSelect
          field
          label={t('选中文字', 'Selected Text')}
          value={selected}
          disabled={busy}
          onChange={onSelect}
          options={choices}
        />
        <div className="book-text-font-field">
          <DropdownSelect
            field
            label={t('字体', 'Font')}
            value={textStyle.font}
            disabled={busy}
            onChange={(font) => changeTextStyle({ font })}
            options={bookFontOptions}
          />
          <div className="book-text-font-previews" role="group" aria-label={t('字体预览', 'Font Previews')}>
            {(['serif', 'kai', 'sans', 'mincho'] as const).map((font) => <button
              key={font}
              type="button"
              disabled={busy}
              aria-label={bookFontOptions.find((option) => option.value === font)!.label}
              aria-pressed={textStyle.font === font}
              className={textStyle.font === font ? 'active' : ''}
              onClick={() => changeTextStyle({ font })}
            >
              <span className="book-text-font-sample" style={{ fontFamily: bookFontFamilies[font] }}>{sample}</span>
              <span className="book-text-font-name">{textStyle.font === font && <Check size={12} aria-hidden="true" />}{bookFontOptions.find((option) => option.value === font)!.label}</span>
            </button>)}
          </div>
        </div>
        <div className="book-text-size-field">
          <span>{t('字号', 'Font Size')}</span>
          <div className="book-text-size-control">
            <button type="button" disabled={busy || sizeIndex === 0} aria-label={t('减小字号', 'Decrease Font Size')} onClick={() => changeTextStyle({ size: sizes[sizeIndex - 1] })}><Minus size={14} /></button>
            <DropdownSelect
              label={t('字号', 'Font Size')}
              value={textStyle.size}
              disabled={busy}
              onChange={(size) => changeTextStyle({ size })}
              options={sizes.map((size) => ({ value: size, label: String(Math.round(size * 4.3)) }))}
            />
            <button type="button" disabled={busy || sizeIndex === sizes.length - 1} aria-label={t('增大字号', 'Increase Font Size')} onClick={() => changeTextStyle({ size: sizes[sizeIndex + 1] })}><Plus size={14} /></button>
          </div>
        </div>
        <div className="book-text-align-tools" role="group" aria-label={t('对齐', 'Alignment')}>
          {(
            [
              ['left', AlignLeft],
              ['center', AlignCenter],
              ['right', AlignRight],
            ] as const
          ).map(([align, Icon]) => (
            <button
              key={align}
              type="button"
              disabled={busy}
              aria-label={t({ left: '左对齐', center: '居中', right: '右对齐' }[align], `${align} align`)}
              aria-pressed={textStyle.align === align}
              className={textStyle.align === align ? 'active' : ''}
              onClick={() => changeTextStyle({ align })}
            >
              <Icon size={16} />
            </button>
          ))}
        </div>
        <div className="book-text-color-field">
          <span>{t('颜色', 'Color')}</span>
          <div className="book-text-swatches" role="group" aria-label={t('文字颜色', 'Text Color')}>
            {colors.map(({ value, label }) => <button key={value} type="button" className="book-text-color-swatch" disabled={busy} style={{ backgroundColor: value }} aria-label={label} title={label} aria-pressed={textStyle.color.toLowerCase() === value} onClick={() => changeTextStyle({ color: value })} />)}
            <label className="book-text-custom-color" title={t('自定义颜色', 'Custom Color')}>
              <input type="color" aria-label={t('自定义文字颜色', 'Custom Text Color')} value={textStyle.color} disabled={busy} onChange={(event) => changeTextStyle({ color: event.target.value })} />
            </label>
          </div>
        </div>
        <div className="book-text-panel-actions">
          <button type="button" disabled={busy} onClick={onReset}>
            <RotateCcw size={14} />
            {t('重置样式', 'Reset Style')}
          </button>
          <button type="button" disabled={busy} onClick={onDelete}>
            <Trash2 size={14} />
            {t('删除文字', 'Delete Text')}
          </button>
        </div>
      </div>
    </aside>
  );
}

export function SpreadLayoutPanel({
  draft,
  photos,
  start,
  visible,
  busy,
  layout,
  whitespace,
  setLayout,
  onChange,
  onClose,
  onGestureStart,
  onGestureEnd,
}: {
  draft: VersionInput;
  photos: Photo[];
  start: number;
  visible: number[];
  busy: boolean;
  layout: SpreadLayout;
  whitespace: number;
  setLayout: (layout: SpreadLayout) => void;
  onChange: (draft: VersionInput) => void;
  onClose: () => void;
  onGestureStart?: () => void;
  onGestureEnd?: () => void;
}) {
  const layouts = spreadLayouts(draft, start);
  return (
    <aside className="spread-stage-layout-panel" aria-label={t('跨页版式', 'Spread Layout')}>
      <BookColdLight />
      <div className="spread-stage-panel-scroll">
        <header>
          <h3>{t('跨页版式', 'Spread Layout')}</h3>
          <button
            type="button"
            aria-label={t('关闭版式', 'Close Layouts')}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </header>
        <button
          type="button"
          className="spread-stage-panel-action"
          disabled={busy || !visible.some((index) => draft.pages[index].items.length)}
          onClick={() => onChange(cycleSpreadLayout(draft, start, photos))}
        >
          <Shuffle size={15} />
          {t('换个排法', 'Rearrange')}
        </button>
        <div className="spread-stage-layout-grid">
          {layouts.map((choice) => {
            const next = setSpreadLayout(draft, start, choice.value, photos);
            return (
              <button
                type="button"
                key={choice.value}
                className={layout === choice.value ? 'active' : ''}
                aria-pressed={layout === choice.value}
                disabled={busy}
                onClick={() => {
                  setLayout(choice.value);
                  onChange(next);
                }}
              >
                <span className="spread-stage-layout-mini" aria-hidden="true">
                  {visible.map((index) => (
                    <span className="spread-stage-layout-leaf" key={next.pages[index].id}>
                      {(choice.value === 'panorama' ? next.pages[start].items : next.pages[index].items).map((item, itemIndex) => (
                        <span
                          key={itemIndex}
                          className="spread-stage-layout-photo"
                          style={{
                            left: `${item.x}%`,
                            top: `${item.y}%`,
                            width: `${item.width}%`,
                            height: `${item.height}%`,
                          }}
                        />
                      ))}
                    </span>
                  ))}
                </span>
                <span>{choice.label}</span>
              </button>
            );
          })}
        </div>
        <label className="spread-stage-whitespace">
          {t('留白', 'Margins')}
          <input
            type="range"
            style={{ '--range-fill': `${(whitespace / 24) * 100}%` } as CSSProperties}
            min={0}
            max={24}
            step={1}
            value={whitespace}
            disabled={busy || draft.pages[start]?.motif === 'panorama'}
            onPointerDown={onGestureStart}
            onPointerUp={onGestureEnd}
            onPointerCancel={onGestureEnd}
            onKeyDown={(event) => {
              if (!event.repeat && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key))
                onGestureStart?.();
            }}
            onKeyUp={(event) => {
              if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) onGestureEnd?.();
            }}
            onChange={(event) => {
              const value = Number(event.target.value);
              onChange(setSpreadWhitespace(draft, start, value, photos));
            }}
          />
          <output>{whitespace}%</output>
        </label>
        <div className="spread-stage-layout-actions">
          <button
            type="button"
            className="spread-stage-panel-action"
            disabled={busy}
            onClick={() => onChange(mirrorSpread(draft, start))}
          >
            <FlipHorizontal2 size={15} />
            {t('镜像留白', 'Mirror Layout')}
          </button>
          <button
            type="button"
            className="spread-stage-panel-action"
            disabled={busy}
            onClick={() => onChange(setSpreadLayout(draft, start, 'auto', photos))}
          >
            <RotateCcw size={14} />
            {t('恢复默认', 'Reset Layout')}
          </button>
        </div>
      </div>
    </aside>
  );
}
