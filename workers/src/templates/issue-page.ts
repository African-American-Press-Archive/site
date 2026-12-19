import type { Paper, Issue, IssueNote, Page } from '../types';
import { layout, escapeHtml, escapeAttr } from './layout';
import { breadcrumb } from './components/breadcrumb';
import { formatDateLong, formatDateMedium } from './components/date-fmt';

// Archive names for issues.source_url hosts, used in the "View this issue at" link
const SOURCE_NAMES: Record<string, string> = {
  'www.loc.gov': 'the Library of Congress',
  'gahistoricnewspapers.galileo.usg.edu': 'the Digital Library of Georgia',
  'newspapers.digitalnc.org': 'DigitalNC',
};

function sourceLink(url: string | null): string {
  if (!url) return '';
  let name: string;
  try {
    name = SOURCE_NAMES[new URL(url).hostname] ?? 'the original archive';
  } catch {
    return '';
  }
  return `<p class="issue-source"><a href="${escapeAttr(url)}" target="_blank" rel="noopener">View this issue at ${name} \u2197</a></p>`;
}

const NOTE_LABELS: Record<IssueNote['kind'], string> = {
  misdated: 'Date',
  missing_pages: 'Missing pages',
  damaged: 'Damaged pages',
  other: 'Note',
};

// issues.missing_pages lists missing printed pages; '?' stands for a missing page whose
// number isn't known, e.g. '1,?' = the front page and one other page
function parseMissingPages(value: string | null): number[] {
  if (!value) return [];
  return value.split(',').map((s) => parseInt(s, 10)).filter((n) => n > 0);
}

function countUnknown(value: string | null): number {
  return value ? value.split(',').filter((s) => s.trim() === '?').length : 0;
}

const COUNT_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

function joinWords(words: string[]): string {
  return words.length < 3 ? words.join(' and ')
    : `${words.slice(0, -1).join(', ')}, and ${words[words.length - 1]}`;
}

function describeMissing(nums: number[], unknown: number): string {
  const count = COUNT_WORDS[unknown] ?? String(unknown);
  if (!nums.length) {
    return unknown === 1 ? 'One page was not filmed; which one is not known.'
      : `${count[0].toUpperCase()}${count.slice(1)} pages were not filmed; which ones is not known.`;
  }
  // Collapse runs of three or more into ranges: [1,2,3,4,9] -> "1–4" and "9"
  const runs: number[][] = [];
  for (const n of nums) {
    const last = runs[runs.length - 1];
    if (last && n === last[last.length - 1] + 1) last.push(n); else runs.push([n]);
  }
  const words = runs.flatMap((r) => (r.length >= 3 ? [`${r[0]}–${r[r.length - 1]}`] : r.map(String)));
  const front = nums[0] === 1 ? (runs[0].length >= 3 ? ', including the front page,' : '') : '';
  if (nums[0] === 1 && runs[0].length < 3) words[0] = '1 (the front page)';
  const head = `${nums.length === 1 ? 'Page' : 'Pages'} ${joinWords(words)}${front}`;
  if (!unknown) return `${head} ${nums.length === 1 ? 'was' : 'were'} not filmed.`;
  return `${head} and ${count} other page${unknown === 1 ? '' : 's'} were not filmed.`;
}

// Condition notes: the missing-pages line is generated from issues.missing_pages; the
// rest come from issue_notes (misdated mastheads, damage, other details)
function issueNotes(missingPages: string | null, rows: IssueNote[]): string {
  const missing = parseMissingPages(missingPages);
  const unknown = countUnknown(missingPages);
  const notes: IssueNote[] = missing.length || unknown
    ? [{ kind: 'missing_pages', note: describeMissing(missing, unknown) }, ...rows] : rows;
  if (!notes.length) return '';
  const items = notes.map((n) =>
    `<li><strong>${NOTE_LABELS[n.kind] ?? NOTE_LABELS.other}:</strong> ${escapeHtml(n.note)}</li>`
  ).join('');
  return `<aside class="issue-notes"><h2>About this issue</h2><ul>${items}</ul></aside>`;
}

export function issuePage(
  paper: Paper,
  issue: Issue,
  pages: Page[],
  prev: Issue | null,
  next: Issue | null,
  pageNum: number = 1,
  notes: IssueNote[] = [],
): string {
  const displayDate = formatDateLong(issue.date);
  const displayDateMedium = formatDateMedium(issue.date);

  const crumbs = breadcrumb([
    { label: 'Papers', href: '/papers' },
    { label: paper.title, href: `/papers/${paper.slug}` },
    { label: displayDateMedium },
  ]);

  // Preserve search query for deep-linking into viewer
  const queryParam = typeof globalThis !== 'undefined' ? '' : '';

  // Page cards — playing-card sized thumbnails in a grid. Labels use the printed page
  // number when recorded. If pages are missing and a scan's printed number isn't known,
  // it is labeled by scan position instead of claiming a page number.
  const missing = parseMissingPages(issue.missing_pages);
  const mapped = pages.every((p) => p.printed_page != null);
  const cards = pages.map((p) => {
    const thumb = p.thumbnail_url ?? p.image_url;
    const label = p.printed_page != null ? `Page ${p.printed_page}`
      : issue.missing_pages ? `Scan ${p.page_num}` : `Page ${p.page_num}`;
    return {
      key: p.printed_page ?? p.page_num,
      html: `<a href="/papers/${paper.slug}/${issue.date}?page=${p.page_num}" class="issue-page-card" data-page="${p.page_num}" data-image-url="${escapeAttr(p.image_url)}">
      <div class="issue-page-card-img">
        <img src="${escapeAttr(thumb)}" alt="${label}" loading="lazy">
      </div>
      <span class="issue-page-card-label">${label}</span>
    </a>`,
    };
  });
  // Placeholders sit at their printed position when every scan is mapped; otherwise a
  // missing front page goes first and other missing pages go last. They use their own
  // class so viewer.js (which collects .issue-page-card) skips them.
  for (const m of missing) {
    cards.push({
      key: mapped ? m - 0.5 : m === 1 ? 0 : Infinity,
      html: `<div class="issue-page-missing"><div class="issue-page-missing-img">Not filmed</div><span class="issue-page-card-label">Page ${m}</span></div>`,
    });
  }
  const pageCards = cards.sort((a, b) => a.key - b.key).map((c) => c.html).join('');

  // OCR text for SEO (hidden, accessible to crawlers)
  const allOcrText = pages
    .filter((p) => p.ocr_text)
    .map((p) => p.ocr_text)
    .join('\n\n');
  const ocrHtml = allOcrText
    ? `<details class="ocr-text-seo" data-nosnippet><summary class="ocr-text-seo-toggle">Page text (machine-generated)</summary><div class="ocr-text-seo-content">${escapeHtml(allOcrText)}</div></details>`
    : '';

  // Prev/next navigation
  const prevHtml = prev
    ? `<a href="/papers/${paper.slug}/${prev.date}" class="issue-nav-link prev">\u2190 ${formatDateMedium(prev.date)}</a>`
    : '<span class="issue-nav-link prev disabled"></span>';
  const nextHtml = next
    ? `<a href="/papers/${paper.slug}/${next.date}" class="issue-nav-link next">${formatDateMedium(next.date)} \u2192</a>`
    : '<span class="issue-nav-link next disabled"></span>';

  const content = `
    ${crumbs}
    <div class="issue-header">
      <div class="issue-header-text">
        <h1>${escapeHtml(paper.title)}</h1>
        <p class="issue-date">${displayDate}</p>
        ${paper.location ? `<p class="issue-location">${escapeHtml(paper.location)}</p>` : ''}
        <p class="issue-meta">${issue.page_count} page${issue.page_count !== 1 ? 's' : ''}</p>
        ${sourceLink(issue.source_url)}
      </div>
    </div>
    ${issueNotes(issue.missing_pages, notes)}
    <div class="issue-page-grid">
      ${pageCards}
    </div>
    <nav class="issue-nav">
      ${prevHtml}
      <a href="/papers/${escapeAttr(paper.slug)}" class="issue-nav-link paper-link">All issues</a>
      ${nextHtml}
    </nav>
    ${ocrHtml}
    <button id="open-viewer" class="open-viewer-btn hidden" data-initial-page="${pageNum}"></button>
    <script src="/porter.js" defer></script>
    <script src="/viewer.js" defer></script>
  `;

  const ogImage = pages[0]?.thumbnail_url ?? pages[0]?.image_url ?? paper.thumbnail_url ?? undefined;
  const description = `${paper.title}, ${displayDate}. ${issue.page_count} pages. ${issue.ocr_excerpt ? issue.ocr_excerpt.slice(0, 120) + '\u2026' : ''}`;
  const canonicalUrl = `https://dangerouspress.org/papers/${paper.slug}/${issue.date}`;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: `${paper.title} \u2014 ${displayDate}`,
    datePublished: issue.date,
    isPartOf: {
      '@type': 'Periodical',
      name: paper.title,
    },
    publisher: {
      '@type': 'Organization',
      name: paper.title,
    },
    url: canonicalUrl,
    ...(ogImage ? { image: ogImage } : {}),
    ...(issue.ocr_excerpt ? { description: issue.ocr_excerpt } : {}),
  };

  return layout(
    {
      title: `${paper.title} \u2014 ${displayDateMedium}`,
      description,
      ogImage,
      canonicalUrl,
      jsonLd,
      bodyClass: 'issue-page',
    },
    content,
  );
}
