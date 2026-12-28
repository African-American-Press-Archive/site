import { Hono } from 'hono';
import type { Env } from '../types';
import { guidePage, type Guide } from '../templates/guide-page';
import { notFoundPage } from '../templates/error-page';
import brownsville from '../../guides/brownsville/guide.json';
import emancipationFifty from '../../guides/emancipation-fifty/guide.json';
import wellsBarnett from '../../guides/wells-barnett/guide.json';
import mississippiFlood from '../../guides/mississippi-flood/guide.json';
import georgiaRailroadStrike from '../../guides/georgia-railroad-strike/guide.json';

// Topic guides are built offline (workers/guides/README.md) and bundled as JSON.
// They are unlisted for now: no index page, no links, not in the sitemap, and
// noindex in both the page and the response header.
const GUIDES: Record<string, Guide> = {
  brownsville: brownsville as Guide,
  'emancipation-fifty': emancipationFifty as Guide,
  'wells-barnett': wellsBarnett as Guide,
  'mississippi-flood': mississippiFlood as Guide,
  'georgia-railroad-strike': georgiaRailroadStrike as Guide,
};

const guides = new Hono<{ Bindings: Env }>();

guides.get('/:slug', (c) => {
  const guide = GUIDES[c.req.param('slug')];
  if (!guide) return c.html(notFoundPage(), 404);
  return c.html(guidePage(guide), 200, {
    'Cache-Control': 'public, max-age=3600',
    'X-Robots-Tag': 'noindex, nofollow',
  });
});

export default guides;
