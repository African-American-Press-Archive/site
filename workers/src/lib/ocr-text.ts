/**
 * ocr-text.ts — Page OCR text lives in R2 as the per-page OCR JSON, next to the image.
 * D1 only holds the FTS index (see src/db/schema-v2.sql).
 */

interface OcrRegion {
  bbox: number[];
  text: string;
  status: string;
}

export interface OcrData {
  width: number;
  height: number;
  regions: OcrRegion[];
  is_duplicate?: boolean;
}

const IMAGE_HOST = 'https://pages.dangerouspress.org/';

/** Page text as indexed: ok regions, trimmed, one per line. */
export function extractText(data: OcrData | null): string {
  if (!data || !data.regions) return '';
  return data.regions
    .filter((r) => r.status === 'ok' && r.text?.trim())
    .map((r) => r.text.trim())
    .join('\n');
}

export function imageUrlToR2Key(imageUrl: string): string {
  return imageUrl.replace(IMAGE_HOST, '').replace(/\.jpg$/, '.json');
}

export function r2KeyToImageUrl(key: string): string {
  return IMAGE_HOST + key.replace(/\.json$/, '.jpg');
}

export async function fetchOcrData(r2: R2Bucket, imageUrl: string): Promise<OcrData | null> {
  const obj = await r2.get(imageUrlToR2Key(imageUrl));
  if (!obj) return null;
  try {
    return await obj.json<OcrData>();
  } catch {
    return null;
  }
}

export async function fetchPageText(r2: R2Bucket, imageUrl: string): Promise<string> {
  return extractText(await fetchOcrData(r2, imageUrl));
}

// Date-ordered page ids: rowid order in ocr_search is publication order.
// Keep in sync with page_id() in scripts/rebuild/build.py.
const EPOCH_MS = Date.UTC(1800, 0, 1);
export const SLOTS_PER_DAY = 4096;

export function dayNumber(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - EPOCH_MS) / 86400000);
}

/** First and one-past-last page id for a date. */
export function pageIdRange(date: string): [number, number] {
  const base = dayNumber(date) * SLOTS_PER_DAY;
  return [base, base + SLOTS_PER_DAY];
}

/** FTS facet tokens for a page, e.g. "pchicagodefender y1925". */
export function facetTokens(paperSlug: string, year: number): string {
  return `${paperFacet(paperSlug)} ${yearFacet(year)}`;
}

export function paperFacet(slug: string): string {
  return 'p' + slug.replace(/-/g, '');
}

export function yearFacet(year: number): string {
  return 'y' + year;
}
