import { t } from '../../lib/i18n.ts';
import { PLAN_JPEG_MAX_BYTES, PLAN_JPEG_MAX_EDGE, PLAN_JPEG_MAX_PIXELS, type ShootPlanInput } from '../../lib/planning-types.ts';
import type { Photo } from '../../lib/types';
import { canReadOriginal, isLocalPhoto, originalReadUrl } from '../../lib/photo-availability.ts';
import { planExportBlocks } from './plan-export-content.ts';
import { wrapPlanText } from './plan-text.ts';

const WIDTH = 828;
const MARGIN = 64;
const CONTENT_WIDTH = WIDTH - MARGIN * 2;
const IMAGE_GAP = 26;
const COLUMN_WIDTH = (CONTENT_WIDTH - IMAGE_GAP) / 2;
const MAX_IMAGE_HEIGHT = 650;
const GROUP_GAP = 64;
const DETAIL_X = MARGIN + 170;
const MAX_HEIGHT = Math.min(PLAN_JPEG_MAX_EDGE, Math.floor(PLAN_JPEG_MAX_PIXELS / WIDTH));
const FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", sans-serif';
const EDITORIAL_FONT = 'Georgia, "Songti SC", "STSong", serif';
const textStyles = {
  title: { size: 62, lineHeight: 88, weight: 600, color: '#292925', family: EDITORIAL_FONT },
  schedule: { size: 36, lineHeight: 56, weight: 600, color: '#353530' },
  location: { size: 34, lineHeight: 54, weight: 500, color: '#43433e' },
  detail: { size: 32, lineHeight: 62, weight: 400, color: '#43433e' },
  label: { size: 28, lineHeight: 62, weight: 400, color: '#6b6a63' },
  number: { size: 30, lineHeight: 58, weight: 400, color: '#77766e', family: EDITORIAL_FONT, italic: true },
  group: { size: 36, lineHeight: 58, weight: 600, color: '#292925' },
  description: { size: 28, lineHeight: 48, weight: 400, color: '#77766e' },
} as const;
type TextStyle = { size: number; lineHeight: number; weight: number; color: string; family?: string; italic?: boolean };
function textFont(style: TextStyle) { return `${style.italic ? 'italic ' : ''}${style.weight} ${style.size}px ${style.family ?? FONT}`; }
type TextBlock = { kind: 'text'; value: string; x: number; y: number; style: TextStyle };
type ImageBlock = { kind: 'image'; photo: Photo; x: number; y: number; width: number; height: number };
type RuleBlock = { kind: 'rule'; x: number; y: number };
type Block = TextBlock | ImageBlock | RuleBlock;
type Row = { blocks: Block[]; height: number };
type Group = { rows: Row[]; gap: number };
type PageRow = { row: Row; group: number };
type Page = { rows: PageRow[]; blocks: Block[]; height: number };
export type PlanJpegPage = { bytes: Uint8Array; index: number; multiple: boolean };

async function loadOriginal(photo: Photo): Promise<HTMLImageElement> {
  const name = photo.title || photo.originalName;
  if (!canReadOriginal(photo) || !photo.originalUrl) throw new Error(isLocalPhoto(photo)
    ? t(`参考图“${name}”找不到源文件。`, `Source file missing for reference photo “${name}”.`)
    : t(`参考图“${name}”原图缺失，请重新定位后导出。`, `Relink the missing original for reference photo “${name}” before exporting.`));
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = originalReadUrl(photo, crypto.randomUUID());
  try {
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('Invalid image dimensions');
    return image;
  } catch { image.src = ''; throw new Error(isLocalPhoto(photo)
    ? t(`参考图“${name}”找不到源文件或无法读取。`, `Could not find or read the source file for reference photo “${name}”.`)
    : t(`参考图“${name}”无法解码，未导出长图。`, `Could not decode reference photo “${name}”. Export failed.`)); }
}

async function measureGroups(context: CanvasRenderingContext2D, plan: ShootPlanInput, photos: Photo[]): Promise<Group[]> {
  const map = new Map(photos.map((photo) => [photo.id, photo]));
  const groups: Group[] = [];
  const header: Row[] = [];
  let hasDetails = false;
  function textRows(value: string, style: TextStyle, x = MARGIN): Row[] {
    context.font = textFont(style);
    return wrapPlanText(context, value, WIDTH - MARGIN - x).map((line) => ({
      height: style.lineHeight, blocks: [{ kind: 'text', value: line, x, y: 0, style }],
    }));
  }
  for (const block of planExportBlocks(plan)) {
    if (block.kind === 'text') {
      if (block.role === 'detail') {
        if (!hasDetails && header.length) header.push({ blocks: [], height: 36 });
        hasDetails = true;
        const rows = textRows(block.value, textStyles.detail, DETAIL_X);
        rows[0].blocks.unshift({ kind: 'text', value: block.label, x: MARGIN, y: 1, style: textStyles.label });
        header.push(...rows);
      } else {
        header.push(...textRows(block.value, textStyles[block.role]));
        if (block.role === 'title') header.push({ blocks: [], height: 20 });
      }
      continue;
    }
    const heading: Row[] = block.title ? textRows(block.title, textStyles.group, MARGIN + 56) : [{ blocks: [], height: textStyles.group.lineHeight }];
    heading[0].blocks.unshift({ kind: 'text', value: block.number, x: MARGIN, y: 3, style: textStyles.number });
    const rows: Row[] = [{ blocks: [{ kind: 'rule', x: MARGIN, y: 0 }], height: 36 }, ...heading];
    if (block.description) rows.push(...textRows(block.description, textStyles.description, MARGIN + 56));
    if (block.references.length) rows.push({ blocks: [], height: 40 });
    let pending: { photo: Photo; ratio: number }[] = [];
    function flush() {
      if (!pending.length) return;
      const paired = pending.length === 2;
      const availableWidth = paired ? CONTENT_WIDTH - IMAGE_GAP : (pending[0].ratio > 1 ? CONTENT_WIDTH : COLUMN_WIDTH);
      const height = Math.min(MAX_IMAGE_HEIGHT, availableWidth / pending.reduce((sum, image) => sum + image.ratio, 0));
      const widths = pending.map((image) => image.ratio * height);
      let x = MARGIN + (CONTENT_WIDTH - widths.reduce((sum, width) => sum + width, 0) - (paired ? IMAGE_GAP : 0)) / 2;
      const images: ImageBlock[] = pending.map((image, index) => {
        const block: ImageBlock = { kind: 'image', photo: image.photo, x, y: 0, width: widths[index], height };
        x += block.width + IMAGE_GAP;
        return block;
      });
      rows.push({ blocks: images, height: height + IMAGE_GAP });
      pending = [];
    }
    for (const reference of block.references) {
      const photo = map.get(reference.photoId);
      if (!photo) throw new Error(t('策划中的参考图记录缺失，请移除缺失引用后导出。', 'Remove missing reference photos from the plan before exporting.'));
      const image = await loadOriginal(photo);
      try {
        const landscape = image.naturalWidth > image.naturalHeight;
        if (landscape) flush();
        pending.push({ photo, ratio: image.naturalWidth / image.naturalHeight });
        if (landscape || pending.length === 2) flush();
      } finally { image.src = ''; }
    }
    flush();
    if (rows.at(-1)?.blocks.some((item) => item.kind === 'image')) rows[rows.length - 1].height -= IMAGE_GAP;
    groups.push({ rows, gap: GROUP_GAP });
  }
  if (header.length) groups.unshift({ rows: header, gap: 0 });
  return groups;
}

function makePage(rows: PageRow[]): Page {
  const blocks: Block[] = [];
  let y = MARGIN;
  rows.forEach(({ row, group }, index) => {
    if (index && rows[index - 1].group !== group) y += GROUP_GAP;
    for (const block of row.blocks) blocks.push({ ...block, y: block.y + y });
    y += row.height;
  });
  return { rows, blocks, height: Math.max(320, Math.ceil(y + MARGIN)) };
}

function paginate(groups: Group[]): Page[] {
  const pages: Page[] = [];
  let rows: PageRow[] = [];
  let height = MARGIN * 2;
  function finish() { pages.push(makePage(rows)); rows = []; height = MARGIN * 2; }
  for (const [groupIndex, group] of groups.entries()) {
    const groupId = group.gap ? groupIndex : -1;
    const groupHeight = group.rows.reduce((sum, row) => sum + row.height, 0);
    const capacity = MAX_HEIGHT - MARGIN * 2;
    if (rows.length && groupHeight <= capacity && height + group.gap + groupHeight > MAX_HEIGHT) finish();
    for (const [index, row] of group.rows.entries()) {
      let required = row.height;
      if (index === 0) {
        const firstImage = group.rows.findIndex((item) => item.blocks.some((entry) => entry.kind === 'image'));
        const headingEnd = firstImage < 0 ? Math.min(2, group.rows.length) : firstImage + 1;
        const openingHeight = group.rows.slice(0, headingEnd).reduce((sum, item) => sum + item.height, 0);
        if (openingHeight <= capacity) required = openingHeight;
      }
      const gap = rows.length && rows.at(-1)!.group !== groupId ? group.gap : 0;
      if (rows.length && height + gap + required > MAX_HEIGHT) finish();
      if (rows.length && rows.at(-1)!.group !== groupId) height += group.gap;
      rows.push({ row, group: groupId }); height += row.height;
    }
  }
  if (rows.length || !pages.length) finish();
  return pages;
}

function splitPage(page: Page): Page[] {
  let boundaries = page.rows.flatMap((entry, index) => index && page.rows[index - 1].group !== -1 && entry.group !== page.rows[index - 1].group ? [index] : []);
  if (!boundaries.length) boundaries = page.rows.flatMap((entry, index) => index && entry.row.blocks.some((block) => block.kind === 'image') ? [index] : []);
  if (!boundaries.length) boundaries = page.rows.map((_, index) => index).slice(1);
  if (!boundaries.length) throw new Error(t('单行长图编码结果超过 64MiB，未能导出。', 'A single image row exceeds 64 MiB. Export failed.'));
  const boundarySet = new Set(boundaries);
  const midpoint = page.height / 2;
  let split = boundaries[0];
  let distance = Infinity;
  let height = MARGIN;
  for (let index = 1; index < page.rows.length; index++) {
    height += page.rows[index - 1].row.height;
    if (boundarySet.has(index) && Math.abs(height - midpoint) < distance) { split = index; distance = Math.abs(height - midpoint); }
  }
  return [makePage(page.rows.slice(0, split)), makePage(page.rows.slice(split))];
}

/** Yield one encoded page at a time; decoded originals and the canvas are released before yielding. */
export async function* renderPlanJpegs(plan: ShootPlanInput, photos: Photo[]): AsyncGenerator<PlanJpegPage> {
  await document.fonts.ready;
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  try {
    if (!context) throw new Error(t('当前环境无法创建长图画布。', 'Could not create a canvas for the shoot plan JPEG.'));
    const pages = paginate(await measureGroups(context, plan, photos));
    let multiple = pages.length > 1;
    let index = 0;
    while (pages.length) {
      const page = pages.shift()!;
      canvas.width = WIDTH; canvas.height = page.height;
      context.fillStyle = '#f9f8f5'; context.fillRect(0, 0, WIDTH, page.height);
      context.textBaseline = 'top';
      for (const block of page.blocks) {
        if (block.kind === 'rule') {
          context.fillStyle = '#dcdad5'; context.fillRect(block.x, block.y, CONTENT_WIDTH, 1);
        } else if (block.kind === 'text') {
          context.font = textFont(block.style);
          context.fillStyle = block.style.color; context.fillText(block.value, block.x, block.y);
        } else {
          const image = await loadOriginal(block.photo);
          try { context.drawImage(image, block.x, block.y, block.width, block.height); }
          finally { image.src = ''; }
        }
      }
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value)
        : reject(new Error(t('长图编码失败，请重试。', 'Could not encode the JPEG. Try again.'))), 'image/jpeg', 0.66));
      canvas.width = 0; canvas.height = 0;
      if (blob.type !== 'image/jpeg') throw new Error(t('当前环境无法编码 JPEG 长图，未导出文件。', 'This environment cannot encode JPEG images. No file was exported.'));
      if (blob.size > PLAN_JPEG_MAX_BYTES) { pages.unshift(...splitPage(page)); multiple = true; continue; }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      yield { bytes, index: ++index, multiple };
    }
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'SecurityError') throw new Error(t('原图读取权限不足，无法生成完整长图。', 'Permission to read the originals is required to export the full JPEG.'));
    throw cause;
  } finally { canvas.width = 0; canvas.height = 0; }
}
