import { safeFetch } from '../network/fetch.js';
import type { SearchProvider } from './types.js';

// TinySearch (TinyFish): GET with the key in X-API-Key. There is no count
// parameter; one page comes back, so results are cut to numResults here.
// No location or language is sent, so results use the US/English default.
const SEARCH_URL = 'https://api.search.tinyfish.ai';
const MAX_RESULTS = 10;
const MAX_QUERY_CHARS = 2000;
const MAX_DOMAINS_CHARS = 1000;
const MAX_ERROR_CHARS = 500;
const REDACTED_KEY = '[redacted]';
// Lets TinyFish tell this integration's traffic apart.
const CLIENT_NAME = 'pi-archimedes';

function readKey(config: { tinyfishApiKey?: unknown }): string | undefined {
  const raw = config.tinyfishApiKey ?? process.env.TINYFISH_API_KEY;
  return typeof raw === 'string' ? raw.trim() || undefined : undefined;
}

/** Keep a vendor response from echoing the credential into tool output. */
function safeErrorMessage(message: string, apiKey: string): string {
  const redacted = message.split(apiKey).join(REDACTED_KEY);
  return redacted.slice(0, MAX_ERROR_CHARS);
}

function truncateQuery(query: string): string {
  if (query.length <= MAX_QUERY_CHARS) return query;
  let cut = MAX_QUERY_CHARS;
  // `slice` counts UTF-16 code units; back off a high surrogate so URL encoding
  // cannot turn the truncated query into U+FFFD.
  const last = query.charCodeAt(cut - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut -= 1;
  return query.slice(0, cut);
}

function matchesDomain(url: string, domains: readonly string[]): boolean {
  try {
    const hostname = new URL(url).hostname;
    return domains.some((domain) => hostname === domain || hostname.endsWith('.' + domain));
  } catch {
    return false;
  }
}

/**
 * Opt-in only: picked by `provider: "tinyfish"` or `defaultProvider`, never
 * by the auto chain, so setting a key changes nothing for anyone who does not
 * ask for it.
 */
export const TinyFishProvider: SearchProvider = {
  id: 'tinyfish',
  name: 'TinyFish',
  isAvailable: (config) => !!readKey(config),
  search: async (query, options, config) => {
    const apiKey = readKey(config);
    if (!apiKey) throw new Error('TinyFish API Key not configured');
    // Refuse a malformed key here so no error message can carry it.
    if (!/^[!-~]+$/.test(apiKey)) throw new Error('TinyFish API Key contains invalid characters');

    const numResults = Math.min(Math.max(options.numResults ?? 5, 1), MAX_RESULTS);
    const params = new URLSearchParams({ query: truncateQuery(query) });
    // Filter server-side too, or the local cut leaves the post-filter nothing.
    const domains = options.domainFilter?.join(',');
    const useServerSideFilter = !!domains && domains.length <= MAX_DOMAINS_CHARS;
    if (useServerSideFilter) params.set('include_domains', domains);
    const response = await safeFetch(
      `${SEARCH_URL}?${params}`,
      {
        headers: {
          'X-API-Key': apiKey,
          'X-TF-Client-Name': CLIENT_NAME,
          'Accept': 'application/json'
        }
      },
      // X-API-Key survives a cross-origin redirect in safeFetch.
      { proxy: options.proxy, signal: options.signal, maxRedirects: 0 },
    );

    if (!response.ok) {
      // Error bodies are `{ error: { code, message } }`; fall back to the
      // status text when the body is missing or not JSON.
      let message = response.statusText;
      try {
        const body = await response.json();
        if (typeof body?.error?.message === 'string' && body.error.message) message = body.error.message;
      } catch {}
      throw new Error(`[tinyfish] error: ${response.status} ${safeErrorMessage(message, apiKey)}`);
    }

    const data = await response.json();
    const results = (Array.isArray(data?.results) ? data.results : [])
      .filter((r: any) => typeof r?.url === 'string' && r.url);
    // When the server-side filter was omitted, apply the registry's matching
    // semantics before the cap so later matching hits are not discarded.
    const filtered = !useServerSideFilter && options.domainFilter?.length
      ? results.filter((r: any) => matchesDomain(r.url, options.domainFilter!))
      : results;
    return filtered
      .slice(0, numResults)
      .map((r: any) => ({
        url: r.url,
        title: typeof r.title === 'string' ? r.title : '',
        snippet: typeof r.snippet === 'string' ? r.snippet : '',
        ...(typeof r.date === 'string' && r.date && { publishedDate: r.date }),
      }));
  }
};
