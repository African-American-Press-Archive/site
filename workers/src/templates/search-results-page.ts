import type { SearchResult, SearchFilters } from '../types';
import { MIN_YEAR, MAX_YEAR, YEAR_LABEL } from '../types';
import { layout, escapeHtml, escapeAttr } from './layout';
import { pagination } from './components/pagination';

const ITEMS_PER_PAGE = 20;

function formatDate(dateStr: string): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[month - 1]} ${day}, ${year}`;
}

function buildSearchUrl(
  query: string,
  filters: SearchFilters,
  overrides: Partial<SearchFilters & { q: string }> = {},
): string {
  const params = new URLSearchParams();
  const q = overrides.q ?? query;
  if (q) params.set('q', q);
  const from = overrides.fromYear ?? filters.fromYear;
  const to = overrides.toYear ?? filters.toYear;
  if (from && from !== MIN_YEAR) params.set('from', String(from));
  if (to && to !== MAX_YEAR) params.set('to', String(to));
  const papers = overrides.papers ?? filters.papers;
  if (papers && papers.length > 0) papers.forEach((p) => params.append('paper', p));
  const sort = overrides.sort ?? filters.sort;
  if (sort && sort !== 'relevance') params.set('sort', sort);
  const page = overrides.page ?? filters.page;
  if (page && page > 1) params.set('page', String(page));
  return `/search?${params.toString()}`;
}

function resultCard(result: SearchResult, query: string): string {
  const issueUrl = `/papers/${result.paper_slug}/${result.date}`;
  const dateLabel = formatDate(result.date);
  const thumb = result.thumbnail_url
    ? `<a href="${escapeAttr(issueUrl)}" class="search-result-thumb">
        <img src="${escapeAttr(result.thumbnail_url)}" alt="${escapeAttr(result.paper_title)} ${dateLabel}" loading="lazy">
       </a>`
    : '';

  return `<article class="search-result-card">
  ${thumb}
  <div class="search-result-body">
    <div class="search-result-meta">
      <a href="${escapeAttr(issueUrl)}" class="search-result-title">${escapeHtml(result.paper_title)}</a>
      <span class="search-result-date">${escapeHtml(dateLabel)}</span>
      ${result.location ? `<span class="search-result-location">${escapeHtml(result.location)}</span>` : ''}
      <span class="search-result-page">p.${result.printed_page ?? result.page_num}</span>
    </div>
    <p class="search-result-excerpt">${result.excerpt}</p>
    <a href="${escapeAttr(issueUrl)}?page=${result.page_num}&q=${encodeURIComponent(query)}" class="search-result-link">View page →</a>
  </div>
</article>`;
}

export function searchResultsPage(
  query: string,
  results: SearchResult[],
  total: number,
  filters: SearchFilters,
  paperCounts: Map<string, { title: string; count: number }>,
  allPapers: Array<{ slug: string; title: string }>,
  yearCounts: { year: number; count: number }[] = [],
  facetsCapped = false,
  totalCapped = false,
  notice: { sort?: SearchFilters['sort']; droppedWords?: string[]; stopwordsOnly?: boolean } = {},
): string {
  const { fromYear = MIN_YEAR, toYear = MAX_YEAR, papers: selectedPapers = [], page = 1 } = filters;
  // The sort actually applied (stopword-only searches fall back to date order)
  const sort = notice.sort ?? filters.sort ?? 'relevance';

  const baseSearchUrl = buildSearchUrl(query, filters, { page: 1 });

  // Build year histogram — always show all years
  const yearMap = new Map(yearCounts.map((y) => [y.year, y.count]));
  const maxCount = Math.max(1, ...yearCounts.map((y) => y.count));
  const allYears = Array.from({ length: MAX_YEAR - MIN_YEAR + 1 }, (_, i) => MIN_YEAR + i);
  const histogramBars = allYears.map((year) => {
    const count = yearMap.get(year) ?? 0;
    const heightPct = count > 0 ? Math.max(4, Math.round((count / maxCount) * 50)) : 0;
    const inRange = year >= fromYear && year <= toYear;
    const activeClass = inRange ? 'year-bar-active' : 'year-bar-dim';
    const tooltip = count > 0 ? `${year}: ${count} result${count !== 1 ? 's' : ''}` : `${year}: 0`;
    return `<div class="year-bar-col ${activeClass}" title="${tooltip}" data-year="${year}">
      <div class="year-bar" style="height:${heightPct}px"></div>
    </div>`;
  }).join('');

  const yearLabels = allYears
    .filter((y) => y % 5 === 0 || y === MAX_YEAR)
    .map((y) => `<span class="year-label">${y}</span>`)
    .join('');

  // Sidebar: date range histogram + hidden inputs
  const dateRangeSidebar = `<div class="filter-section">
  <h3 class="filter-heading">Date Range</h3>
  <div class="year-histogram">
    ${facetsCapped
      ? `<p class="filter-note">Too many matches to chart by year. Add words or narrow the date range.</p>`
      : `<div class="year-histogram-bars">${histogramBars}</div>
    <div class="year-histogram-labels">${yearLabels}</div>`}
    <div class="year-histogram-range">
      <input type="range" id="from-year-range" min="${MIN_YEAR}" max="${MAX_YEAR}" value="${fromYear}" class="year-range-input">
      <input type="range" id="to-year-range" min="${MIN_YEAR}" max="${MAX_YEAR}" value="${toYear}" class="year-range-input">
    </div>
    <div class="year-range-display">
      <span id="from-year-display">${fromYear}</span> – <span id="to-year-display">${toYear}</span>
    </div>
  </div>
  <input type="hidden" id="from-year" name="from" value="${fromYear}">
  <input type="hidden" id="to-year" name="to" value="${toYear}">
</div>`;

  // Sort — standalone links above the filter form (instant, no Apply needed)
  const sortOptions = [
    { value: 'relevance', label: 'Best' },
    { value: 'date-desc', label: 'Newest' },
    { value: 'date-asc', label: 'Oldest' },
  ];
  const sortLinks = sortOptions.map((opt) => {
    const active = sort === opt.value ? ' filter-sort-btn--active' : '';
    const href = buildSearchUrl(query, filters, { sort: opt.value as any, page: 1 });
    return `<a href="${escapeAttr(href)}" class="filter-sort-btn${active}">${opt.label}</a>`;
  }).join('');

  const sortBar = `<div class="sort-bar">
  <span class="sort-bar-label">Sort:</span>
  <div class="filter-sort-inline">${sortLinks}</div>
</div>`;

  // Sidebar: newspapers — collapsible, only show papers with results by default.
  // When facets are capped there are no per-paper counts, so every paper is listed without one.
  const papersWithResults = facetsCapped ? allPapers : allPapers.filter((p) => (paperCounts.get(p.slug)?.count ?? 0) > 0);
  const papersWithoutResults = facetsCapped ? [] : allPapers.filter((p) => (paperCounts.get(p.slug)?.count ?? 0) === 0);
  const selectedCount = selectedPapers.length;

  const paperCheckboxes = papersWithResults
    .map((p) => {
      const count = paperCounts.get(p.slug)?.count ?? 0;
      const checked = selectedPapers.includes(p.slug) ? 'checked' : '';
      return `<label class="filter-checkbox">
      <input type="checkbox" name="paper" value="${escapeAttr(p.slug)}" ${checked}>
      <span class="filter-checkbox-label">${escapeHtml(p.title)}</span>
      ${facetsCapped ? '' : `<span class="filter-count">${count}</span>`}
    </label>`;
    })
    .join('\n');

  const emptyPaperCheckboxes = papersWithoutResults
    .map((p) => {
      const checked = selectedPapers.includes(p.slug) ? 'checked' : '';
      return `<label class="filter-checkbox filter-checkbox--empty">
      <input type="checkbox" name="paper" value="${escapeAttr(p.slug)}" ${checked}>
      <span class="filter-checkbox-label">${escapeHtml(p.title)}</span>
    </label>`;
    })
    .join('\n');

  const papersSidebar = `<div class="filter-section">
  <h3 class="filter-heading">Newspapers${selectedCount > 0 ? ` (${selectedCount} selected)` : ''}</h3>
  <details class="filter-papers-details">
    <summary class="filter-papers-toggle">${facetsCapped ? `${allPapers.length} papers` : `${papersWithResults.length} papers with results`}</summary>
    <div class="filter-papers">
      <div class="filter-papers-actions">
        <button type="button" id="select-all-papers" class="filter-action-btn">Select all</button>
        <button type="button" id="select-none-papers" class="filter-action-btn">Select none</button>
      </div>
      ${paperCheckboxes}
      ${papersWithoutResults.length > 0 ? `
        <details class="filter-papers-empty-details">
          <summary class="filter-papers-empty-toggle">${papersWithoutResults.length} more without results</summary>
          ${emptyPaperCheckboxes}
        </details>
      ` : ''}
    </div>
  </details>
</div>`;

  // Results
  const resultCards = results.map((r) => resultCard(r, query)).join('\n');
  const paginationHtml = pagination(baseSearchUrl.replace('&page=1', '').replace('?page=1', ''), page, total, ITEMS_PER_PAGE);

  const resultCountText = total === 0
    ? `No results for "${escapeHtml(query)}"`
    : totalCapped
      ? `More than ${total.toLocaleString()} results for "${escapeHtml(query)}"`
      : `${total.toLocaleString()} result${total !== 1 ? 's' : ''} for "${escapeHtml(query)}"`;

  const quoteList = (ws: string[]) => ws.map((w) => `“${escapeHtml(w)}”`).join(', ');
  const noticeHtml = notice.stopwordsOnly && (filters.sort ?? 'relevance') === 'relevance' && total > 0
    ? `<p class="search-notice">Words like ${quoteList([query.trim().toLowerCase().split(/\s+/)[0]])} appear on nearly every page, so these results are in date order. Add a more specific word to sort by relevance.</p>`
    : notice.droppedWords && notice.droppedWords.length > 0
      ? `<p class="search-notice">Common word${notice.droppedWords.length > 1 ? 's' : ''} ${quoteList(notice.droppedWords)} ignored. To search the exact phrase, use quotes: <a href="${escapeAttr(buildSearchUrl(`"${query.replace(/"/g, '')}"`, filters, { page: 1 }))}">“${escapeHtml(query.replace(/"/g, ''))}”</a>.</p>`
      : '';

  const content = `
<div class="search-page">
  <div class="search-page-header">
    <form action="/search" method="get" class="search-form search-form--inline">
      <input type="search" name="q" value="${escapeAttr(query)}" placeholder="Search the archive..." class="search-input" aria-label="Search" autofocus>
      <button type="submit" class="search-button">Search</button>
    </form>
    <p class="search-result-count">${resultCountText}</p>
    ${noticeHtml}
  </div>
  ${sortBar}
  <div class="search-layout">
    <aside class="search-sidebar">
      <form action="/search" method="get" id="search-filters-form">
        <input type="hidden" name="q" value="${escapeAttr(query)}">
        <input type="hidden" name="sort" value="${sort}">
        ${dateRangeSidebar}
        ${papersSidebar}
        <button type="submit" class="filter-apply-btn">Apply Filters</button>
      </form>
    </aside>
    <section class="search-results">
      ${total === 0
        ? `<div class="search-no-results">
            <p>No pages matched your search. Try different keywords or broaden the date range.</p>
           </div>`
        : resultCards
      }
      ${paginationHtml}
    </section>
  </div>
</div>
<script src="/search.js" defer></script>
`;

  return layout(
    {
      title: `Search: ${query}`,
      description: `Search results for "${query}" across the Dangerous Press archive of African American newspapers ${YEAR_LABEL}.`,
      bodyClass: 'search-page-body',
    },
    content,
  );
}
