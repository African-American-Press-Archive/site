/** Archive year range — update these when the collection expands */
export const MIN_YEAR = 1900;
export const MAX_YEAR = 1930;
export const YEAR_LABEL = `${MIN_YEAR}\u2013${MAX_YEAR}`;

export interface Env {
  DB: D1Database;
  R2: R2Bucket;
  ASSETS: Fetcher;
  /** Worker secret for the /admin routes that write (src/lib/admin-auth.ts) */
  ADMIN_TOKEN?: string;
}

export interface Paper {
  slug: string;
  title: string;
  location: string | null;
  issue_count: number;
  first_date: string | null;
  last_date: string | null;
  thumbnail_url: string | null;
  description: string | null;
  description_source: string | null;
  image_source: string | null;
}

export interface Issue {
  id: string;
  paper_slug: string;
  date: string;
  year: number;
  month: number;
  seq: number;
  page_count: number;
  thumbnail_url: string | null;
  ocr_excerpt: string | null;
  source_url: string | null;
  /** Printed pages missing from the scans, e.g. '1' or '5,6'. */
  missing_pages: string | null;
}

export interface IssueNote {
  kind: 'misdated' | 'missing_pages' | 'damaged' | 'other';
  note: string;
}

export interface Page {
  id: number;
  issue_id: string;
  paper_slug: string;
  year: number;
  page_num: number;
  image_url: string;
  thumbnail_url: string | null;
  /** 1 = text is indexed in ocr_search (the text itself is in R2). */
  has_text: number;
  is_duplicate: number;
  /** Page number as printed, when recorded; otherwise page_num is assumed. */
  printed_page: number | null;
  /** Filled from R2 by handlers that display page text; not a D1 column. */
  ocr_text?: string | null;
}

export interface SearchResult {
  excerpt: string;
  issue_id: string;
  date: string;
  thumbnail_url: string | null;
  ocr_excerpt: string | null;
  paper_slug: string;
  page_num: number;
  printed_page: number | null;
  paper_title: string;
  location: string | null;
}

export interface SearchFilters {
  fromYear?: number;
  toYear?: number;
  papers?: string[];
  sort?: 'relevance' | 'date-asc' | 'date-desc';
  page?: number;
}

export interface YearStat {
  year: number;
  count: number;
}
