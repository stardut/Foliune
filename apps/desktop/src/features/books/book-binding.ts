import { framed } from './book-photo-frame';
import type { Photo } from '../../lib/types';
import type { BookBinding, BookTemplate, VersionInput } from '../../lib/book-types';

export function defaultBinding(template: BookTemplate): BookBinding {
  const kind = template === 'cinema' || template === 'gallery' ? 'linen' : template === 'studio' ? 'sewn' : template === 'hiyori' || template === 'diary' ? 'soft' : 'paper';
  return { kind, color: template === 'cinema' ? '#10191b' : template === 'bleed' ? '#171e20' : template === 'editorial' ? '#c63822' : template === 'studio' ? '#465363' : template === 'diary' ? '#913e2d' : template === 'hiyori' ? '#d2e2e6' : '#c5c2b9', material: kind === 'linen' ? 'linen' : kind === 'sewn' ? 'natural' : kind === 'paper' ? 'satin' : 'matte', thread:'#913e2d', spine:'', finish:'ink', style:'original', paperColor:template === 'cinema' ? '#11191a' : template === 'bleed' ? '#151718' : template === 'diary' ? '#f6efd9' : '#f9f7f0', paper:'natural', grain:5, folio:'preset', position:'outer', format:'double', folioColor:template === 'cinema' || template === 'bleed' ? '#d8bd88' : '#777469', folioSize:2.3 };
}
export function bindingFor(draft: VersionInput): BookBinding { return draft.binding ?? defaultBinding(draft.template); }
export function changeBinding(draft: VersionInput, patch: Partial<BookBinding>, photos: Photo[]): VersionInput {
  const previous = bindingFor(draft);
  const kind = patch.kind ?? previous.kind;
  const defaults = { linen:{color:'#c5c2b9',material:'linen'},paper:{color:'#d2e2e6',material:'satin'},soft:{color:'#e6ddc9',material:'matte'},sewn:{color:'#465363',material:'natural'} } as const;
  const binding: BookBinding = { ...previous, ...(kind !== previous.kind ? defaults[kind] : {}), ...patch };
  if (patch.style === undefined) return { ...draft, binding };
  const original: readonly [number,number,number,number] = ['editorial','hiyori','bleed'].includes(draft.template) ? [0,0,100,100] : draft.template === 'cinema' ? [0,0,68.2,100] : draft.template === 'studio' ? [33.3,42.6,63.3,48.3] : draft.template === 'diary' ? [19.5,28,63.7,54.3] : [22.7,22,54.7,54.3];
  const frames = { original, inset:[12,30,76,53],full:[0,0,100,100],band:[0,25,100,53],minimal:[22,47,56,32],offset:[8,38,84,45] } as const;
  const [x,y,width,height] = frames[binding.style];
  return { ...draft, binding, pages:draft.pages.map((page) => page.role === 'cover' ? { ...page, items:page.items.map((item,index) => index ? item : (() => {
    if (binding.style === 'original') {
      const photo = photos.find((photo) => photo.id === item.photoId);
      if (!photo) throw new Error('恢复原版需要照片信息');
      const [layout] = framed(photo,{x,y,width,height},draft.pageWidth/draft.pageHeight,'normal',['editorial','cinema','hiyori','studio','bleed'].includes(draft.template));
      return {...item,...layout};
    }
    return {...item,x,y,width,height,fit:'cover' as const};
  })()) } : page) };
}
export function folioFor(binding: BookBinding, number: number): string {
  return binding.format === 'plain' ? String(number) : binding.format === 'triple' ? String(number).padStart(3,'0') : binding.format === 'dash' ? `— ${number} —` : binding.format === 'bracket' ? `(${number})` : String(number).padStart(2,'0');
}

export function bindingInk(binding: BookBinding): string {
  const values = [1,3,5].map((index) => parseInt(binding.color.slice(index,index+2),16));
  return values[0]*.2126 + values[1]*.7152 + values[2]*.0722 > 145 ? '#20211f' : '#f5f0e5';
}

export function pageSide(draft: Pick<VersionInput,'pages'>, index:number): 'left'|'right' { return draft.pages[index]?.role ? draft.pages[index].role === 'back' ? 'left' : 'right' : draft.pages.slice(0,index).filter((page)=>!page.role).length%2 ? 'right' : 'left'; }
