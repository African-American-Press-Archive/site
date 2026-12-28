import type { Paper } from '../../types';
import { escapeHtml } from '../layout';

const STATE_ABBREV: Record<string, string> = {
  'Alabama': 'AL', 'Alaska': 'AK', 'Arizona': 'AZ', 'Arkansas': 'AR',
  'California': 'CA', 'Colorado': 'CO', 'Connecticut': 'CT', 'Delaware': 'DE',
  'Florida': 'FL', 'Georgia': 'GA', 'Hawaii': 'HI', 'Idaho': 'ID',
  'Illinois': 'IL', 'Indiana': 'IN', 'Iowa': 'IA', 'Kansas': 'KS',
  'Kentucky': 'KY', 'Louisiana': 'LA', 'Maine': 'ME', 'Maryland': 'MD',
  'Massachusetts': 'MA', 'Michigan': 'MI', 'Minnesota': 'MN', 'Mississippi': 'MS',
  'Missouri': 'MO', 'Montana': 'MT', 'Nebraska': 'NE', 'Nevada': 'NV',
  'New Hampshire': 'NH', 'New Jersey': 'NJ', 'New Mexico': 'NM', 'New York': 'NY',
  'North Carolina': 'NC', 'North Dakota': 'ND', 'Ohio': 'OH', 'Oklahoma': 'OK',
  'Oregon': 'OR', 'Pennsylvania': 'PA', 'Rhode Island': 'RI', 'South Carolina': 'SC',
  'South Dakota': 'SD', 'Tennessee': 'TN', 'Texas': 'TX', 'Utah': 'UT',
  'Vermont': 'VT', 'Virginia': 'VA', 'Washington': 'WA', 'West Virginia': 'WV',
  'Wisconsin': 'WI', 'Wyoming': 'WY', 'D.C.': 'DC',
};

function abbreviateLocation(location: string): string {
  // Sort by length descending so "West Virginia" matches before "Virginia"
  const sorted = Object.entries(STATE_ABBREV).sort((a, b) => b[0].length - a[0].length);
  for (const [full, abbr] of sorted) {
    if (location.endsWith(full)) {
      return location.slice(0, location.length - full.length) + abbr;
    }
  }
  return location;
}

export function paperCard(paper: Paper): string {
  const shortLocation = paper.location ? abbreviateLocation(paper.location) : '';
  return `<article class="paper-gallery-card glass-card">
  <a href="/papers/${paper.slug}" class="paper-card-link">
    <div class="paper-card-header">
      <h3 class="paper-card-title">${escapeHtml(paper.title)}</h3>
      <span class="paper-card-dates">${paper.first_date?.slice(0, 4) ?? ''}–${paper.last_date?.slice(0, 4) ?? ''}</span>
    </div>
    <div class="paper-gallery-masthead">
      ${paper.thumbnail_url ? `<img src="${escapeHtml(paper.thumbnail_url)}" alt="${escapeHtml(paper.title)}" loading="lazy">` : '<div class="paper-card-placeholder"></div>'}
    </div>
    <div class="paper-card-info">
      <div class="paper-card-stats">
        ${shortLocation ? `<span class="paper-card-location">${escapeHtml(shortLocation)}</span>` : ''}
        <span class="paper-card-count">${paper.issue_count} issues</span>
      </div>
    </div>
  </a>
</article>`;
}
