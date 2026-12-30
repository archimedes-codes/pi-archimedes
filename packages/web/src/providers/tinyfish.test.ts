import { describe, it, expect, vi, afterEach } from 'vitest';
import { TinyFishProvider } from './tinyfish.js';
import { resolveProvider } from './registry.js';
import * as fetchModule from '../network/fetch.js';

const ok = (body: unknown) =>
  ({ ok: true, status: 200, statusText: 'OK', json: async () => body }) as any;

const page = (n: number) => ({
  query: 'q',
  results: Array.from({ length: n }, (_, i) => ({
    position: i + 1,
    site_name: `s${i}`,
    title: `T${i}`,
    url: `https://r${i}.example`,
    snippet: `about ${i}`,
  })),
});

describe('TinyFishProvider', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('sends only the query, with the key and client name headers', async () => {
    vi.stubEnv('TINYFISH_API_KEY', '');
    const spy = vi.spyOn(fetchModule, 'safeFetch').mockResolvedValue(ok(page(0)));

    await TinyFishProvider.search('rust async', { numResults: 3 }, { tinyfishApiKey: 'k' });

    const [url, init] = spy.mock.calls[0]!;
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe('https://api.search.tinyfish.ai/');
    expect([...parsed.searchParams.keys()]).toEqual(['query']);
    expect(parsed.searchParams.get('query')).toBe('rust async');
    const headers = init!.headers as Record<string, string>;
    expect(headers['X-API-Key']).toBe('k');
    expect(headers['X-TF-Client-Name']).toBe('pi-archimedes');
    expect(spy.mock.calls[0]![2]?.maxRedirects).toBe(0);
  });

  it('passes domainFilter as include_domains', async () => {
    const spy = vi.spyOn(fetchModule, 'safeFetch').mockResolvedValue(ok(page(0)));

    await TinyFishProvider.search('q', { domainFilter: ['github.com', 'docs.rs'] }, { tinyfishApiKey: 'k' });

    expect(new URL(spy.mock.calls[0]![0]).searchParams.get('include_domains')).toBe('github.com,docs.rs');
  });

  it('treats a blank or non-string key as no key', async () => {
    vi.stubEnv('TINYFISH_API_KEY', '');
    expect(TinyFishProvider.isAvailable({ tinyfishApiKey: '   ' })).toBe(false);
    expect(TinyFishProvider.isAvailable({ tinyfishApiKey: 12345 as any })).toBe(false);
    await expect(TinyFishProvider.search('q', {}, { tinyfishApiKey: 12345 as any })).rejects.toThrow(
      'TinyFish API Key not configured',
    );
  });

  it('caps the vendor error message at 500 characters', async () => {
    vi.spyOn(fetchModule, 'safeFetch').mockResolvedValue({
      ok: false,
      status: 400,
      statusText: 'Bad Request',
      json: async () => ({ error: { code: 'X', message: 'm'.repeat(5000) } }),
    } as any);

    const err = await TinyFishProvider.search('q', {}, { tinyfishApiKey: 'k' }).catch((e) => e);
    expect(err.message).toBe(`[tinyfish] error: 400 ${'m'.repeat(500)}`);
  });

  it('filters locally before the result cap when the domain list is too long', async () => {
    const domains = Array.from({ length: 200 }, (_, i) => `domain-${i}.example`);
    const spy = vi.spyOn(fetchModule, 'safeFetch').mockResolvedValue(ok({
      results: [
        { url: 'https://other.example/result', title: 'not matching' },
        { url: 'https://docs.domain-199.example/result', title: 'matching' },
      ],
    }));

    const results = await TinyFishProvider.search('q', { numResults: 1, domainFilter: domains }, { tinyfishApiKey: 'k' });

    expect(new URL(spy.mock.calls[0]![0]).searchParams.has('include_domains')).toBe(false);
    expect(results).toEqual([
      { url: 'https://docs.domain-199.example/result', title: 'matching', snippet: '' },
    ]);
  });

  it('cuts results to numResults, clamped to 1..10', async () => {
    vi.spyOn(fetchModule, 'safeFetch').mockResolvedValue(ok(page(10)));

    expect(await TinyFishProvider.search('q', { numResults: 3 }, { tinyfishApiKey: 'k' })).toHaveLength(3);
    expect(await TinyFishProvider.search('q', { numResults: 100 }, { tinyfishApiKey: 'k' })).toHaveLength(10);
    expect(await TinyFishProvider.search('q', { numResults: 0 }, { tinyfishApiKey: 'k' })).toHaveLength(1);
  });

  it('cuts the query to 2000 characters without splitting a code point', async () => {
    const spy = vi.spyOn(fetchModule, 'safeFetch').mockResolvedValue(ok(page(0)));

    await TinyFishProvider.search('x'.repeat(1999) + '😀', {}, { tinyfishApiKey: 'k' });

    const query = new URL(spy.mock.calls[0]![0]).searchParams.get('query')!;
    expect(query).toBe('x'.repeat(1999));
    expect(query).not.toContain('\uFFFD');
  });

  it('cuts the query to 2000 characters', async () => {
    const spy = vi.spyOn(fetchModule, 'safeFetch').mockResolvedValue(ok(page(0)));

    await TinyFishProvider.search('x'.repeat(2500), {}, { tinyfishApiKey: 'k' });

    expect(new URL(spy.mock.calls[0]![0]).searchParams.get('query')).toHaveLength(2000);
  });

  it('maps results and skips items without a URL', async () => {
    vi.spyOn(fetchModule, 'safeFetch').mockResolvedValue(
      ok({
        results: [
          { url: 'https://a.example', title: 'A', snippet: 'about a', date: 'Jul 28, 2026' },
          { url: 'https://b.example', title: null, snippet: null },
          { title: 'no url', snippet: 'x' },
          null,
        ],
      }),
    );

    expect(await TinyFishProvider.search('q', {}, { tinyfishApiKey: 'k' })).toEqual([
      { url: 'https://a.example', title: 'A', snippet: 'about a', publishedDate: 'Jul 28, 2026' },
      { url: 'https://b.example', title: '', snippet: '' },
    ]);
  });

  it('redacts an echoed API key from a vendor error', async () => {
    vi.spyOn(fetchModule, 'safeFetch').mockResolvedValue({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      json: async () => ({ error: { message: `Invalid key test-key; retry with test-key` } }),
    } as any);

    const error = await TinyFishProvider.search('q', {}, { tinyfishApiKey: 'test-key' }).catch((e) => e);

    expect(error.message).toBe('[tinyfish] error: 401 Invalid key [redacted]; retry with [redacted]');
    expect(error.message).not.toContain('test-key');
  });

  it('surfaces the error message from a non-OK response', async () => {
    vi.spyOn(fetchModule, 'safeFetch').mockResolvedValue({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      json: async () => ({ error: { code: 'INVALID_API_KEY', message: 'Invalid or expired API key' } }),
    } as any);

    await expect(TinyFishProvider.search('q', {}, { tinyfishApiKey: 'test-key' })).rejects.toThrow(
      '[tinyfish] error: 401 Invalid or expired API key',
    );
  });

  it('throws without a key', async () => {
    vi.stubEnv('TINYFISH_API_KEY', '');
    const spy = vi.spyOn(fetchModule, 'safeFetch');

    await expect(TinyFishProvider.search('q', {}, {})).rejects.toThrow('TinyFish API Key not configured');
    expect(spy).not.toHaveBeenCalled();
  });

  it.each(['sec ret', 'sec\nret', 'sécret'])('refuses a malformed key without echoing it', async (key) => {
    const spy = vi.spyOn(fetchModule, 'safeFetch');

    const error = await TinyFishProvider.search('q', {}, { tinyfishApiKey: key }).catch((e) => e);

    expect(error.message).toBe('TinyFish API Key contains invalid characters');
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('TinyFish in the registry', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const clearOtherKeys = () => {
    vi.stubEnv('BRAVE_API_KEY', '');
    vi.stubEnv('TAVILY_API_KEY', '');
    vi.stubEnv('PERPLEXITY_API_KEY', '');
    vi.stubEnv('SEARXNG_URL', '');
  };

  it('is picked by id', () => {
    expect(resolveProvider('tinyfish', {}).id).toBe('tinyfish');
  });

  it('is picked by defaultProvider when a key is set', () => {
    expect(resolveProvider(undefined, { defaultProvider: 'tinyfish', tinyfishApiKey: 'k' }).id).toBe('tinyfish');
  });

  it('is skipped by defaultProvider when no key is set', () => {
    clearOtherKeys();
    vi.stubEnv('TINYFISH_API_KEY', '');
    expect(resolveProvider(undefined, { defaultProvider: 'tinyfish' }).id).toBe('duckduckgo');
  });

  it('is never picked by the auto chain, even with a key', () => {
    clearOtherKeys();
    vi.stubEnv('TINYFISH_API_KEY', 'k');
    expect(resolveProvider(undefined, { tinyfishApiKey: 'k' }).id).toBe('duckduckgo');
    expect(resolveProvider(undefined, { defaultProvider: 'auto', tinyfishApiKey: 'k' }).id).toBe('duckduckgo');
  });
});
