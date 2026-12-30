import { useMemo } from 'react';
import type { BookBinding, VersionInput } from '../../lib/book-types';
import type { Photo } from '../../lib/types';
import { t } from '../../lib/i18n';
import { BookBindingThumbnail } from './BookBindingThumbnail';
import { bindingFor, changeBinding } from './book-binding';
export type BindingTab = 'cover' | 'paper' | 'folio';
const colors = ['#c5c2b9', '#ae9576', '#857369', '#66705b', '#344c43', '#465363', '#acb3b7', '#747879', '#525458', '#20282e'];
const kinds = [['linen', '布面精装', 'Linen'], ['paper', '纸面精装', 'Paper'], ['soft', '软皮平装', 'Softcover'], ['sewn', '裸脊锁线', 'Sewn']] as const;
const styles = [['inset', '嵌图', 'Inset'], ['full', '满版', 'Full'], ['band', '横幅', 'Band'], ['minimal', '素版', 'Text only'], ['offset', '偏置', 'Offset'], ['original', '预设', 'Preset']] as const;
const materials = [['linen', '细亚麻', 'Fine linen'], ['coarse', '粗织布', 'Coarse weave'], ['matte', '哑光', 'Matte'], ['satin', '缎面', 'Satin'], ['gloss', '亮光', 'Gloss'], ['natural', '原纤', 'Natural']] as const;
interface Props {
  draft: VersionInput;
  photos: Photo[];
  binding: BookBinding;
  tab: BindingTab;
  busy: boolean;
  onPatch: (patch: Partial<BookBinding>) => void;
  onText: (role: 'cover' | 'back', field: 'title' | 'caption', value: string) => void;
  onEdit: (role: 'cover' | 'back') => void;
  onPick: (role: 'cover' | 'back') => void;
  onGestureStart: () => void;
  onGestureEnd: () => void;
}
export function BookBindingPanel({ draft, photos, binding, tab, busy, onPatch, onText, onEdit, onPick, onGestureStart, onGestureEnd }: Props) {
  const cover = draft.pages.find((page) => page.role === 'cover') ?? draft.pages[0];
  // Spine text and interior settings do not paint these cover studies.
  const visualBinding = [binding.kind, binding.style, binding.color, binding.material, binding.finish, binding.thread, binding.paperColor].join('|');
  const previewSource = useMemo(() => ({ ...draft, pages: cover ? [cover] : [] }), [cover, draft.template, draft.pageWidth, draft.pageHeight, visualBinding]);
  const kindPreviews = useMemo(() => tab === 'cover' ? kinds.map(([kind]) => {
    const sample = changeBinding(previewSource, { kind }, photos);
    return { sample, binding: bindingFor(sample) };
  }) : [], [previewSource, photos, tab]);
  const stylePreviews = useMemo(() => {
    if (tab !== 'cover') return [];
    const photoId = cover?.role === 'cover' ? cover.items[0]?.photoId : undefined;
    const missing = !!photoId && !photos.some((photo) => photo.id === photoId);
    return styles.map(([style]) => {
      const unavailable = style === 'original' && missing;
      const sample = unavailable ? previewSource : changeBinding(previewSource, { style }, photos);
      return { unavailable, sample, binding: bindingFor(sample) };
    });
  }, [previewSource, photos, tab]);
  const colorField = (field: 'color' | 'thread' | 'paperColor' | 'folioColor', label: string) => <label className="binding-color-field">
    <span>
      {label}
    </span>
    <input
      type="color"
      aria-label={label}
      value={binding[field]}
      disabled={busy}
      onFocus={onGestureStart}
      onBlur={onGestureEnd}
      onChange={(event) => onPatch({ [field]: event.currentTarget.value, ...(field === 'folioColor' && binding.folio === 'preset' ? { folio: 'all' } : {}) })}
    />
  </label>;
  const select = <Key extends keyof BookBinding>(field: Key, label: string, entries: readonly (readonly [
    BookBinding[Key],
    string,
    string
  ])[]) => <fieldset>
      <legend>
        {label}
      </legend>
      <div className="binding-options">
        {entries.map(([value, zh, en]) => <button
          type="button"
          key={String(value)}
          aria-pressed={binding[field] === value}
          disabled={busy}
          onClick={() => onPatch({ [field]: value, ...(['position', 'format'].includes(field) && binding.folio === 'preset' ? { folio: 'all' } : {}) })}
        >
          {t(zh, en)}
        </button>)}
      </div>
    </fieldset>;
  return <div className="binding-panel-content">

    {tab === 'cover' ? <>

      <fieldset>
        <legend>
          {t('装帧形式', 'Binding')}
        </legend>
        <div
          className="binding-kinds"
        >
          {kinds.map(([kind, zh, en], index) => {
            const { sample, binding: sampleBinding } = kindPreviews[index];
            return <button
              type="button"
              key={kind}
              disabled={busy}
              aria-pressed={binding.kind === kind}
              title={t(zh, en)}
              onClick={() => onPatch({ kind })}
            >
              <span className="binding-kind-mini">
                <BookBindingThumbnail
                  page={sample.pages[0]}
                  template={sample.template}
                  pageWidth={sample.pageWidth}
                  pageHeight={sample.pageHeight}
                  photos={photos}
                  binding={sampleBinding}
                  perspective
                />
              </span>
              <span>
                {t(zh, en)}
              </span>
            </button>;
          })}
        </div>
      </fieldset>

      <fieldset>
        <legend>
          {t('封面样式', 'Cover style')}
        </legend>
        <div
          className="binding-styles"
        >
          {styles.map(([style, zh, en], index) => {
            const { sample, unavailable, binding: sampleBinding } = stylePreviews[index];
            return <button
              type="button"
              key={style}
              disabled={busy || unavailable}
              aria-pressed={binding.style === style}
              title={unavailable ? t('照片记录缺失，无法恢复预设', 'Photo record missing; preset unavailable') : t(zh, en)}
              onClick={() => onPatch({ style })}
            >
              <span className="binding-style-mini">
                <BookBindingThumbnail
                  page={sample.pages[0]}
                  template={sample.template}
                  pageWidth={sample.pageWidth}
                  pageHeight={sample.pageHeight}
                  photos={photos}
                  binding={sampleBinding}
                />
              </span>
              <span>
                {t(zh, en)}
              </span>
            </button>;
          })}
        </div>
      </fieldset>

      <fieldset>
        <legend>
          {t('封面颜色', 'Cover color')}
        </legend>
        <div className="binding-swatches">
          {colors.map((color) => <button
            type="button"
            key={color}
            style={{ backgroundColor: color }}
            aria-label={t(`封面颜色 ${color}`, `Cover color ${color}`)}
            aria-pressed={binding.color === color}
            disabled={busy}
            onClick={() => onPatch({ color })}
          />)}
          <label
            className="binding-custom-color"
            title={t('自定义颜色', 'Custom color')}
          >+
            <input
              type="color"
              aria-label={t('自定义封面颜色', 'Custom cover color')}
              disabled={busy}
              value={binding.color}
              onFocus={onGestureStart}
              onBlur={onGestureEnd}
              onChange={(event) => onPatch({ color: event.currentTarget.value })}
            />
          </label>
        </div>
      </fieldset>

      <fieldset>
        <legend>
          {t('材质', 'Material')}
        </legend>
        <div className="binding-materials">
          {materials.filter(([value]) => binding.kind === 'linen' ? value === 'linen' || value === 'coarse' : binding.kind === 'paper' ? ['matte', 'satin', 'gloss'].includes(value) : ['matte', 'natural', 'coarse'].includes(value)).map(([material, zh, en]) => <button
            key={material}
            type="button"
            data-material={material}
            aria-pressed={binding.material === material}
            disabled={busy}
            onClick={() => onPatch({ material })}
          >
            <i aria-hidden="true" />
            <span>
              {t(zh, en)}
            </span>
          </button>)}
        </div>
      </fieldset>

      {select('finish', t('印制工艺', 'Print finish'), [['ink', '油墨', 'Ink'], ['gold', '烫金', 'Gold foil'], ['silver', '烫银', 'Silver foil'], ['blind', '压凹', 'Deboss']])}

      {binding.kind === 'sewn' && colorField('thread', t('缝线', 'Thread'))}

      <label>
        {t('书脊文字', 'Spine text')}
        <input
          value={binding.spine}
          disabled={busy}
          maxLength={200}
          placeholder={draft.pages.find((page) => page.role === 'cover')?.title}
          onFocus={onGestureStart}
          onBlur={onGestureEnd}
          onChange={(event) => onPatch({ spine: event.currentTarget.value })}
        />
      </label>

      {(['cover', 'back'] as const).map((role) => {
        const page = draft.pages.find((page) => page.role === role);
        if (!page)
          return null;
        return <fieldset key={role}>
          <legend>
            {role === 'cover' ? t('正面文字', 'Front text') : t('封底文字', 'Back text')}
          </legend>
          <input
            aria-label={role === 'cover' ? t('封面书名', 'Cover title') : t('封底标题', 'Back title')}
            value={page.title}
            disabled={busy}
            maxLength={200}
            placeholder={t('标题', 'Title')}
            onFocus={onGestureStart}
            onBlur={onGestureEnd}
            onChange={(event) => onText(role, 'title', event.currentTarget.value)}
          />
          <textarea
            aria-label={role === 'cover' ? t('封面副标题', 'Cover subtitle') : t('封底说明', 'Back caption')}
            value={page.caption}
            disabled={busy}
            maxLength={5000}
            rows={2}
            placeholder={t('副标题', 'Caption')}
            onFocus={onGestureStart}
            onBlur={onGestureEnd}
            onChange={(event) => onText(role, 'caption', event.currentTarget.value)}
          />
          <div className="binding-inline-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => onPick(role)}
            >
              {t('更换照片', 'Change photo')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onEdit(role)}
            >
              {t('自由编辑', 'Free edit')}
            </button>
          </div>
        </fieldset>;
      })}

    </> : tab === 'paper' ? <>

      {select('paper', t('纸张', 'Paper'), [['natural', '自然纸', 'Natural'], ['cotton', '棉纸', 'Cotton'], ['matte', '哑光纸', 'Matte'], ['gloss', '亮光纸', 'Gloss'], ['plain', '平滑纸', 'Plain']])}

      <fieldset>
        <legend>
          {t('纸色', 'Paper color')}
        </legend>
        <div className="binding-swatches">
          {['#ffffff', '#f9f7f0', '#f6efd9', '#d6d2c9', '#747879', '#11191a'].map((paperColor) => <button
            type="button"
            key={paperColor}
            style={{ backgroundColor: paperColor }}
            aria-label={t(`纸色 ${paperColor}`, `Paper color ${paperColor}`)}
            aria-pressed={binding.paperColor === paperColor}
            disabled={busy}
            onClick={() => onPatch({ paperColor })}
          />)}
        </div>
      </fieldset>

      {colorField('paperColor', t('自定义纸色', 'Custom paper color'))}

      <fieldset>
        <legend>
          {t('纸面肌理', 'Paper grain')}
          <output>
            {binding.grain}
          </output>
        </legend>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={binding.grain}
          disabled={busy}
          aria-label={t('纸面肌理', 'Paper grain')}
          onPointerDown={onGestureStart}
          onPointerUp={onGestureEnd}
          onPointerCancel={onGestureEnd}
          onChange={(event) => onPatch({ grain: Number(event.currentTarget.value) })}
        />
      </fieldset>

    </> : <>

      {select('folio', t('页码', 'Page numbers'), [['preset', '预设', 'Preset'], ['off', '隐藏', 'Hidden'], ['all', '每页', 'All pages'], ['right', '右页', 'Right pages']])}

      {binding.folio !== 'off' && <>

        {select('position', t('位置', 'Position'), [['outer', '外侧', 'Outer'], ['center', '居中', 'Center'], ['inner', '内侧', 'Inner'], ['top', '顶部', 'Top']])}

        {select('format', t('样式', 'Format'), [['plain', '1', '1'], ['double', '01', '01'], ['triple', '001', '001'], ['dash', '— 1 —', '— 1 —'], ['bracket', '(1)', '(1)']])}

        {colorField('folioColor', t('页码颜色', 'Number color'))}

        <fieldset>
          <legend>
            {t('字号', 'Size')}
            <output>
              {binding.folioSize.toFixed(1)}
            </output>
          </legend>
          <input
            type="range"
            min={1}
            max={4}
            step={.1}
            value={binding.folioSize}
            disabled={busy}
            aria-label={t('页码字号', 'Page number size')}
            onPointerDown={onGestureStart}
            onPointerUp={onGestureEnd}
            onPointerCancel={onGestureEnd}
            onChange={(event) => onPatch({ folioSize: Number(event.currentTarget.value), ...(binding.folio === 'preset' ? { folio: 'all' } : {}) })}
          />
        </fieldset>

      </>}

    </>}

  </div>;
}
