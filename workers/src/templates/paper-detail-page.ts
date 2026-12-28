import type { Paper, Issue } from '../types';
import { layout, escapeHtml, escapeAttr } from './layout';
import { breadcrumb } from './components/breadcrumb';
import { issueCard } from './components/issue-card';
import { pagination } from './components/pagination';

const ISSUES_PER_PAGE = 12;
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function paperDetailPage(
  paper: Paper,
  issues: Issue[],
  total: number,
  opts: { year?: number; month?: number; page?: number; sort?: string; mode: 'years' | 'months' | 'issues' },
): string {
  const { year, month, page = 1, sort = 'date-asc', mode } = opts;

  // Breadcrumbs
  const crumbItems: { label: string; href?: string }[] = [
    { label: 'Papers', href: '/papers' },
  ];
  if (mode === 'years') {
    crumbItems.push({ label: paper.title });
  } else if (mode === 'months') {
    crumbItems.push({ label: paper.title, href: `/papers/${paper.slug}` });
    crumbItems.push({ label: String(year) });
  } else {
    crumbItems.push({ label: paper.title, href: `/papers/${paper.slug}` });
    if (year) crumbItems.push({ label: String(year), href: `/papers/${paper.slug}?year=${year}` });
    if (month) crumbItems.push({ label: MONTH_NAMES[month - 1] });
  }
  const crumbs = breadcrumb(crumbItems);

  // Contextual search placeholder
  const shortName = paper.title.split(' ').slice(0, 3).join(' ');
  let searchPlaceholder = `Search the ${shortName}...`;
  let searchRestriction = `paper=${paper.slug}`;
  if (year) {
    searchPlaceholder = `Search the ${shortName}, ${year}...`;
    searchRestriction += `&from=${year}&to=${year}`;
  }
  if (year && month) {
    searchPlaceholder = `Search the ${shortName}, ${MONTH_NAMES[month - 1]} ${year}...`;
  }

  const searchBar = `
    <form action="/search" method="get" class="paper-search-form">
      <input type="hidden" name="paper" value="${escapeAttr(paper.slug)}">
      ${year ? `<input type="hidden" name="from" value="${year}"><input type="hidden" name="to" value="${year}">` : ''}
      <input type="search" name="q" placeholder="${escapeAttr(searchPlaceholder)}" class="search-input" aria-label="${escapeAttr(searchPlaceholder)}">
      <button type="submit" class="search-button">Search</button>
    </form>
  `;

  // Year range
  const years = paper.first_date?.slice(0, 4) ?? '';
  const yearsEnd = paper.last_date?.slice(0, 4) ?? '';
  const dateRange = years && yearsEnd ? `${years}\u2013${yearsEnd}` : '';

  // Grid content depends on mode
  let gridHtml = '';
  let controlsHtml = '';

  if (mode === 'years') {
    // Cover cards with year overlay
    gridHtml = issues.map((issue) => {
      const href = `/papers/${paper.slug}?year=${issue.year}`;
      const thumb = issue.thumbnail_url ?? '';
      return `<a href="${escapeAttr(href)}" class="browse-card">
        <div class="browse-card-img">
          ${thumb ? `<img src="${escapeAttr(thumb)}" alt="${issue.year}" loading="lazy">` : '<div class="browse-card-placeholder"></div>'}
        </div>
        <div class="browse-card-label">${issue.year}</div>
      </a>`;
    }).join('');
    controlsHtml = '';
  } else if (mode === 'months') {
    // Cover cards with month overlay
    gridHtml = issues.map((issue) => {
      const href = `/papers/${paper.slug}?year=${year}&month=${issue.month}`;
      const thumb = issue.thumbnail_url ?? '';
      return `<a href="${escapeAttr(href)}" class="browse-card">
        <div class="browse-card-img">
          ${thumb ? `<img src="${escapeAttr(thumb)}" alt="${MONTH_SHORT[issue.month - 1]} ${year}" loading="lazy">` : '<div class="browse-card-placeholder"></div>'}
        </div>
        <div class="browse-card-label">${MONTH_SHORT[issue.month - 1]}</div>
      </a>`;
    }).join('');
    controlsHtml = '';
  } else {
    // Normal issue cards with pagination
    const baseUrl = buildBaseUrl(paper.slug, year, month);
    const sortOther = sort === 'date-asc' ? 'date-desc' : 'date-asc';
    const sortLabel = sort === 'date-asc' ? 'Oldest first' : 'Newest first';
    const sortToggleUrl = buildBaseUrl(paper.slug, year, month, sortOther);

    gridHtml = issues.map((i) => issueCard(i, paper.title, paper.slug)).join('');
    controlsHtml = `
      <p class="paper-detail-count">${total.toLocaleString()} issue${total !== 1 ? 's' : ''}</p>
      <a href="${sortToggleUrl}&sort=${sortOther}" class="sort-toggle">${sortLabel}</a>
    `;
  }

  const paginationHtml = mode === 'issues'
    ? pagination(buildBaseUrl(paper.slug, year, month), page, total, ISSUES_PER_PAGE)
    : '';

  // Compact header for drill-down views vs full header for overview
  const showDescription = mode === 'years' && paper.description;
  const subheading = mode === 'months' && year ? String(year)
    : mode === 'issues' && year && month ? `${MONTH_NAMES[month - 1]} ${year}`
    : null;

  const content = `
    ${crumbs}
    <div class="paper-detail-header">
      <div class="paper-detail-title-block">
        <h1>${escapeHtml(paper.title)}${subheading ? `, <span class="paper-detail-sub">${subheading}</span>` : ''}</h1>
        ${!subheading && paper.location ? `<p class="paper-detail-location">${escapeHtml(paper.location)}</p>` : ''}
        ${!subheading ? `<p class="paper-detail-meta">${dateRange ? `${dateRange} \u00B7 ` : ''}${paper.issue_count.toLocaleString()} issues</p>` : ''}
        ${!subheading && paper.image_source ? `<p class="paper-detail-source">Digitized pages provided by ${paper.image_source}.</p>` : ''}
      </div>
      <div class="paper-detail-search">${searchBar}</div>
    </div>
    ${showDescription ? `<div class="paper-about">
      <div class="paper-about-text">${paper.description}</div>
    </div>` : ''}
    ${controlsHtml ? `<div class="paper-detail-controls">${controlsHtml}</div>` : ''}
    <div class="${mode === 'issues' ? 'issue-grid' : 'browse-grid'}">
      ${gridHtml || '<p class="no-results">No issues found.</p>'}
    </div>
    ${paginationHtml}
  `;

  const description = `Browse ${paper.issue_count.toLocaleString()} issues of ${paper.title}${paper.location ? `, ${paper.location}` : ''}${dateRange ? ` (${dateRange})` : ''}.`;

  return layout(
    {
      title: year && month ? `${paper.title} — ${MONTH_NAMES[month - 1]} ${year}` : year ? `${paper.title} — ${year}` : paper.title,
      description,
      ogImage: paper.thumbnail_url ?? undefined,
      canonicalUrl: `https://dangerouspress.org/papers/${paper.slug}`,
      bodyClass: 'paper-detail-page',
    },
    content,
  );
}

function buildBaseUrl(slug: string, year?: number, month?: number, sort?: string): string {
  const params: string[] = [];
  if (year) params.push(`year=${year}`);
  if (month) params.push(`month=${month}`);
  if (sort) params.push(`sort=${sort}`);
  return `/papers/${slug}${params.length ? '?' + params.join('&') : ''}`;
}
