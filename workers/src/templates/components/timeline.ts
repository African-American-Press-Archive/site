import type { YearStat } from '../../types';

export function timeline(yearStats: YearStat[], selectedYear: number | null, baseUrl: string, totalIssues: number): string {
  if (yearStats.length === 0) return '';

  // Completeness tiers: weekly papers produce ~52 issues/year
  function tier(count: number): string {
    if (count >= 48) return 'full';
    if (count >= 36) return 'high';
    if (count >= 20) return 'mid';
    return 'low';
  }

  const badges = yearStats.map((stat) => {
    const selected = stat.year === selectedYear;
    const href = selected ? `/papers/${baseUrl}` : `/papers/${baseUrl}?year=${stat.year}`;
    return `<a href="${href}" class="year-badge year-badge--${tier(stat.count)} ${selected ? 'year-badge--selected' : ''}" title="${stat.year}: ${stat.count} issues">
      <span class="year-badge-year">${stat.year}</span>
      <span class="year-badge-count">${stat.count}</span>
    </a>`;
  });

  return `<div class="year-strip">
    <div class="year-strip-header">
      <span class="year-strip-title">YEARS</span>
      <span class="year-strip-total">${totalIssues.toLocaleString()} issues</span>
    </div>
    <div class="year-strip-badges">${badges.join('')}</div>
  </div>`;
}

export function monthPills(months: { month: number; count: number }[], selectedMonth: number | null, baseUrl: string): string {
  if (months.length === 0) return '';
  const sep = baseUrl.includes('?') ? '&' : '?';
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const pills = months.map((m) => {
    const selected = m.month === selectedMonth;
    return `<a href="${baseUrl}${sep}month=${m.month}" class="month-pill ${selected ? 'selected' : ''}">${names[m.month - 1]} (${m.count})</a>`;
  });
  return `<div class="month-pills">${pills.join('')}</div>`;
}
