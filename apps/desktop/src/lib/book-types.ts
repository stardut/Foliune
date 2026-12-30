import { t } from './i18n.ts';
export type BookTemplate = 'draft' | 'white' | 'full' | 'pair' | 'gallery' | 'editorial' | 'cinema' | 'hiyori' | 'studio' | 'diary' | 'bleed';
export interface BookChapter { id: string; title: string; photoIds: string[]; x?: number; y?: number }
export interface BookItem { photoId: string; x: number; y: number; width: number; height: number; cropX: number; cropY: number; fit: 'contain' | 'cover'; zoom?: number }
export interface BookCaptionStyle { font: 'template' | 'serif' | 'sans' | 'kai' | 'mincho' | 'rounded' | 'heiti' | 'mono' | 'bodoni'; size: number; align: 'left' | 'center' | 'right'; color: string; x?: number; y?: number; width?: number }
export interface BookTextBox { id: string; text: string; x: number; y: number; width: number; style: BookCaptionStyle }
export interface BookPage { id: string; chapterId: string; title: string; caption: string; captionStyle?: BookCaptionStyle; titleStyle?: BookCaptionStyle; textBoxes?: BookTextBox[]; items: BookItem[]; role?: 'cover' | 'back'; motif?: 'index' | 'number' | 'pause' | 'band' | 'panorama' | 'continuation' }
export interface BookBinding {
  kind: 'linen' | 'paper' | 'soft' | 'sewn'; color: string;
  material: 'linen' | 'coarse' | 'matte' | 'satin' | 'gloss' | 'natural';
  thread: string; spine: string; finish: 'ink' | 'gold' | 'silver' | 'blind';
  style: 'original' | 'inset' | 'full' | 'band' | 'minimal' | 'offset';
  paperColor: string; paper: 'natural' | 'cotton' | 'matte' | 'gloss' | 'plain'; grain: number;
  folio: 'preset' | 'off' | 'all' | 'right'; position: 'outer' | 'center' | 'inner' | 'top';
  format: 'plain' | 'double' | 'triple' | 'dash' | 'bracket'; folioColor: string; folioSize: number;
}
export interface VersionInput { binding?: BookBinding; label: string; template: BookTemplate; pageWidth: number; pageHeight: number; pool: BookChapter[]; chapters: BookChapter[]; pages: BookPage[] }
export interface BookVersion extends VersionInput { id: string; bookId: string; createdAt: string; kind: 'automatic' | 'manual' }
export interface BookShelfCover { page: BookPage; pageWidth: number; pageHeight: number; template: BookTemplate; binding?: BookBinding }
export interface BookSummary { id: string; title: string; createdAt: string; updatedAt: string; currentVersionId: string; versionCount: number; photoCount: number; coverPhotoId: string | null; shelfCover?: BookShelfCover | null }
export interface BookDetail { book: BookSummary; versions: BookVersion[] }
export interface CreateBookInput { title: string; template: BookTemplate; pageWidth: number; pageHeight: number; chapters: BookChapter[] }
export const templates: { value: Exclude<BookTemplate, 'draft' | 'white' | 'full' | 'pair'>; label: string }[] = [
  { value: 'gallery', label: t('画廊', 'Gallery') }, { value: 'editorial', label: t('刊物', 'Editorial') },
  { value: 'cinema', label: t('银幕', 'Cinema') }, { value: 'hiyori', label: t('日和', 'Hiyori') },
  { value: 'studio', label: t('实验室', 'Studio') }, { value: 'diary', label: t('手记', 'Diary') }, { value: 'bleed', label: t('满幅', 'Full Bleed') },
];
export function versionInput(version: BookVersion): VersionInput {
  const { label, template, pageWidth, pageHeight, pool, chapters, pages, binding } = version;
  return structuredClone({ label, template, pageWidth, pageHeight, pool, chapters, pages, ...(binding ? { binding } : {}) });
}

export const bookFontFamilies: Record<Exclude<BookCaptionStyle['font'], 'template'>, string> = {
  serif: "'Songti SC','Foliune Cover CJK',Baskerville,Georgia,serif",
  sans: "-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif",
  kai: "'Foliune Cover CJK',serif",
  mincho: "'Hiragino Mincho ProN','Songti SC',serif",
  rounded: "'Hiragino Maru Gothic ProN','PingFang SC',sans-serif",
  heiti: "'Heiti SC',SimHei,sans-serif",
  mono: "'SFMono-Regular',Menlo,Consolas,monospace",
  bodoni: "'Bodoni 72',Didot,'Songti SC',serif",
};
export const bookFontOptions: {value:BookCaptionStyle['font'];label:string}[] = [
  {value:'template',label:t('模板字体','Template')},
  { value:'serif',label:t('宋体','Serif') }, {value:'sans',label:t('现代黑体','Sans')},
  {value:'kai',label:t('霞鹜文楷','WenKai')}, {value:'mincho',label:t('明朝体','Mincho')},
  {value:'rounded',label:t('圆体','Rounded')}, {value:'heiti',label:t('黑体','Heiti')},
  {value:'mono',label:t('等宽','Mono')}, {value:'bodoni',label:t('博多尼','Bodoni')},
];
