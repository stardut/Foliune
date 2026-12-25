import { t } from '../../lib/i18n';
import { useRef, useState, type PointerEvent } from 'react';
import { MessageSquarePlus, Plus } from 'lucide-react';
import { PLAN_MAX_PARTS, PLAN_MAX_TEXT, PLAN_MAX_TITLE, type PlanPart, type ShootPlanInput } from '../../lib/planning-types';
import type { LibrarySnapshot, Photo } from '../../lib/types';
import { IconButton, Modal } from '../../components/ui';
import { PlanOrder, PlanTextarea } from './PlanFields';
import { PlanPhotos, type PlanPhotoMove } from './PlanPhotos';
import { hasContent, moved, newPart, partName } from './plan-content';
import './plan-board.css';

interface PointerMove { pointerId: number; x: number; y: number; source: string; reference: string; active: boolean; destination: PlanPhotoMove | null }

function reveal(id: string) {
  requestAnimationFrame(() => {
    const input = document.getElementById(`plan-name-${id}`);
    input?.focus({ preventScroll: true });
    input?.scrollIntoView({ block: 'nearest' });
  });
}

export function PlanParts({ value, snapshot, photos, disabled, onChange, onSnapshot, onSourceBusyChange }: { value: ShootPlanInput; snapshot: LibrarySnapshot; photos: Photo[]; onSnapshot: (snapshot: LibrarySnapshot) => void; onSourceBusyChange: (busy: boolean) => void; disabled: boolean; onChange: (value: ShootPlanInput) => void }) {
  const [deleting, setDeleting] = useState<string | null>(null);
  const [descriptions, setDescriptions] = useState<Set<string>>(() => new Set());
  const [drag, setDrag] = useState<PlanPhotoMove | null>(null);
  const pointer = useRef<PointerMove | null>(null);
  const suppressClick = useRef(false);
  const deletingIndex = value.parts.findIndex((part) => part.id === deleting);
  function addPart() {
    if (disabled || value.parts.length >= PLAN_MAX_PARTS) return;
    const part = newPart();
    onChange({ ...value, parts: [...value.parts, part] });
    reveal(part.id);
  }
  function update(part: PlanPart) { onChange({ ...value, parts: value.parts.map((item) => item.id === part.id ? part : item) }); }
  function moveReference(move: PlanPhotoMove) {
    if (disabled) return;
    const source = value.parts.find((part) => part.id === move.source);
    const target = value.parts.find((part) => part.id === move.target);
    const reference = source?.references.find((item) => item.id === move.reference);
    if (!source || !target || !reference || move.before === reference.id) return;
    const targetReferences = target.references.filter((item) => item.id !== reference.id);
    const anchor = move.before ? targetReferences.findIndex((item) => item.id === move.before) : -1;
    targetReferences.splice(anchor < 0 ? targetReferences.length : anchor + (move.after ? 1 : 0), 0, reference);
    onChange({ ...value, parts: value.parts.map((part) => part.id === target.id ? { ...part, references: targetReferences }
      : part.id === source.id ? { ...part, references: part.references.filter((item) => item.id !== reference.id) } : part) });
    requestAnimationFrame(() => {
      const target = document.getElementById(`plan-reference-${reference.id}`);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'nearest' });
    });
  }
  function begin(event: PointerEvent<HTMLElement>) {
    suppressClick.current = false;
    if (disabled || event.button !== 0 || !(event.target instanceof Element)) return;
    const photo = event.target.closest<HTMLElement>('.plan-board-view');
    const group = photo?.closest<HTMLElement>('[data-plan-group]');
    if (!photo || !group) return;
    pointer.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, source: group.dataset.planGroup!, reference: photo.dataset.planReference!, active: false, destination: null };
  }
  function track(event: PointerEvent<HTMLElement>) {
    const current = pointer.current;
    if (!current || current.pointerId !== event.pointerId || disabled) return;
    if (!current.active && Math.hypot(event.clientX - current.x, event.clientY - current.y) < 7) return;
    if (!current.active) event.currentTarget.setPointerCapture(event.pointerId);
    current.active = true;
    event.preventDefault();
    const hit = document.elementFromPoint(event.clientX, event.clientY);
    const group = hit?.closest<HTMLElement>('[data-plan-group]');
    const reference = hit?.closest<HTMLElement>('[data-plan-reference]');
    const bounds = reference?.getBoundingClientRect();
    current.destination = group ? { source: current.source, reference: current.reference, target: group.dataset.planGroup!, before: reference?.dataset.planReference,
      after: !!bounds && event.clientX > bounds.left + bounds.width / 2 } : null;
    setDrag(current.destination ?? { source: current.source, reference: current.reference, target: '' });
    const scroll = event.currentTarget.closest<HTMLElement>('main');
    const scrollBounds = scroll?.getBoundingClientRect();
    if (scroll && scrollBounds && (event.clientY < scrollBounds.top + 60 || event.clientY > scrollBounds.bottom - 60)) scroll.scrollBy({ top: event.clientY < scrollBounds.top + 60 ? -18 : 18 });
  }
  function finish(event: PointerEvent<HTMLElement>, cancelled = false) {
    const current = pointer.current;
    if (!current || current.pointerId !== event.pointerId) return;
    pointer.current = null;
    setDrag(null);
    suppressClick.current = current.active;
    requestAnimationFrame(() => { suppressClick.current = false; });
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (!cancelled && current.active && current.destination) moveReference(current.destination);
  }
  return <section className={`plan-board${drag ? ' is-dragging' : ''}`} aria-label={t('照片分组', 'Photo Groups')}
    onPointerDown={begin} onPointerMove={track} onPointerUp={(event) => finish(event)} onPointerCancel={(event) => finish(event, true)}
    onLostPointerCapture={(event) => { if (pointer.current?.pointerId === event.pointerId) { pointer.current = null; setDrag(null); } }}
    onClickCapture={(event) => { if (suppressClick.current) { event.preventDefault(); event.stopPropagation(); suppressClick.current = false; } }}>
    {!value.parts.length && <div className="plan-board-empty"><button type="button" className="button" disabled={disabled} onClick={addPart}><Plus size={15} />{t('添加第一组照片', 'Add the First Photo Group')}</button></div>}
    {value.parts.map((part, index) => <section className={`plan-board-group${drag?.target === part.id && !drag.before ? ' is-drop-group' : ''}`} data-plan-group={part.id} key={part.id} aria-label={partName(part, index)}>
      <header className="plan-board-heading"><span className="plan-board-number">{String(index + 1).padStart(2, '0')}</span>
        <PlanTextarea id={`plan-name-${part.id}`} rows={1} className="plan-board-title" maxLength={PLAN_MAX_TITLE} disabled={disabled} aria-label={t(`第 ${index + 1} 组名称`, `Group ${index + 1} Name`)} placeholder={t('分组名称', 'Group Name')} value={part.title} onChange={(event) => update({ ...part, title: event.target.value })} />
        <div className="plan-board-group-actions">{!part.description.trim() && !descriptions.has(part.id) && <IconButton label={t('添加一句话', 'Add a Note')} disabled={disabled} onClick={() => { setDescriptions((current) => new Set(current).add(part.id)); requestAnimationFrame(() => document.getElementById(`plan-description-${part.id}`)?.focus()); }}><MessageSquarePlus size={14} /></IconButton>}
          <PlanOrder label={t(`第 ${index + 1} 组`, `Group ${index + 1}`)} index={index} length={value.parts.length} disabled={disabled} move={(offset) => { onChange({ ...value, parts: moved(value.parts, index, offset) }); reveal(part.id); }} remove={() => { if (hasContent(part)) setDeleting(part.id); else onChange({ ...value, parts: value.parts.filter((item) => item.id !== part.id) }); }} /></div>
      </header>
      {(part.description.trim() || descriptions.has(part.id)) && (<PlanTextarea id={`plan-description-${part.id}`} className="plan-board-note" rows={1} maxLength={PLAN_MAX_TEXT} disabled={disabled} aria-label={t('分组一句话', 'Group Note')} placeholder={t('写一句话', 'Add a note')} value={part.description} onFocus={() => setDescriptions((current) => new Set(current).add(part.id))} onChange={(event) => update({ ...part, description: event.target.value })} onBlur={() => { if (!part.description.trim()) setDescriptions((current) => { const next = new Set(current); next.delete(part.id); return next; }); }} />)}
      <PlanPhotos snapshot={snapshot} references={part.references} photos={photos} onSnapshot={onSnapshot} onBusyChange={onSourceBusyChange} disabled={disabled} onChange={(references) => update({ ...part, references })}
        board={{ groupId: part.id, groups: value.parts.map((item, i) => ({ id: item.id, title: partName(item, i) })), drag, onMove: moveReference }} />
    </section>)}
    {value.parts.length > 0 && <button type="button" className="button plan-board-add" disabled={disabled || value.parts.length >= PLAN_MAX_PARTS} onClick={addPart}><Plus size={14} />{t('添加分组', 'Add Group')}</button>}
    {deletingIndex >= 0 && <Modal title={t(`删除“${partName(value.parts[deletingIndex], deletingIndex)}”？`, `Delete “${partName(value.parts[deletingIndex], deletingIndex)}”?`)} closeDisabled={disabled} onClose={() => { if (!disabled) setDeleting(null); }}><p>{t('此组照片引用及已有记录将从策划移除，图库照片保留。', 'This removes the group and its notes from the plan. Library photos are kept.')}</p><div className="form-actions"><button type="button" className="button" autoFocus disabled={disabled} onClick={() => setDeleting(null)}>{t('取消', 'Cancel')}</button><button type="button" className="button button-danger" disabled={disabled} onClick={() => { onChange({ ...value, parts: value.parts.filter((part) => part.id !== deleting) }); setDeleting(null); }}>{t('删除', 'Delete')}</button></div></Modal>}
  </section>;
}
