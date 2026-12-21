
import { safeFetch } from '../network/fetch.js';
import type { SearchProvider } from './types.js';

// Firecrawl Search: https://docs.firecrawl.dev/api-reference/endpoint/search
// Works without a key within a rate limit. A key (firecrawlApiKey or
// FIRECRAWL_API_KEY) is sent as "Authorization: Bearer <key>" when set.
const SEARCH_URL = 'https://api.firecrawl.dev/v2/search';
const MAX_RESULTS = 50;

/**
 * Opt-in only: picked by `provider: "firecrawl"` or `defaultProvider`, never by
 * the auto chain. It needs no key, so `isAvailable` is always true and it
 * would otherwise jump ahead of the DuckDuckGo fallback.
 */
export const FirecrawlProvider: SearchProvider = {
  id: 'firecrawl',
  name: 'Firecrawl',
  isAvailable: () => true,
  search: async (query, options, config) => {
    const apiKey = (config.firecrawlApiKey ?? process.env.FIRECRAWL_API_KEY ?? '').trim();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

    const numResults = Math.min(Math.max(options.numResults ?? 5, 1), MAX_RESULTS);
    const response = await safeFetch(
      SEARCH_URL,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ query, limit: numResults }),
      },
      { proxy: options.proxy, signal: options.signal, maxRedirects: 0 },
    );

    if (!response.ok) {
      throw new Error(`[firecrawl] error: ${response.status} ${response.statusText}`);
    }

    const data = await response.json();
    const items = Array.isArray(data?.data) ? data.data : (data?.data?.web ?? []);
    return items
      .filter((r: any) => typeof r?.url === 'string' && r.url)
      .map((r: any) => ({
        url: r.url,
        title: r.title ?? '',
        snippet: r.description ?? '',
      }));
  },
};
