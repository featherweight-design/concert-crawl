import { headers } from 'next/headers';
import type { MetadataRoute } from 'next';

import { publicCatalogGet } from '@/lib/catalog-cache';
import { isPublicBrowseEnabled } from '@/lib/launch-mode';
import { isCanonicalHost, CANONICAL_ORIGIN } from '@/lib/share/site-origin';

interface SitemapRow {
  updatedAt: string;
}

/** `GET /v1/catalog/sitemap`: the public pages, by id or slug. */
export interface CatalogSitemap {
  events: (SitemapRow & { id: string })[];
  venues: (SitemapRow & { slug: string })[];
  artists: (SitemapRow & { slug: string })[];
}

const FIXED_PAGES: MetadataRoute.Sitemap = [
  { url: `${CANONICAL_ORIGIN}/`, changeFrequency: 'daily', priority: 1 },
  {
    url: `${CANONICAL_ORIGIN}/bot`,
    changeFrequency: 'monthly',
    priority: 0.5,
  },
];

type SitemapEntry = MetadataRoute.Sitemap[number];

const page = (
  path: string,
  lastModified: string,
  changeFrequency: SitemapEntry['changeFrequency'],
  priority: number,
): SitemapEntry => ({
  url: `${CANONICAL_ORIGIN}${path}`,
  lastModified,
  changeFrequency,
  priority,
});

/**
 * Every show, venue and artist page a signed-out visitor can open. Fail-soft:
 * when the API cannot answer, the sitemap still lists the fixed pages, since a
 * search engine treats an erroring sitemap as gone.
 */
const catalogPages = async (): Promise<MetadataRoute.Sitemap> => {
  let catalog: CatalogSitemap;
  try {
    catalog = await publicCatalogGet<CatalogSitemap>('/v1/catalog/sitemap');
  } catch (err) {
    console.error('sitemap: catalog read failed', err);
    return [];
  }
  return [
    ...catalog.events.map((row) =>
      page(
        `/events/${encodeURIComponent(row.id)}`,
        row.updatedAt,
        'daily',
        0.8,
      ),
    ),
    ...catalog.venues.map((row) =>
      page(
        `/venues/${encodeURIComponent(row.slug)}`,
        row.updatedAt,
        'daily',
        0.7,
      ),
    ),
    ...catalog.artists.map((row) =>
      page(
        `/artists/${encodeURIComponent(row.slug)}`,
        row.updatedAt,
        'weekly',
        0.6,
      ),
    ),
  ];
};

/**
 * Only the routes we actually want indexed. In the private beta almost
 * everything is behind auth, so the list is `/` and `/bot`. Once public browse
 * is on (`isPublicBrowseEnabled`), every show, venue and artist page a
 * signed-out visitor can open joins it, read from the API under the same
 * visibility rules the pages themselves apply. The three `/legal` pages each
 * set `robots: { index: false }` and are deliberately absent.
 *
 * That exclusion is why `/bot` needs to be listed here rather than relying on
 * an inbound link: the only pages that link to it are noindex, so they pass no
 * signal a search engine can follow.
 *
 * Empty off the canonical host. A sitemap is a discovery channel in its own
 * right, so a staging deploy listing its own absolute URLs can get them indexed
 * even though robots.txt there disallows crawling.
 *
 * URLs are built from `CANONICAL_ORIGIN` rather than the share resolver: this
 * list only ever renders for a request addressed to that domain, so anything
 * else would contradict the condition that produced it.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const host = (await headers()).get('host');
  if (!isCanonicalHost(host)) return [];

  if (!isPublicBrowseEnabled()) return FIXED_PAGES;
  return [...FIXED_PAGES, ...(await catalogPages())];
}
