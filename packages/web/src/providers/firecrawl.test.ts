
import { describe, it, expect, vi, afterEach } from 'vitest';
import { FirecrawlProvider } from './firecrawl.js';
import { resolveProvider } from './registry.js';
import * as fetchModule from '../network/fetch.js';

const ok = (body: unknown) =>
  ({ ok: true, status: 200, statusText: 'OK', json: async () => body }) as any;

describe('FirecrawlProvider', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('posts to /v2/search without an Authorization header when no key is set', async () => {
    vi.stubEnv('FIRECRAWL_API_KEY', '');
    const spy = vi.spyOn(fetchModule, 'safeFetch').mockResolvedValue(
      ok({
        success: true,
        data: {
          web: [
            { title: 'A', url: 'https://a.example', description: 'about a' },
            { title: 'no url' },
          ],
        },
      }),
    );

    const results = await FirecrawlProvider.search('q', { numResults: 3 }, {});

    const [url, init] = spy.mock.calls[0]!;
    expect(url).toBe('https://api.firecrawl.dev/v2/search');
    expect(init!.method).toBe('POST');
    const headers = init!.headers as Record<string, string>;
    expect(headers['Authorization']).toBeUndefined();
    expect(JSON.parse(init!.body as string)).toEqual({ query: 'q', limit: 3 });
    expect(results).toEqual([{ url: 'https://a.example', title: 'A', snippet: 'about a' }]);
  });

  it('sends the key as a bearer token and does not follow redirects when a key is set', async () => {
    const spy = vi.spyOn(fetchModule, 'safeFetch').mockResolvedValue(ok({ success: true, data: { web: [] } }));

    await FirecrawlProvider.search('q', {}, { firecrawlApiKey: 'k' });

    const [, init, opts] = spy.mock.calls[0]!;
    expect((init!.headers as Record<string, string>)['Authorization']).toBe('Bearer k');
    expect(opts?.maxRedirects).toBe(0);
  });

  it('throws on a non-OK response', async () => {
    vi.spyOn(fetchModule, 'safeFetch').mockResolvedValue({ ok: false, status: 429, statusText: 'Too Many Requests' } as any);
    await expect(FirecrawlProvider.search('q', {}, {})).rejects.toThrow('[firecrawl] error: 429');
  });
});

describe('Firecrawl in the registry', () => {
  it('is picked by id', () => {
    expect(resolveProvider('firecrawl', {}).id).toBe('firecrawl');
  });

  it('is picked by defaultProvider', () => {
    expect(resolveProvider(undefined, { defaultProvider: 'firecrawl' }).id).toBe('firecrawl');
  });

  it('is never picked by the auto chain', () => {
    vi.stubEnv('BRAVE_API_KEY', '');
    vi.stubEnv('TAVILY_API_KEY', '');
    vi.stubEnv('PERPLEXITY_API_KEY', '');
    vi.stubEnv('SEARXNG_URL', '');
    expect(resolveProvider(undefined, {}).id).toBe('duckduckgo');
    expect(resolveProvider(undefined, { defaultProvider: 'auto' }).id).toBe('duckduckgo');
    vi.unstubAllEnvs();
  });
});
