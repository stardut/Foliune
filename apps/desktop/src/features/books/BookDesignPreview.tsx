import { bindingFor, defaultBinding, pageSide } from './book-binding';
import { useMemo, useState, type CSSProperties } from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, WandSparkles } from 'lucide-react';
import { IconButton, Modal } from '../../components/ui';
import { t } from '../../lib/i18n';
import type { BookChapter, VersionInput } from '../../lib/book-types';
import type { Photo } from '../../lib/types';
import { BookPageView } from './BookPageView';
import { allowsBookPageKey, useBookPageTurn } from './use-book-page-turn';
import { defaultOptions, designPresets, generateBook, previewBookCover, type DesignOptions } from './book-design';
import './book-design.css';

export function BookDesignPreview({ pool, photos, title, onApply, onClose, busy, error }: {
  pool: BookChapter[]; photos: Photo[]; title: string; onApply: (input: VersionInput) => void; onClose: () => void; busy: boolean; error: string;
}) {
  const [paper, setPaper] = useState(true);
  const [options, setOptions] = useState<DesignOptions>(defaultOptions);
  const [location, setLocation] = useState<{ kind: 'cover' | 'back' | 'photo'; id?: string }>({ kind: 'cover' });
  const result = useMemo(() => {
    try { return { version: generateBook(pool, photos, title, options), problem: '' }; }
    catch (cause) { return { version: null, problem: cause instanceof Error ? cause.message : String(cause) }; }
  }, [pool, photos, title, options]);
  const version = result.version;
  const swatches = useMemo(() => {
    if (result.problem) return [];
    const byId = new Map(photos.map((photo) => [photo.id, photo]));
    const selected = pool.flatMap((chapter) => chapter.photoIds.map((id) => byId.get(id)!));
    return designPresets.map((preset) => ({ preset, cover: previewBookCover(selected, title, preset.value) }));
  }, [pool, photos, title, result.problem]);
  const spreadCount = version ? (version.pages.length - 2) / 2 + 2 : 0;
  const anchorPage = location.kind === 'photo' ? version?.pages.findIndex((page) => !page.role && page.items.some((item) => item.photoId === location.id)) ?? -1 : -1;
  const current = location.kind === 'back' ? Math.max(0, spreadCount - 1) : anchorPage > 0 ? Math.floor((anchorPage - 1) / 2) + 1 : 0;
  const isCover = current === 0; const isBack = current === spreadCount - 1;
  const first = isCover ? 0 : isBack ? (version?.pages.length || 1) - 1 : 1 + (current - 1) * 2;
  const entries = version?.pages.slice(first, first + (isCover || isBack ? 1 : 2)) || [];
  const pageTurn = useBookPageTurn({ pageKey: `${paper}:${entries.map((page) => page.id).join(':')}`, position: first, disabled: busy });
  const resolvedPreset = designPresets.find((preset) => preset.value === version?.template);
  const count = pool.reduce((sum, chapter) => sum + chapter.photoIds.length, 0);
  function change<Key extends keyof DesignOptions>(key: Key, value: DesignOptions[Key]) {
    setOptions((previous) => ({ ...previous, [key]: value }));
  }
  function move(target: number) {
    if (!version) return;
    target = Math.max(0, Math.min(spreadCount - 1, target));
    if (target === 0) { setLocation({ kind: 'cover' }); return; }
    if (target === spreadCount - 1) { setLocation({ kind: 'back' }); return; }
    const pages = version.pages.slice(1 + (target - 1) * 2, 3 + (target - 1) * 2);
    const photoId = pages[0].items[0]?.photoId ?? pages[1].items[0]?.photoId;
    setLocation({ kind: 'photo', id: photoId });
  }
  const label = isCover ? t('封面', 'Cover') : isBack ? t('封底', 'Back Cover') : `${first} — ${first + 1}`;
  return <Modal title={t('一键成册', 'Design Book')} wide glass onClose={onClose} closeDisabled={busy}>
    <div className="book-design">
      <aside className="book-design-controls">
        <fieldset disabled={busy} className="book-design-presets"><legend>{t('风格', 'Style')}</legend>
          <button type="button" className={`book-design-auto ${options.preset === 'auto' ? 'active' : ''}`} aria-pressed={options.preset === 'auto'} onClick={() => change('preset', 'auto')}>
            <WandSparkles size={15} strokeWidth={1.4} /><span>{t('自动选择', 'Automatic')}</span>{options.preset === 'auto' && resolvedPreset && <small>{resolvedPreset.label}</small>}
          </button>
          <div className="book-design-preset-grid">{swatches.map(({ preset, cover: sample }) => <button key={preset.value} type="button" className={`book-design-preset ${options.preset === preset.value ? 'active' : ''}`} aria-pressed={options.preset === preset.value} onClick={() => change('preset', preset.value)}>
            <span className="book-design-swatch" aria-hidden="true"><BookPageView binding={defaultBinding(preset.value)} page={sample.page} pageWidth={sample.pageWidth} pageHeight={sample.pageHeight} photos={photos} template={preset.value} number={1} thumbnail /></span><span>{preset.label}</span>
          </button>)}</div>
        </fieldset>
        <fieldset disabled={busy} className="book-design-option"><legend>{t('开本', 'Format')}</legend>
          <div className="book-design-segments">{([
            ['auto', t('自动', 'Auto')], ['portrait', t('竖版', 'Portrait')], ['square', t('方形', 'Square')], ['landscape', t('横版', 'Landscape')],
          ] as const).map(([value, text]) => <button key={value} type="button" className={options.format === value ? 'active' : ''} aria-pressed={options.format === value} onClick={() => change('format', value)}>{text}</button>)}</div>
        </fieldset>
        <fieldset disabled={busy} className="book-design-option"><legend>{t('节奏', 'Pacing')}</legend>
          <div className="book-design-segments">{([
            ['airy', t('舒展', 'Airy')], ['normal', t('均衡', 'Balanced')], ['compact', t('紧凑', 'Compact')],
          ] as const).map(([value, text]) => <button key={value} type="button" className={options.density === value ? 'active' : ''} aria-pressed={options.density === value} onClick={() => change('density', value)}>{text}</button>)}</div>
        </fieldset>
        {version?.template === 'bleed' && <p className="book-design-crop-note">{t('满幅采用轻度裁切；横竖差异较大时保留完整画面。', 'Full bleed uses light cropping; very different formats retain the full image.')}</p>}
        <div className="book-design-summary">{t(`${count} 张照片`, `${count} photos`)}<span>{version ? t(`${version.pages.length - 2} 页正文`, `${version.pages.length - 2} interior pages`) : ''}</span></div>
      </aside>
      <section className="book-design-content" aria-label={t('整本预览', 'Full Book Preview')} onKeyDown={(event) => {
        if (busy || !allowsBookPageKey(event)) return;
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); move(current + (event.key === 'ArrowRight' ? 1 : -1) * (event.shiftKey ? 5 : 1)); }
        if (event.key === 'Home' || event.key === 'End') { event.preventDefault(); move(event.key === 'Home' ? 0 : spreadCount - 1); }
      }}>
        <div className="book-design-context"><span>{title}</span><span>{resolvedPreset?.label}{version ? ` · ${version.pageWidth} : ${version.pageHeight}` : ''}</span><div className="segmented book-material-switch" role="group" aria-label={t('预览材质', 'Preview Material')}><button type="button" className={paper ? 'active' : ''} aria-pressed={paper} disabled={busy} onClick={() => setPaper(true)}>{t('纸张', 'Paper')}</button><button type="button" className={!paper ? 'active' : ''} aria-pressed={!paper} disabled={busy} onClick={() => setPaper(false)}>{t('平面', 'Flat')}</button></div></div>
        <div className="book-design-stage" tabIndex={0} aria-label={t('画册预览，使用左右方向键翻页', 'Book preview. Use left and right arrows to turn pages.')}>
          {version ? <div ref={pageTurn} className={`book-design-spread book-page-turn-root${paper ? ' book-material' : ''}`} data-binding={paper ? version.template : undefined} data-view={paper ? isCover ? 'cover' : isBack ? 'back' : 'spread' : undefined} style={{ '--binding-user-color':bindingFor(version).color, '--design-ratio': version.pageWidth / version.pageHeight, '--design-columns': entries.length } as CSSProperties}>
            {entries.map((page, index) => <BookPageView side={pageSide(version!,first+index)} surface={paper} binding={bindingFor(version!)} key={`${index}-${page.role || 'body'}`} page={page} previousPage={version.pages[first + index - 1]} nextPage={version.pages[first + index + 1]} pageWidth={version.pageWidth} pageHeight={version.pageHeight} photos={photos} template={version.template} number={first + index + 1} />)}
          </div> : <p className="book-design-problem" role="alert">{result.problem}</p>}
        </div>
        <nav className="book-design-pagination" aria-label={t('预览翻页', 'Preview Navigation')}>
          <IconButton label={t('向前 10 页（Shift+←）', 'Back 10 pages (Shift+←)')} disabled={!version || current === 0 || busy} onClick={() => move(current - 5)}><ChevronsLeft size={16} /></IconButton>
          <IconButton label={t('上一跨页', 'Previous Spread')} disabled={!version || current === 0 || busy} onClick={() => move(current - 1)}><ChevronLeft size={18} /></IconButton>
          <span role="status" aria-live="polite">{version ? label : '—'}</span>
          <IconButton label={t('下一跨页', 'Next Spread')} disabled={!version || current >= spreadCount - 1 || busy} onClick={() => move(current + 1)}><ChevronRight size={18} /></IconButton>
          <IconButton label={t('向后 10 页（Shift+→）', 'Forward 10 pages (Shift+→)')} disabled={!version || current >= spreadCount - 1 || busy} onClick={() => move(current + 5)}><ChevronsRight size={16} /></IconButton>
        </nav>
      </section>
    </div>
    <footer className="book-design-footer">
      <span className={error ? 'book-design-error' : ''} role={error ? 'alert' : undefined}>{error}</span>
      <button type="button" className="button" onClick={onClose} disabled={busy}>{t('取消', 'Cancel')}</button>
      <button type="button" className="button button-primary" disabled={!version || busy} onClick={() => { if (version) onApply(version); }}>{busy ? t('应用中…', 'Applying…') : t('应用排版', 'Apply Design')}</button>
    </footer>
  </Modal>;
}
