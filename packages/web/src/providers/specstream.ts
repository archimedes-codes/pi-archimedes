import { safeFetch } from '../network/fetch.js';
import type { SearchProvider } from './types.js';

// SpecStream web search: GET /v1/web-search with a Bearer key. `speed=fast`
// picks the cheaper fast tier. Results sit under `data.sources`, not at the
// top level of the body.
const SEARCH_URL = 'https://api.specstream.ai/v1/web-search';
const MAX_RESULTS = 20;

/**
 * Opt-in only: picked by `provider: "specstream"` or `defaultProvider`, never
 * by the auto chain, so setting a key changes nothing for anyone who does not
 * ask for it.
 */
export const SpecStreamProvider: SearchProvider = {
  id: 'specstream',
  name: 'SpecStream',
  isAvailable: (config) => !!(config.specstreamApiKey || process.env.SPECSTREAM_API_KEY),
  search: async (query, options, config) => {
    const apiKey = config.specstreamApiKey ?? process.env.SPECSTREAM_API_KEY;
    if (!apiKey) throw new Error('SpecStream API Key not configured');

    const numResults = Math.min(Math.max(options.numResults ?? 5, 1), MAX_RESULTS);
    const params = new URLSearchParams({ q: query, num: String(numResults), speed: 'fast' });
    const response = await safeFetch(
      `${SEARCH_URL}?${params}`,
      {
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Accept': 'application/json'
        }
      },
      { proxy: options.proxy, signal: options.signal },
    );

    if (!response.ok) {
      // Error bodies are `{ error: { code, message } }`; fall back to the
      // status text when the body is missing or not JSON.
      let message = response.statusText;
      try {
        const body = await response.json();
        if (typeof body?.error?.message === 'string' && body.error.message) message = body.error.message;
      } catch {}
      throw new Error(`[specstream] error: ${response.status} ${message}`);
    }

    const data = await response.json();
    return (data?.data?.sources ?? [])
      .filter((r: any) => typeof r?.url === 'string' && r.url)
      .map((r: any) => ({
        url: r.url,
        title: r.title ?? '',
        snippet: r.snippet || (Array.isArray(r.highlights) ? r.highlights.join(' ') : ''),
        ...(typeof r.published === 'string' && r.published && { publishedDate: r.published }),
      }));
  }
};
