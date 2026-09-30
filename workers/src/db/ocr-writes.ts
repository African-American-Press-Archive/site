/**
 * ocr-writes.ts — Writes to the contentless ocr_search index (schema v2).
 * There are no triggers: pages.has_text and ocr_search must be updated together.
 */
import { facetTokens } from '../lib/ocr-text';

export interface IndexablePage {
  id: number;
  paper_slug: string;
  year: number;
}

/** Index (or re-index) a page's text. */
export async function setPageText(db: D1Database, page: IndexablePage, text: string): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM ocr_search WHERE rowid = ?').bind(page.id),
    db.prepare('INSERT INTO ocr_search(rowid, ocr_text, facets) VALUES (?, ?, ?)')
      .bind(page.id, text, facetTokens(page.paper_slug, page.year)),
    db.prepare('UPDATE pages SET has_text = 1 WHERE id = ?').bind(page.id),
  ]);
}

/** Flag a duplicate scan and drop it from search. */
export async function markDuplicate(db: D1Database, pageId: number): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM ocr_search WHERE rowid = ?').bind(pageId),
    db.prepare('UPDATE pages SET is_duplicate = 1, has_text = 0 WHERE id = ?').bind(pageId),
  ]);
}
