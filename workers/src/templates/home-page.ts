import type { Paper, Issue } from '../types';
import { YEAR_LABEL } from '../types';
import { layout, escapeHtml, escapeAttr } from './layout';
import { paperCard } from './components/paper-card';
import { formatDateMedium } from './components/date-fmt';

export function homePage(
  papers: Paper[],
  todayIssues: (Issue & { paper_title: string })[] = [],
): string {
  const totalIssues = papers.reduce((sum, p) => sum + p.issue_count, 0);
  const cards = papers.map((p) => paperCard(p)).join('');

  // Today in History
  const now = new Date();
  const monthNames = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];
  const todayLabel = `${monthNames[now.getMonth()]} ${now.getDate()}`;

  const heroCards = todayIssues.map((issue) => {
    const href = `/papers/${issue.paper_slug}/${issue.date}`;
    const thumb = issue.thumbnail_url ?? '';
    const date = formatDateMedium(issue.date);
    return `<figure class="hero-card">
      <a href="${escapeAttr(href)}">
        ${thumb ? `<img src="${escapeAttr(thumb)}" alt="${escapeHtml(issue.paper_title)} - ${date}" loading="lazy">` : ''}
        <figcaption>
          <div class="hero-card-meta">${escapeHtml(date)}</div>
          <div class="hero-card-title">${escapeHtml(issue.paper_title)}</div>
        </figcaption>
      </a>
    </figure>`;
  }).join('');

  const heroSection = todayIssues.length > 0 ? `
    <section class="newsstand-hero glass-card">
      <div class="hero-history-header">
        <p class="hero-kicker">Today in History</p>
        <h2 class="hero-period-title">${escapeHtml(todayLabel)}</h2>
      </div>
      <div class="hero-grid">
        ${heroCards}
      </div>
    </section>
  ` : '';

  const content = `
    <div class="home-content">
      <header class="home-hero">
        <div class="home-hero-inner">
          <h1 class="home-hero-title">Dangerous Press</h1>
          <p class="home-hero-subtitle">An Archive of African American Newspapers, ${YEAR_LABEL}</p>
          <form action="/search" method="get" class="home-hero-search">
            <input type="search" name="q" placeholder="Search the archive..." class="search-input" aria-label="Search the archive">
            <button type="submit" class="search-button">Search</button>
          </form>
          <p class="home-hero-stats">${papers.length} newspapers · ${totalIssues.toLocaleString()} issues</p>
        </div>
      </header>
      ${heroSection}
      <section class="home-papers">
        <div class="section-header">
          <h2>Browse by Paper</h2>
          <p>${papers.length} newspapers · ${totalIssues.toLocaleString()} issues</p>
        </div>
        <div class="paper-gallery-grid">
          ${cards}
        </div>
      </section>
    </div>
  `;

  return layout(
    {
      title: 'African American Newspapers Archive',
      canonicalUrl: 'https://dangerouspress.org/',
      description: `Explore ${papers.length} African American newspapers and over ${totalIssues.toLocaleString()} issues from ${YEAR_LABEL}.`,
      bodyClass: 'home-page',
    },
    content,
  );
}
