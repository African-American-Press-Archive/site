import { layout, escapeHtml, escapeAttr } from './layout';

export interface GuideEntry {
  id: string;
  paper: string;
  paper_title: string;
  place: string;
  date: string;
  page: number;
  url: string;
  headline: string;
  genre: string;
  description: string;
  note: string;
  also_in: number;
}

export interface Guide {
  slug: string;
  title: string;
  intro: string;
  about?: string;
  periods: { key: string; label: string; context: string; entries: GuideEntry[] }[];
}

const MONTHS = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'];

function fmtDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

function paras(text: string): string {
  return text.split(/\n\n+/).map(p => `<p>${escapeHtml(p)}</p>`).join('');
}

function entry(e: GuideEntry): string {
  // Guide JSON stores absolute URLs; link relative so the page works on any host
  const href = e.url.replace(/^https:\/\/dangerouspress\.org/, '');
  const also = e.also_in ? ` <span class="guide-also">Also printed in ${e.also_in} other paper${e.also_in > 1 ? 's' : ''}.</span>` : '';
  const note = e.note ? ` <span class="guide-also">${escapeHtml(e.note)}</span>` : '';
  return `<li class="guide-entry">
    <div class="guide-cite"><a href="${escapeAttr(href)}"><em>${escapeHtml(e.paper_title)}</em>${e.place ? ` (${escapeHtml(e.place)})` : ''}, ${fmtDate(e.date)}, p. ${e.page}</a></div>
    ${e.headline ? `<div class="guide-headline">“${escapeHtml(e.headline)}”</div>` : ''}
    <div class="guide-desc">${escapeHtml(e.description)}${also}${note}</div>
  </li>`;
}

export function guidePage(g: Guide): string {
  const toc = g.periods.map(p => `<li><a href="#${escapeAttr(p.key)}">${escapeHtml(p.label)}</a></li>`).join('');
  const sections = g.periods.map(p => `
    <section class="guide-period" id="${escapeAttr(p.key)}">
      <h2>${escapeHtml(p.label)}</h2>
      ${paras(p.context)}
      <ul class="guide-entries">${p.entries.map(entry).join('')}</ul>
    </section>`).join('');

  const content = `
  <style>
    .guide { max-width: 46rem; margin: 0 auto; padding: 2rem 2.5rem; border-radius: 1rem; }
    .guide h1 { font-size: 2rem; font-weight: 700; margin-bottom: 0.25rem; color: var(--unc-longleaf-pine); }
    .guide .guide-kicker { font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-secondary); margin-bottom: 1.25rem; }
    .guide p { font-size: 1.05rem; line-height: 1.7; color: var(--text-secondary); margin-bottom: 1rem; }
    .guide h2 { font-size: 1.35rem; font-weight: 700; margin: 2.25rem 0 0.75rem; color: var(--unc-longleaf-pine); }
    .guide-toc { margin: 0 0 1.5rem 1.25rem; list-style: decimal; line-height: 1.8; }
    .guide-entries { list-style: none; margin: 0.5rem 0 0; padding: 0; }
    .guide-entry { padding: 0.75rem 0; border-top: 1px solid rgba(0,0,0,0.08); }
    .guide-cite { font-size: 0.95rem; }
    .guide-headline { font-weight: 600; margin-top: 0.15rem; }
    .guide-desc { font-size: 0.98rem; line-height: 1.6; color: var(--text-secondary); margin-top: 0.15rem; }
    .guide-also { font-size: 0.85rem; opacity: 0.8; }
    @media (max-width: 640px) { .guide { padding: 1.25rem 1rem; } }
  </style>
  <article class="guide glass-card">
    <div class="guide-kicker">Topic guide</div>
    <h1>${escapeHtml(g.title)}</h1>
    ${paras(g.intro)}
    <ol class="guide-toc">${toc}</ol>
    ${sections}
    ${g.about ? `<h2>About this guide</h2>${paras(g.about)}` : ''}
  </article>`;

  return layout({ title: g.title, description: `A guide to primary sources on ${g.title} in the Dangerous Press archive.`, noindex: true }, content);
}
