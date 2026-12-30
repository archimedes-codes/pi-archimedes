import { safeFetch } from '../network/fetch.js';
import type { SearchProvider, SearchResultItem } from './types.js';

// SearchApi Google search: https://www.searchapi.io/docs/google
// One request returns one Google page, so `numResults` only trims the list.
const SEARCH_URL = 'https://www.searchapi.io/api/v1/search';
const NO_RESULTS = "Google didn't return any results.";

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

export const isGoogleRedirect = (link: string): boolean => {
  try {
    const { hostname, pathname } = new URL(link);
    return /^(www\.)?google\.com$/.test(hostname) && (pathname === '/goto' || pathname === '/url');
  } catch {
    return false;
  }
};

const toResult = (row: any): SearchResultItem | undefined => {
  const url = text(row?.link);
  if (!url) return undefined;
  const title = text(row.title);
  const snippet = text(row.snippet);
  if (!isGoogleRedirect(url)) return { url, title, snippet };
  // The link hides the publisher, so name it in the title and give the domain
  // filter the real host. Without one the filter sees google.com and drops it.
  const site = text(row.domain).toLowerCase();
  return site ? { url, title: `${title} (${site})`, snippet, site } : { url, title, snippet };
};

/**
 * Opt-in only: picked by `provider: "searchapi"` or `defaultProvider`, never by
 * the auto chain, so setting a key changes nothing for anyone who does not ask
 * for it.
 */
export const SearchApiProvider: SearchProvider = {
  id: 'searchapi',
  name: 'SearchApi',
  isAvailable: (config) => !!(config.searchapiApiKey?.trim() || process.env.SEARCHAPI_API_KEY?.trim()),
  search: async (query, options, config) => {
    const apiKey = config.searchapiApiKey?.trim() || process.env.SEARCHAPI_API_KEY?.trim() || '';
    if (!apiKey) throw new Error('SearchApi API Key not configured');
    // fetch would quote an invalid header value, key included, in its error.
    if (!/^[\x21-\x7e]+$/.test(apiKey)) {
      throw new Error('SearchApi API Key has characters that are not valid in a header');
    }

    const params = new URLSearchParams({ engine: 'google', q: query });
    const response = await safeFetch(
      `${SEARCH_URL}?${params}`,
      { headers: { 'Authorization': `Bearer ${apiKey}`, 'Accept': 'application/json' } },
      { proxy: options.proxy, signal: options.signal, maxRedirects: 0 },
    );
    if (!response.ok) {
      throw new Error(`[searchapi] error: ${response.status} ${response.statusText}`);
    }

    const data = await response.json();
    if (data?.search_metadata?.status !== 'Success') {
      throw new Error('[searchapi] error: the search did not finish');
    }
    if (data.error === NO_RESULTS) return [];
    if (data.error) throw new Error('[searchapi] error: the search failed');
    // Google can finish a search with no organic results; the list is then absent.
    const rows = data.organic_results ?? [];
    if (!Array.isArray(rows)) throw new Error('[searchapi] error: unexpected response');

    const results = rows.map(toResult).filter((r) => r !== undefined);
    if (rows.length > 0 && results.length === 0) {
      throw new Error('[searchapi] error: no result has a link');
    }
    return results.slice(0, Math.max(options.numResults ?? 5, 1));
  },
};
