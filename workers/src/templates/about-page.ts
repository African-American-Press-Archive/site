import { layout, escapeHtml } from './layout';
import type { Paper } from '../types';
import { YEAR_LABEL, MIN_YEAR, MAX_YEAR } from '../types';

export function aboutPage(papers: Paper[], pageCounts: Map<string, number>): string {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    name: 'Dangerous Press Archive',
    description: `A digitized collection of African American newspapers published between ${YEAR_LABEL}.`,
    url: 'https://dangerouspress.org',
    temporalCoverage: `${MIN_YEAR}/${MAX_YEAR}`,
    license: 'https://creativecommons.org/publicdomain/zero/1.0/',
    creator: {
      '@type': 'Person',
      name: 'Neal Caren',
      affiliation: {
        '@type': 'Organization',
        name: 'University of North Carolina at Chapel Hill',
      },
    },
  };

  const content = `
    <div class="about-content glass-card" style="border-radius:1rem;padding:2rem 3rem;max-width:48rem;margin:0 auto;">
      <section>
        <h2 style="font-size:1.75rem;font-weight:700;margin-bottom:1.5rem;color:var(--unc-longleaf-pine);">About</h2>

        <p style="font-size:1.05rem;line-height:1.7;color:var(--text-secondary);margin-bottom:1rem;">
          The Dangerous Press archive brings together digitized issues of African American newspapers from the early twentieth century,
          spanning the years ${MIN_YEAR} to ${MAX_YEAR}. This period witnessed the Great Migration, World War I, the Red Summer of 1919,
          the Harlem Renaissance, and the rise of the \u201cNew Negro\u201d movement\u2014all documented in real time by the Black press.
        </p>

        <p style="font-size:1.05rem;line-height:1.7;color:var(--text-secondary);margin-bottom:1rem;">
          These newspapers served as vital organs of information, advocacy, and community building for African Americans during
          an era of segregation, disenfranchisement, and systemic violence. They reported on local and national news often ignored
          or misrepresented by white-owned media, championed civil rights causes, celebrated cultural achievements, and provided
          a platform for Black voices and perspectives.
        </p>

        <p style="font-size:1.05rem;line-height:1.7;color:var(--text-secondary);margin-bottom:1rem;">
          The name Dangerous Press honors this legacy and the risks these publications faced. During World War I, federal agents labeled the Chicago Defender \u201cthe most dangerous of all Negro journals\u201d because of its unflinching coverage of lynching, segregation, and northern migration. Its editor, Robert S. Abbott, and other Black journalists were monitored, threatened, and censored for their outspoken defense of racial justice. What made these newspapers \u201cdangerous\u201d was not disloyalty, but their insistence on truth in an age of repression\u2014their power to awaken, mobilize, and connect Black readers across the nation.
        </p>

        <p style="font-size:1.05rem;line-height:1.7;color:var(--text-secondary);margin-bottom:0.5rem;">
          Most of the page images come from these public digital newspaper collections:
        </p>
        <ul style="font-size:1.05rem;line-height:1.7;color:var(--text-secondary);margin:0 0 1rem 1.5rem;list-style:disc;">
          <li>The Library of Congress\u2019s <a href="https://www.loc.gov/collections/chronicling-america/" target="_blank" rel="noopener">Chronicling America</a>, which supplies most of the archive</li>
          <li>The <a href="https://gahistoricnewspapers.galileo.usg.edu/" target="_blank" rel="noopener">Digital Library of Georgia</a></li>
          <li><a href="https://newspapers.digitalnc.org/" target="_blank" rel="noopener">DigitalNC</a>, the North Carolina Digital Heritage Center</li>
          <li>The Library of Virginia\u2019s <a href="https://virginiachronicle.com/" target="_blank" rel="noopener">Virginia Chronicle</a></li>
          <li>The <a href="https://texashistory.unt.edu/" target="_blank" rel="noopener">Portal to Texas History</a> at the University of North Texas Libraries</li>
          <li>The <a href="https://archive.org/" target="_blank" rel="noopener">Internet Archive</a></li>
        </ul>
        <p style="font-size:1.05rem;line-height:1.7;color:var(--text-secondary);margin-bottom:1rem;">
          Each paper\u2019s page names its source, and issues from public collections link to the original scans. The archive is a work in progress,
          with new issues and newspapers being added regularly.
        </p>

        <p style="font-size:1.05rem;line-height:1.7;color:var(--text-secondary);margin-bottom:1.5rem;">
          To make these newspapers searchable, each page image goes through an automated process that converts
          the printed text into digital text, a technology known as optical character recognition, or OCR.
          First, a layout detection model identifies where text, headlines, and images appear on the page.
          Then, a vision-language AI model called GLM-OCR reads each text region. This approach produces
          significantly more accurate results than older OCR methods, but it is not perfect, especially
          on pages with heavy ink bleed, faded print, or unusual layouts. Older OCR tools relied primarily
          on visual pattern matching, which often produced garbled text when the print was unclear. Newer
          models like GLM-OCR consider both the marks on the page and the surrounding words to predict
          what makes sense, which improves accuracy but also means they can occasionally hallucinate
          plausible-sounding text that does not actually appear on the page. The searchable text should be
          treated as a useful but imperfect representation of the original printed page. OCR processing
          is ongoing, and accuracy will continue to improve as the tools and methods are refined.
        </p>
      </section>

      <section style="margin-top:2rem;padding-top:2rem;border-top:1px solid var(--border-color);">
        <h2 style="font-size:1.5rem;font-weight:700;margin-bottom:0.5rem;color:var(--unc-longleaf-pine);">Collection Overview</h2>
        <p style="font-size:0.85rem;color:var(--text-muted);margin-bottom:1.5rem;">
          The archive currently includes issues from ${papers.length} newspapers published between ${papers.length > 0 ? (papers.reduce((min, p) => {
            const y = p.first_date ? parseInt(p.first_date) : 9999;
            return y < min ? y : min;
          }, 9999)) : '${MIN_YEAR}'} and ${papers.length > 0 ? (papers.reduce((max, p) => {
            const y = p.last_date ? parseInt(p.last_date) : 0;
            return y > max ? y : max;
          }, 0)) : '${MAX_YEAR}'}.
        </p>

        <div style="overflow-x:auto;">
          <table style="width:auto;font-size:0.9rem;border-collapse:collapse;">
            <thead>
              <tr style="border-bottom:2px solid var(--border-color);">
                <th style="text-align:left;padding:0.75rem 0.5rem;font-weight:700;color:var(--unc-longleaf-pine);">Newspaper</th>
                <th style="text-align:left;padding:0.75rem 0.5rem;font-weight:700;color:var(--unc-longleaf-pine);">Years</th>
                <th style="text-align:right;padding:0.75rem 0.5rem;font-weight:700;color:var(--unc-longleaf-pine);">Issues</th>
                <th style="text-align:right;padding:0.75rem 0.5rem;font-weight:700;color:var(--unc-longleaf-pine);">Pages</th>
              </tr>
            </thead>
            <tbody>
              ${[...papers].sort((a, b) => a.title.localeCompare(b.title)).map(p => {
                const firstYear = p.first_date ? p.first_date.slice(0, 4) : '';
                const lastYear = p.last_date ? p.last_date.slice(0, 4) : '';
                const years = firstYear && lastYear ? `${firstYear}-${lastYear}` : '';
                const pages = pageCounts.get(p.slug) ?? 0;
                return `<tr style="border-bottom:1px solid var(--border-color);"><td style="padding:0.75rem 0.5rem;"><a href="/papers/${p.slug}" class="paper-name-link">${escapeHtml(p.title)}</a></td><td style="padding:0.75rem 0.5rem;color:var(--text-secondary);">${years}</td><td style="text-align:right;padding:0.75rem 0.5rem;">${p.issue_count.toLocaleString()}</td><td style="text-align:right;padding:0.75rem 0.5rem;">${pages.toLocaleString()}</td></tr>`;
              }).join('\n              ')}
            </tbody>
            <tfoot>
              <tr>
                <th style="text-align:left;padding:1rem 0.5rem;font-weight:700;font-size:1.1rem;color:var(--unc-longleaf-pine);">Total</th>
                <th style="padding:1rem 0.5rem;"></th>
                <th style="text-align:right;padding:1rem 0.5rem;font-weight:700;font-size:1.1rem;color:var(--unc-longleaf-pine);">${papers.reduce((sum, p) => sum + p.issue_count, 0).toLocaleString()}</th>
                <th style="text-align:right;padding:1rem 0.5rem;font-weight:700;font-size:1.1rem;color:var(--unc-longleaf-pine);">${[...pageCounts.values()].reduce((sum, n) => sum + n, 0).toLocaleString()}</th>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <section style="margin-top:2rem;padding-top:2rem;border-top:1px solid var(--border-color);">
        <p style="font-size:1.05rem;line-height:1.7;color:var(--text-secondary);">
          The Dangerous Press archive is an ongoing project under active development. New newspapers and issues are being added regularly. If you have questions, suggestions, or encounter any issues, please contact <a href="mailto:neal.caren@gmail.com">Neal Caren</a>.
        </p>
      </section>
    </div>
  `;

  return layout(
    {
      title: 'About',
      description: `Learn about the Dangerous Press archive, a collection of digitized African American newspaper issues from ${YEAR_LABEL}.`,
      canonicalUrl: 'https://dangerouspress.org/about',
      jsonLd,
      bodyClass: 'about-page',
    },
    content,
  );
}
