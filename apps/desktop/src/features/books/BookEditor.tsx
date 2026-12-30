import { t } from '../../lib/i18n';
import { useCallback,useEffect,useId,useLayoutEffect,useMemo,useRef,useState,type PointerEvent } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { Effect,EffectState,getCurrentWindow } from '@tauri-apps/api/window';
import { BookOpen,ChevronDown,ChevronLeft,ChevronRight,ChevronsLeft,ChevronsRight,MoreHorizontal,Plus,Redo2,Save,Sparkles,Undo2,X } from 'lucide-react';
import { useToast } from '../../components/ToastProvider';
import { Modal } from '../../components/ui';
import * as api from '../../lib/book-api';
import { versionInput,type BookDetail,type BookVersion,type VersionInput } from '../../lib/book-types';
import type { LibrarySnapshot,Photo } from '../../lib/types';
import { BookBackButton, BookReader } from './BookReader';
import { switchBookMode } from './book-mode-motion';
import { useBookTitlebar } from './use-book-titlebar';
import { returnToShelf } from './use-shelf-transition';
import { BookLiquidLens,useBookLiquidLens } from './BookLiquidLens';
import { allowsBookPageKey } from './use-book-page-turn';
import { BookPool } from './BookPool';
import { BookBindingWorkspace, type BindingLocation } from './BookBindingWorkspace';
import { generateBook,defaultOptions } from './book-design';
import { BookDesignPreview } from './BookDesignPreview';
import { BookSpreadStage } from './BookSpreadStage';
import { BookDeskNavigator,BookDeskThumbnail } from './BookDeskNavigator';
import { dropPhoto,getSpreadStarts,insertSpread,reorderPoolPhoto,reorderSpread,spreadStartForPage,type BookFrame,type BookDropTarget } from './book-spreads';
import './book-desk.css';
import { useBookDeskMenus } from './use-book-desk-menus';
import './book-reorder.css';
import { bookReorderHit,canInsertBookSpread,createBookReorderPreview } from './book-reorder';

type DeskDrag={ photoId?: string; source?: BookFrame; spread?: number; x: number; y: number; ghostX?: number; ghostY?: number; target?: BookDropTarget; targetSpread?: number; insertAfter?: number; poolTarget?: string; position?: 'before'|'after'; marker?: { left: number; top: number; height: number }; label: string };
// Keep teardown and re-entry ordered, including StrictMode's effect replay.
let bookWindowEffects=Promise.resolve();
export function BookEditor({ detail,snapshot,photos,onSnapshot,onChange,onBack,onPlay,onDirtyChange,onBusyChange,onRelink,fromSearch=false,initialPageIndex=0,getOrigin }: {
  detail: BookDetail; snapshot: LibrarySnapshot; photos: Photo[]; onSnapshot: (snapshot: LibrarySnapshot) => void; onChange: (next: BookDetail) => void; onBack: () => void;
  onPlay?: (photoIds: string[]) => void; onDirtyChange?: (dirty: boolean) => void; onBusyChange?: (busy: boolean) => void; onRelink?: (photo: Photo) => Promise<void>; fromSearch?: boolean; initialPageIndex?: number; getOrigin?: () => HTMLElement | undefined;
}) {
  const mac = useBookTitlebar();
  const version=detail.versions.find((entry) => entry.id===detail.book.currentVersionId)!;
  const [draft,setDraft]=useState<VersionInput>(() => versionInput(version));
  const [view,setView]=useState<'pool'|'binding'|'layout'>(() => version.pages.length? 'layout':'pool');
  const [bindingLocation,setBindingLocation]=useState<BindingLocation>({tab:'cover',view:'3d',position:0});
  const [start,setStart]=useState(initialPageIndex); const [selected,setSelected]=useState<BookFrame|null>(null);
  const [overview,setOverview]=useState(false); const [tray,setTray]=useState(false);
  const workspace=view==='pool'? 'pool':view==='binding'?'binding':overview? 'overview':'layout';
  const workspaceId=useId();
  const workspaceContent=useRef<HTMLDivElement>(null);
  const workspaceAnimations=useRef<Animation[]>([]);
  const workspaceOpacity=useRef(.55);
  const previousWorkspace=useRef(workspace);
  const workspaceLens=useBookLiquidLens(view==='pool'? 0:view==='binding'?1:overview? 3:2,'x');
  const finishWorkspaceTransition=useCallback(() => {
    workspaceAnimations.current.forEach((animation) => animation.cancel());
    workspaceAnimations.current=[];
  },[]);
  useLayoutEffect(() => {
    if(previousWorkspace.current===workspace) return;
    previousWorkspace.current=workspace;
    const content=workspaceContent.current!;
    const running=workspaceAnimations.current.find((animation) => animation.playState==='running');
    const progress=running?.effect?.getComputedTiming().progress;
    const opacity=running&&typeof progress==='number'? workspaceOpacity.current+(1-workspaceOpacity.current)*progress:.55;
    workspaceOpacity.current=opacity;
    finishWorkspaceTransition();
    if(window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // Photograph geometry stays fixed; only the small section headings settle.
    workspaceAnimations.current=[
      ...Array.from(content.querySelectorAll<HTMLElement>('.book-pool-board,.book-pool-empty,.book-desk-overview-grid,.spread-stage-paper,.book-layout-empty,.binding-model-host,.binding-paper-spread')).map((surface) =>
        surface.animate([{opacity},{opacity:1}],{duration:240,easing:'cubic-bezier(.22,.65,.25,1)'})),
      ...Array.from(content.querySelectorAll<HTMLElement>('.book-pool-toolbar > h2,.book-desk-overview > header > h2,.book-layout-empty > h2')).map((heading) =>
        heading.animate([{transform:'translateY(3px)'},{transform:'translateY(0)'}],{duration:220,easing:'cubic-bezier(.2,.7,.2,1)'})),
    ];
  },[workspace,finishWorkspaceTransition]);
  useEffect(() => {
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
    reduced.addEventListener('change',finishWorkspaceTransition);
    return () => { reduced.removeEventListener('change',finishWorkspaceTransition); finishWorkspaceTransition(); };
  },[finishWorkspaceTransition]);
  const [zoom,setZoom]=useState(1); const [more,setMore]=useState(false);
  const [past,setPast]=useState<VersionInput[]>([]); const [future,setFuture]=useState<VersionInput[]>([]);
  const [working,setWorking]=useState(false); const [sourceBusy,setSourceBusy]=useState(false);
  const [reading,setReading]=useState<'draft'|BookVersion|null>(null); const [leaving,setLeaving]=useState(false);
  const wasReadingDraft=useRef(false);
  useLayoutEffect(() => { wasReadingDraft.current=reading==='draft'; },[reading]);
  const [designing,setDesigning]=useState(false); const [pendingDesign,setPendingDesign]=useState<VersionInput|null>(null);
  const [previewDraft,setPreviewDraft]=useState<VersionInput|null>(null); const [previewStart,setPreviewStart]=useState<number|null>(null);
  const [error,setError]=useState(''); const [drag,setDrag]=useState<DeskDrag|null>(null);
  const gestureRef=useRef(false); const gestureRecorded=useRef(false);
  const busyRef=useRef(false); const draftRef=useRef(draft); draftRef.current=draft;
  const dragGhost=useRef<HTMLDivElement>(null); const dragMarker=useRef<HTMLDivElement>(null);
  const dragCleanup=useRef<(() => void)|null>(null);
  useEffect(() => () => dragCleanup.current?.(),[]);
  const dragRef=useRef<DeskDrag|null>(null); const hoverRef=useRef<{ start: number; at: number }|null>(null);
  const busy=working||sourceBusy;
  const savedInput=useMemo(() => JSON.stringify(versionInput(version)),[version]);
  const dirty=useMemo(() => JSON.stringify(draft)!==savedInput,[draft,savedInput]);
  const toast=useToast(); const starts=useMemo(() => getSpreadStarts(draft),[draft]);
  const currentPage=Math.max(0,Math.min(start,draft.pages.length-1));
  const currentStart=draft.pages.length? spreadStartForPage(draft,currentPage):0;
  const poolCount=new Set(draft.pool.flatMap((chapter) => chapter.photoIds)).size;
  const needsBookWindowMaterial = view !== 'pool';
  useEffect(() => {
    if(!needsBookWindowMaterial||!isTauri()||!window.navigator.userAgent.includes('Macintosh')) return;
    const nativeWindow=getCurrentWindow(); let closed=false;
    const report=(cause: unknown) => { toast({ title: t('无法更新窗口材质','Could Not Update Window Material'),description: cause instanceof Error? cause.message:String(cause),status: 'error' }); };
    // Tauri selects the existing Popover material on systems without Liquid Glass.
    bookWindowEffects=bookWindowEffects.then(() => {
      if(!closed) return nativeWindow.setEffects({ effects: [Effect.LiquidGlassRegular,Effect.Popover],state: EffectState.Active });
    }).catch(report);
    return () => {
      closed=true;
      bookWindowEffects=bookWindowEffects.then(async () => {
        // Let WebKit submit the opaque return layer before changing the glass under it.
        if(!document.hidden&&document.querySelector('.book-shelf-return')) {
          await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        }
        await nativeWindow.setEffects({ effects: [Effect.Popover],state: EffectState.Active });
      }).catch(report);
    };
  },[needsBookWindowMaterial,toast]);
  useEffect(() => { setDraft(versionInput(version)); setPast([]); setFuture([]); setStart((index) => Math.max(0,Math.min(index,version.pages.length-1))); setSelected(null); },[version]);
  useEffect(() => { onBusyChange?.(busy); return () => onBusyChange?.(false); },[busy,onBusyChange]);
  useEffect(() => { onDirtyChange?.(dirty); return () => onDirtyChange?.(false); },[dirty,onDirtyChange]);
  useEffect(() => {
    if(!more) return;
    const close=(event: globalThis.PointerEvent) => { if(!(event.target as Element).closest('.book-desk-popup-owner')) setMore(false); };
    const key=(event: KeyboardEvent) => { if(event.key==='Escape') setMore(false); };
    window.addEventListener('pointerdown',close); window.addEventListener('keydown',key);
    return () => { window.removeEventListener('pointerdown',close); window.removeEventListener('keydown',key); };
  },[more]);
  const commitChange=useCallback((next: VersionInput) => {
    if(JSON.stringify(next)===JSON.stringify(draftRef.current)) return;
    const previous=draftRef.current;
    if(!gestureRef.current||!gestureRecorded.current) setPast((entries) => [...entries,previous].slice(-60));
    if(gestureRef.current) gestureRecorded.current=true;
    setFuture([]); setDraft(next); draftRef.current=next; setError('');
  },[]);
  const change=useCallback((next: VersionInput) => { if(!busy) commitChange(next); },[busy,commitChange]);
  const changePhotos=useCallback((next: VersionInput) => { if(!working) commitChange(next); },[working,commitChange]);
  function endGesture() {
    if(gestureRecorded.current) setPast((entries) => entries.length && JSON.stringify(entries[entries.length-1]) === JSON.stringify(draftRef.current) ? entries.slice(0,-1) : entries);
    gestureRef.current=false; gestureRecorded.current=false;
  }
  function undo() { if(busy||!past.length) return; setFuture((entries) => [draft,...entries]); setDraft(past[past.length-1]); setPast(past.slice(0,-1)); setSelected(null); }
  function redo() { if(busy||!future.length) return; setPast((entries) => [...entries,draft]); setDraft(future[0]); setFuture(future.slice(1)); setSelected(null); }
  const menus=useBookDeskMenus({ draft,photos,snapshot,start: currentStart,busy,context: JSON.stringify([detail.book.id,version.id,view,reading!==null,leaving,designing,pendingDesign!==null]),
    onChange: change,onPhotoChange: changePhotos,onSnapshot,onSelect: setSelected,onStart: setStart,onBusyChange: setSourceBusy,onError: setError });
  useEffect(() => {
    const key=(event: KeyboardEvent) => {
      const target=event.target as HTMLElement;
      if((target.isContentEditable||target.closest('input,textarea,dialog'))||reading||leaving||designing||pendingDesign) return;
      if((event.key==='ArrowLeft'||event.key==='ArrowRight')&&allowsBookPageKey(event)&&view==='layout'&&!overview&&!busy&&!more&&!dragRef.current&&!gestureRef.current&&!document.querySelector('[data-book-keyboard-editing="true"]')) {
        if(moveSpread((event.key==='ArrowRight'? 1:-1)*(event.shiftKey? 5:1))) event.preventDefault();
      }
      if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='z') { event.preventDefault(); if(event.shiftKey) redo(); else undo(); }
      if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='s') { event.preventDefault(); if(dirty) void perform(save); }
    };
    window.addEventListener('keydown',key); return () => window.removeEventListener('keydown',key);
  });
  async function perform(task: () => Promise<void>) {
    if(busyRef.current||sourceBusy) return;
    busyRef.current=true; setWorking(true); setError('');
    try { await task(); } catch(cause) { setError(cause instanceof Error? cause.message:String(cause)); }
    finally { busyRef.current=false; setWorking(false); }
  }
  async function save(andLeave=false) {
    const next=await api.saveVersion(detail.book.id,version.id,draft);
    if(andLeave) leaveEditor(next);
    else onChange(next);
    toast({ title: t('已保存','Saved') });
  }
  async function applyDesign(input: VersionInput) {
    await perform(async () => {
      const next=await api.saveVersion(detail.book.id,version.id,{ ...input,pool: draft.pool });
      onChange(next); setPendingDesign(null); setDesigning(false); setView('binding'); setBindingLocation({tab:'cover',view:'3d',position:0}); setOverview(false); setStart(0);
    });
  }
  function requestDesign(input: VersionInput) { if(busy) return; setError(''); if(version.pages.length||draft.pages.length) setPendingDesign(input); else void applyDesign(input); }
  function quickDesign() { try { requestDesign(generateBook(draft.pool,photos,detail.book.title,defaultOptions)); } catch(cause) { setError(cause instanceof Error? cause.message:String(cause)); } }
  const selectSpread=useCallback((next: number,selection?: BookFrame) => { setStart(next); setSelected(selection??null); setOverview(false); },[]);
  function editAt(page: number) {
    setReading(null);
    setView('layout');
    selectSpread(page);
  }
  function leaveEditor(saved?: BookDetail) {
    const close=() => {
      // Commit the saved cover and its new shelf position before measuring the destination.
      if(saved) onChange(saved);
      onBack();
    };
    if(workspace==='layout'&&workspaceContent.current&&getOrigin&&!fromSearch) {
      returnToShelf(workspaceContent.current,close,getOrigin);
    } else close();
  }
  function requestBack() {
    if(dirty) setLeaving(true);
    else leaveEditor();
  }
  function readingPage() {
    if(view!=='binding') return currentPage;
    if(bindingLocation.tab==='cover') return bindingLocation.view==='back'? draft.pages.length-1:0;
    const interiors=starts.filter((index) => !draft.pages[index].role);
    return interiors[Math.min(bindingLocation.position,interiors.length-1)]??0;
  }
  function moveSpread(offset: number) {
    const at=Math.max(0,Math.min(starts.length-1,currentPosition+offset));
    if(at===currentPosition||starts[at]===undefined) return false;
    selectSpread(starts[at]); return true;
  }
  const addSpread=useCallback(() => { try { const next=insertSpread(draft,draft.pages.length? currentStart:-1); change(next); const old=new Set(draft.pages.map((page) => page.id)); const at=next.pages.findIndex((page) => !old.has(page.id)); if(at>=0) setStart(spreadStartForPage(next,at)); } catch(cause) { setError(String(cause)); } },[draft,currentStart,change]);
  const beginDrag=useCallback((event: PointerEvent,initial: Omit<DeskDrag,'x'|'y'|'label'>) => {
    if(busy||event.button!==0) return;
    if(initial.spread!==undefined&&(draftRef.current.pages[initial.spread]?.role||getSpreadStarts(draftRef.current).indexOf(initial.spread)<0||draftRef.current.pages[initial.spread+1]?.role||!draftRef.current.pages[initial.spread+1])) return;
    dragCleanup.current?.();
    const origin={ x: event.clientX,y: event.clientY }; const sourceElement=event.currentTarget as HTMLElement;
    let reorderPreview: ReturnType<typeof createBookReorderPreview>=null;
    let active=false,frameRequest=0,scrollRequest=0; let latest={ x: origin.x,y: origin.y };
    let frames=[...document.querySelectorAll<HTMLElement>('.spread-stage [data-book-drop-page]')].map((element) => ({ page: Number(element.dataset.bookDropPage),item: element.dataset.bookDropItem===undefined? undefined:Number(element.dataset.bookDropItem),rect: element.getBoundingClientRect() })).sort((a,b) => Number(b.item!==undefined)-Number(a.item!==undefined));
    let frameStart=currentStart;
    let previewKey=''; let prepared: VersionInput|null=null; let preparedStart: number|null=null; let preparedLabel='';
    const update=(x: number,y: number) => {
      const slot=reorderPreview?.hit(x,y);
      let {hit,insertion,trayPhoto,spread}=bookReorderHit(x,y,!!initial.photoId&&!initial.source&&!slot,initial.spread!==undefined&&!slot);
      if(slot) { insertion=undefined; if(initial.spread!==undefined) spread=slot; else trayPhoto=slot; }
      const frame=frames.find(({ rect }) => x>=rect.left&&x<=rect.right&&y>=rect.top&&y<=rect.bottom);
      let target: BookDropTarget|undefined; let label=t('拖至目标位置','Drag to a destination'); let targetSpread: number|undefined; let insertAfter: number|undefined;
      let poolTarget: string|undefined; let position: 'before'|'after'|undefined; let marker: DeskDrag['marker'];
      if(trayPhoto&&initial.photoId&&!initial.source) {
        poolTarget=trayPhoto.dataset.bookTrayPhoto; const rect=slot? reorderPreview!.rect(trayPhoto):trayPhoto.getBoundingClientRect(); position=x<rect.left+rect.width/2? 'before':'after';
        reorderPreview?.move(trayPhoto,position); label=t('调整照片顺序','Reorder photo');
      } else if(insertion&&initial.photoId) {
        insertAfter=Number(insertion.dataset.bookInsertAfter); label=t('插入新跨页','Insert a new spread');
        const rect=insertion.getBoundingClientRect(); marker={left:rect.left+rect.width/2-1,top:rect.top,height:rect.height};
      } else if(spread||(insertion&&initial.spread!==undefined)) {
        targetSpread=Number(spread? spread.dataset.bookSpread:insertion!.dataset.bookInsertAfter);
        if(initial.photoId) {
          target={ page: targetSpread }; label=t('移至此跨页','Move to this spread');
          if(hoverRef.current?.start!==targetSpread) hoverRef.current={ start: targetSpread,at: Date.now() };
          else if(Date.now()-hoverRef.current.at>550) setStart(targetSpread);
        } else {
          const rect=slot? reorderPreview!.rect(slot):(spread??insertion!).getBoundingClientRect(); position=insertion? 'after':x<rect.left+rect.width/2? 'before':'after';
          if(canInsertBookSpread(draftRef.current,targetSpread,position)) {
            if(spread) reorderPreview?.move(spread,position); label=t('移动跨页','Move spread');
          } else { targetSpread=undefined; label=t('封面、封底与末尾单页位置固定','The covers and final single page stay in place'); }
        }
      } else if(frame&&initial.photoId) {
        const page=frame.page,item=frame.item;
        const bounds=frame.rect; const ratio=(x-bounds.left)/bounds.width;
        const placement=item!==undefined&&ratio>.22&&ratio<.78? 'replace':ratio<.5? 'before':'after';
        target={ page,item,position: placement };
        label=placement==='replace'? initial.source? t('交换照片','Swap photos'):t('替换照片','Replace photo'):t('追加并重排','Add and reflow');
      }
      if(initial.spread===undefined? !poolTarget:targetSpread===undefined) reorderPreview?.clear();
      if(!spread) hoverRef.current=null;
      const nextKey=JSON.stringify([target,targetSpread,insertAfter,poolTarget,position]);
      const changed=nextKey!==previewKey;
      if(changed) {
        previewKey=nextKey;
        let preview: VersionInput|null=null; let previewAt: number|null=null;
        if(initial.photoId&&(target||insertAfter!==undefined)) {
          try {
            let base=draftRef.current; let drop=target;
            if(insertAfter!==undefined) { const old=new Set(base.pages.map((page) => page.id)); base=insertSpread(base,insertAfter); const at=base.pages.findIndex((page) => !old.has(page.id)); drop={ page: at }; previewAt=spreadStartForPage(base,at); }
            let source=initial.source;
            if(source&&insertAfter!==undefined) source={...source,page:base.pages.findIndex((page) => page.id===draftRef.current.pages[source!.page].id)};
            if(!source&&drop&&!base.pages[drop.page].role) { const page=base.pages.findIndex((entry) => !entry.role&&entry.items.some((item) => item.photoId===initial.photoId)); if(page>=0) source={page,item:base.pages[page].items.findIndex((item) => item.photoId===initial.photoId)}; }
            if(source&&drop?.position==='replace') label=t('交换照片','Swap photos');
            preview=dropPhoto(base,initial.photoId,drop!,photos,source);
            if(previewAt===null&&drop) previewAt=spreadStartForPage(preview,drop.page);
          } catch(cause) { label=cause instanceof Error? cause.message:String(cause); }
        }
        prepared=preview; preparedStart=previewAt; preparedLabel=label;
        setPreviewDraft(preview); setPreviewStart(previewAt);
        const shown=previewAt??currentStart;
        if(shown!==frameStart) {
          frameStart=shown; window.cancelAnimationFrame(frameRequest);
          frameRequest=window.requestAnimationFrame(() => {
            if(!dragRef.current) return;
            frames=[...document.querySelectorAll<HTMLElement>('.spread-stage-paper > .book-page')].flatMap((leaf,offset) => {
              const page=shown+offset, entry=draftRef.current.pages[page]; if(!entry) return [];
              const rect=leaf.getBoundingClientRect();
              return [...entry.items.map((item,index) => ({page,item:index,rect:new DOMRect(rect.left+rect.width*item.x/100,rect.top+rect.height*item.y/100,rect.width*item.width/100,rect.height*item.height/100)})),{page,item:undefined,rect}];
            });
          });
        }
      } else if(preparedLabel) label=preparedLabel;
      const ghostWidth=dragGhost.current?.offsetWidth??330,ghostHeight=dragGhost.current?.offsetHeight??78;
      const bottom=hit?.closest<HTMLElement>('.book-desk-bottom');
      const ghostX=Math.max(8,Math.min(x+18,window.innerWidth-ghostWidth-8));
      const ghostY=Math.max(8,Math.min(bottom? bottom.getBoundingClientRect().top-ghostHeight-14:y-ghostHeight-20,window.innerHeight-ghostHeight-8));
      const next={ ...initial,x,y,ghostX,ghostY,target,targetSpread,insertAfter,poolTarget,position,marker,label };
      const first=!dragRef.current;
      dragRef.current=next;
      if(first||changed) setDrag(next);
      if(dragGhost.current) dragGhost.current.style.transform=`translate3d(${ghostX}px,${ghostY}px,0)`;
      if(dragMarker.current&&marker) Object.assign(dragMarker.current.style,{left:`${marker.left}px`,top:`${marker.top}px`,height:`${marker.height}px`});
    };
    const scroll=() => {
      if(!active) return;
      const hit=document.elementFromPoint(latest.x,latest.y);
      const track=hit?.closest<HTMLElement>('[data-book-reorder-scroll],.book-desk-film-scroll,.book-desk-tray-photos,.book-desk-overview');
      if(track) {
        const rect=track.getBoundingClientRect();
        const edge=(point: number,start: number,end: number) => point<start+42? -Math.ceil((start+42-point)/4):point>end-42? Math.ceil((point-end+42)/4):0;
        const oldX=track.scrollLeft,oldY=track.scrollTop;
        if(track.scrollWidth>track.clientWidth) track.scrollLeft+=edge(latest.x,rect.left,rect.right);
        if(track.scrollHeight>track.clientHeight) track.scrollTop+=edge(latest.y,rect.top,rect.bottom);
        if(track.scrollLeft!==oldX||track.scrollTop!==oldY) update(latest.x,latest.y);
      }
      scrollRequest=window.requestAnimationFrame(scroll);
    };
    const move=(pointer: globalThis.PointerEvent) => {
      latest={x:pointer.clientX,y:pointer.clientY};
      if(!active&&Math.hypot(latest.x-origin.x,latest.y-origin.y)<7) return;
      if(!active) { active=true; sourceElement.classList.add('book-reorder-source'); reorderPreview=initial.source? null:createBookReorderPreview(sourceElement,initial.spread!==undefined? '[data-book-spread]':'[data-book-tray-photo]'); scrollRequest=window.requestAnimationFrame(scroll); }
      pointer.preventDefault(); update(latest.x,latest.y);
    };
    const cleanup=() => {
      active=false; window.cancelAnimationFrame(frameRequest); window.cancelAnimationFrame(scrollRequest); reorderPreview?.clear(); sourceElement.classList.remove('book-reorder-source');
      dragRef.current=null; hoverRef.current=null; setDrag(null); setPreviewDraft(null); setPreviewStart(null);
      window.removeEventListener('pointermove',move); window.removeEventListener('pointerup',up); window.removeEventListener('pointercancel',cancel); window.removeEventListener('keydown',key); window.removeEventListener('blur',cancel); dragCleanup.current=null;
    };
    const up=() => {
      const current=dragRef.current;
      if(active&&current) {
        try {
          if(current.photoId&&current.poolTarget&&current.position) change(reorderPoolPhoto(draftRef.current,current.photoId,current.poolTarget,current.position));
          else if(current.photoId&&(current.target||current.insertAfter!==undefined)) { if(prepared) { change(prepared); if(preparedStart!==null) setStart(preparedStart); const page=prepared.pages.findIndex((entry,index) => index>=(preparedStart??0) && index<(preparedStart??0)+2 && entry.items.some((item) => item.photoId===current.photoId)); if(page>=0) setSelected({page,item:prepared.pages[page].items.findIndex((item) => item.photoId===current.photoId)}); } else setError(current.label); }
          else if(current.spread!==undefined&&current.targetSpread!==undefined&&current.position) {
            const base=draftRef.current,id=base.pages[current.spread]?.id;
            const next=reorderSpread(base,current.spread,current.targetSpread,current.position);
            change(next); if(id) setStart(next.pages.findIndex((page) => page.id===id)); setSelected(null);
          }
        } catch(cause) { setError(cause instanceof Error? cause.message:String(cause)); }
        const prevent=(click: MouseEvent) => { click.preventDefault(); click.stopPropagation(); };
        window.addEventListener('click',prevent,{ capture: true,once: true });
        window.setTimeout(() => window.removeEventListener('click',prevent,true),0);
      }
      cleanup();
    };
    const cancel=() => cleanup();
    const key=(event: KeyboardEvent) => { if(event.key==='Escape') { event.preventDefault(); cancel(); } };
    dragCleanup.current=cleanup;
    window.addEventListener('pointermove',move,{ passive: false }); window.addEventListener('pointerup',up); window.addEventListener('pointercancel',cancel); window.addEventListener('keydown',key); window.addEventListener('blur',cancel);
  },[busy,currentStart,photos,change]);
  const dragPhoto=useCallback((event: PointerEvent,photoId: string) => beginDrag(event,{photoId}),[beginDrag]);
  const dragSpread=useCallback((event: PointerEvent,spread: number) => beginDrag(event,{spread}),[beginDrag]);
  const currentPosition=starts.indexOf(currentStart);
  const previewPage=previewDraft && drag?.photoId ? previewDraft.pages.findIndex((page,index) => index>=(previewStart??currentStart) && index<(previewStart??currentStart)+2 && page.items.some((item) => item.photoId===drag.photoId)) : -1;
  const previewSelection=previewDraft && previewPage>=0 ? {page:previewPage,item:previewDraft.pages[previewPage].items.findIndex((item) => item.photoId===drag?.photoId)} : selected;
  return <><section
    className="book-editor book-desk">
    <header className="book-editor-heading book-desk-heading" data-mac={mac || undefined} data-tauri-drag-region>
      <div className="book-header-identity">
        <BookBackButton fromSearch={fromSearch} disabled={busy} onClick={requestBack} />
        <div className="book-header-title" data-tauri-drag-region="deep">
          <h1 title={detail.book.title}>{detail.book.title}</h1>
          {dirty && <span className="book-unsaved" role="img" aria-label={t('未保存修改', 'Unsaved Changes')} />}
        </div>
      </div>

      <nav
        ref={workspaceLens.trackRef}
        className="segmented book-workspace-nav book-liquid-switch"
        aria-label={t('创作空间','Creative Workspace')}>
        <BookLiquidLens lensRef={workspaceLens.lensRef} />
        <button type="button"
          className={view==='pool'? 'active':''}
          aria-controls={workspaceId}
          aria-pressed={view==='pool'}
          disabled={busy}
          onClick={() => { setView('pool'); setOverview(false); }}>{t('候选池','Pool')}</button>

        <button type="button" className={view==='binding'?'active':''} aria-controls={workspaceId} aria-pressed={view==='binding'} disabled={busy} onClick={() => {setView('binding');setOverview(false);}}>{t('装帧','Binding')}</button>

        <button type="button"
          className={view==='layout'&&!overview? 'active':''}
          aria-controls={workspaceId}
          aria-pressed={view==='layout'&&!overview}
          disabled={busy}
          onClick={() => { setView('layout'); setOverview(false); }}>{t('版面','Layout')}</button>

        <button type="button"
          className={view==='layout'&&overview? 'active':''}
          aria-controls={workspaceId}
          aria-pressed={view==='layout'&&overview}
          disabled={busy}
          onClick={() => { setView('layout'); setOverview(true); }}>{t('全书总览','Overview')}</button>

      </nav>
      <div className="book-editor-primary">
        <div className="book-header-tools">
          <button type="button"
            className="icon-button" title={t('撤销 ⌘Z','Undo ⌘Z')}
            aria-label={t('撤销','Undo')}
            disabled={busy||!past.length}
            onClick={undo}>
            <Undo2 size={16} />
          </button>

          <button type="button"
            className="icon-button" title={t('重做 ⇧⌘Z','Redo ⇧⌘Z')}
            aria-label={t('重做','Redo')}
            disabled={busy||!future.length}
            onClick={redo}>
            <Redo2 size={16} />
          </button>
          {dirty&&<button type="button"
            className="button button-primary"
            disabled={busy}
            onClick={() => void perform(save)}>
            <Save size={14} />{t('保存','Save')}</button>
          }

          <div
            className="book-desk-popup-owner">
            <button type="button"
              className="icon-button"
              aria-label={t('画册操作','Book Actions')}
              aria-expanded={more}
              disabled={busy}
              onClick={() => setMore(!more)}>
              <MoreHorizontal size={16} />
            </button>
            {more&&<div
              className="book-desk-popup">
              <button type="button"
                disabled={!poolCount}
                onClick={() => { setMore(false); quickDesign(); }}>
                <Sparkles size={14} />{t('一键成册','Create Book')}</button>

              <button type="button"
                disabled={!poolCount}
                onClick={() => { setMore(false); setDesigning(true); }}>
                <ChevronDown size={14} />{t('成册预设','Book Design')}</button>

              <button type="button"
                disabled={dirty||!draft.pages.length}
                onClick={() => void perform(async () => { const path=await api.exportBook(detail,version.id); if(path) toast({ title: t('已导出画册','Book Exported') }); })}>{t('导出 HTML','Export HTML')}</button>
              {onPlay&&<button type="button"
                disabled={dirty||!draft.pages.length}
                onClick={() => onPlay([...new Set(draft.pages.filter((page) => !page.role).flatMap((page) => page.items.map((item) => item.photoId)))])}>{t('播放画册','Play Book')}</button>
              }{detail.versions.length>1&&<>
                <hr />
                <span>{t('已保存版本','Saved Versions')}</span>
                {detail.versions.map((entry) => <button type="button" key={entry.id} disabled={!entry.pages.length}
                  onClick={() => { setReading(entry); setMore(false); }}>{entry.label||new Date(entry.createdAt).toLocaleString()}</button>
                )}</>}</div>
            }</div>
        </div>
        <button type="button"
          className="book-mode-switch"
          disabled={busy||!draft.pages.length}
          onClick={(event) => switchBookMode(event.currentTarget.closest<HTMLElement>('.book-desk')!,readingPage(),() => {
            setMore(false);
            setReading('draft');
          })}>
          <span><BookOpen size={15} />{t('阅读','Read')}</span></button>
      </div>

    </header>

    {error&&<div
      className="book-error" role="alert">
      <span>{error}</span>

      <button type="button"
        className="icon-button"
        aria-label={t('关闭错误提示','Dismiss Error')}
        onClick={() => setError('')}>
        <X size={14} />
      </button>

    </div>
    }
    <div ref={workspaceContent} id={workspaceId} className="book-desk-content" role="region"
      aria-label={workspace==='pool'? t('候选池','Pool'):workspace==='binding'?t('装帧','Binding'):workspace==='overview'? t('全书总览','Overview'):t('版面','Layout')}
      onPointerDownCapture={finishWorkspaceTransition}>
    {view==='pool'? <BookPool pool={draft.pool} photos={photos} snapshot={snapshot}
      onSnapshot={onSnapshot}
      onChange={(pool) => changePhotos({ ...draftRef.current,pool })} busy={busy}
      onBusyChange={setSourceBusy}
      onDesign={() => setDesigning(true)}
      onQuickDesign={quickDesign} />:view==='binding'? <BookBindingWorkspace location={bindingLocation} onLocationChange={setBindingLocation} draft={draft} photos={photos} snapshot={snapshot} busy={busy} onChange={change} onSnapshot={onSnapshot} onBusyChange={setSourceBusy} onCreate={quickDesign} onEdit={(page) => {setStart(page);setSelected(null);setView('layout');}} onGestureStart={() => {gestureRef.current=true;gestureRecorded.current=false;}} onGestureEnd={endGesture} />:!draft.pages.length&&!overview? <div
        className="book-layout-empty">
        <h2>{t('从作品开始，形成一本画册','Give Your Work a Form')}</h2>
        <div>
          <button type="button"
            className="button button-primary"
            disabled={busy||!poolCount}
            onClick={quickDesign}>{t('一键成册','Create Book')}</button>

          <button type="button"
            className="button"
            disabled={busy}
            onClick={addSpread}>
            <Plus size={14} />{t('插入空白跨页','Insert Blank Spread')}</button>

        </div>

      </div>
      :<>
        {!overview&&<div
          className="book-desk-stage-wrap">
          <div className="book-desk-turn-controls is-prev" role="group" aria-label={t('向前翻页','Previous pages')}>
          <button type="button"
            className="book-desk-prev icon-button"
            aria-label={t('上一跨页','Previous Spread')}
            disabled={busy||currentPosition<=0}
            onClick={() => moveSpread(-1)}>
            <ChevronLeft size={20} />
          </button>
          <button type="button" className="book-desk-prev book-desk-page-jump icon-button"
            aria-label={t('向前 10 页（Shift+←）','Back 10 pages (Shift+←)')} title={t('向前 10 页（Shift+←）','Back 10 pages (Shift+←)')}
            aria-keyshortcuts="Shift+ArrowLeft" disabled={busy||currentPosition<=0}
            onClick={() => moveSpread(-5)}><ChevronsLeft size={16} /></button>
          </div>

          <BookSpreadStage draft={previewDraft??draft} photos={photos} start={previewStart??currentStart} selected={previewSelection} busy={busy} turningDisabled={!!drag||!!previewDraft||reading==='draft'||wasReadingDraft.current}
            onFrameContextMenu={menus.onFrameContextMenu}
            onPageContextMenu={menus.onPageContextMenu}
            onSelect={setSelected}
            onChange={change}
            onGestureStart={() => { gestureRef.current=true; gestureRecorded.current=false; }}
            onGestureEnd={endGesture}
            onRelink={onRelink}
            onPhotoPointerDown={(event,source) => beginDrag(event,{ source,photoId: draft.pages[source.page]?.items[source.item]?.photoId })} zoom={zoom} onZoomChange={setZoom} />
          <div className="book-desk-turn-controls is-next" role="group" aria-label={t('向后翻页','Next pages')}>
          <button type="button"
            className="book-desk-next icon-button"
            aria-label={t('下一跨页','Next Spread')}
            disabled={busy||currentPosition>=starts.length-1}
            onClick={() => moveSpread(1)}>
            <ChevronRight size={20} />
          </button>
          <button type="button" className="book-desk-next book-desk-page-jump icon-button"
            aria-label={t('向后 10 页（Shift+→）','Forward 10 pages (Shift+→)')} title={t('向后 10 页（Shift+→）','Forward 10 pages (Shift+→)')}
            aria-keyshortcuts="Shift+ArrowRight" disabled={busy||currentPosition>=starts.length-1}
            onClick={() => moveSpread(5)}><ChevronsRight size={16} /></button>
          </div>


        </div>
        }
        <BookDeskNavigator draft={draft} photos={photos} start={currentStart} selected={selected} overview={overview} tray={tray} busy={busy} dragging={!!drag} sortingPhotos={drag?.poolTarget !== undefined}
          onSpreadContextMenu={menus.onSpreadContextMenu}
          onPhotoContextMenu={menus.onPhotoContextMenu}
          onTray={setTray}
          onSelect={selectSpread}
          onInsert={addSpread}
          onPhotoPointerDown={dragPhoto}
          onSpreadPointerDown={dragSpread} />
      </>}
    </div>
    {drag&&<div ref={dragGhost}
      className="book-desk-drag-ghost"
      style={{ transform:`translate3d(${drag.ghostX}px,${drag.ghostY}px,0)` }}>
      {drag.photoId&&photos.find((photo) => photo.id===drag.photoId)?.thumbnailAvailable&&<img src={photos.find((photo) => photo.id===drag.photoId)!.thumbnailUrl} alt="" />}
      {drag.spread!==undefined&&<BookDeskThumbnail draft={draft} photos={photos} start={drag.spread} />}
      <span>{drag.label}</span>
    </div>}
    {drag?.marker&&<div ref={dragMarker} className="book-reorder-insertion" aria-hidden="true" style={{left:drag.marker.left,top:drag.marker.top,height:drag.marker.height}} />}
    {menus.photoDialog}
    {designing&&<BookDesignPreview pool={draft.pool} photos={photos} title={detail.book.title}
      onApply={requestDesign}
      onClose={() => { if(!busy) { setDesigning(false); setError(''); } }} busy={busy} error={error} />}
    {pendingDesign&&<Modal title={t('替换现有版面？','Replace the Existing Layout?')} closeDisabled={busy}
      onClose={() => { if(!busy) { setPendingDesign(null); setError(''); } }}>
      <p>{t('这将重新编排整本画册，替换当前页面及手工调整。候选池保持不变。','This replaces all current pages and manual adjustments. Your photo pool stays intact.')}</p>{error&&<p
        className="form-error" role="alert">{error}</p>}<div
          className="form-actions">
        <button type="button"
          className="button"
          disabled={busy} autoFocus
          onClick={() => { setPendingDesign(null); setError(''); }}>{t('保留当前版面','Keep Current Layout')}</button>

        <button type="button"
          className="button button-primary"
          disabled={busy}
          onClick={() => void applyDesign(pendingDesign)}>{busy? t('正在成册…','Creating…'):t('替换并成册','Replace and Create')}</button>

      </div>

    </Modal>}
    {leaving&&<Modal title={t('离开编辑？','Leave the Editor?')} closeDisabled={busy}
      onClose={() => setLeaving(false)}>
      <p>{t('当前修改尚未保存。','You have unsaved changes.')}</p>{error&&<p
        className="form-error" role="alert">{error}</p>}<div
          className="form-actions">
        <button type="button"
          className="button"
          disabled={busy} autoFocus
          onClick={() => setLeaving(false)}>{t('继续编辑','Keep Editing')}</button>

        <button type="button"
          className="button"
          disabled={busy}
          onClick={() => leaveEditor()}>{t('放弃并返回','Discard and Go Back')}</button>

        <button type="button"
          className="button button-primary"
          disabled={busy}
          onClick={() => void perform(() => save(true))}>{t('保存并返回','Save and Go Back')}</button>

      </div>

    </Modal>}
  </section>
  {reading==='draft'? <BookReader version={draft} photos={photos} title={detail.book.title} dirty={dirty}
    initialPageIndex={readingPage()} fromSearch={fromSearch} onEdit={editAt} fromEditor getOrigin={dirty? undefined:getOrigin}
    onClose={(page) => { if(!dirty) return onBack(); editAt(page); setLeaving(true); }} onRelink={onRelink} />
    :reading&&<BookReader version={reading} photos={photos} title={detail.book.title} initialPageIndex={currentStart}
      onClose={() => setReading(null)} onRelink={onRelink} />}
  </>;
}
