import { describe, it, expect, vi, afterEach } from 'vitest';
import { SearchApiProvider } from './searchapi.js';
import { executeSearch, resolveProvider } from './registry.js';
import * as fetchModule from '../network/fetch.js';

const ok = (body: unknown) =>
  ({ ok: true, status: 200, statusText: 'OK', json: async () => body }) as any;
const mock = (body: unknown) => vi.spyOn(fetchModule, 'safeFetch').mockResolvedValue(ok(body));
const done = { search_metadata: { status: 'Success' } };
const redirect = 'https://www.google.com/goto?url=abc';
const config = { searchapiApiKey: 'k' };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('SearchApiProvider', () => {
  it('sends the key only in the header and does not follow redirects', async () => {
    const spy = mock({
      ...done,
      organic_results: [
        { title: 'A', link: 'https://a.example', domain: 'a.example', snippet: 'about a' },
        { title: 'no link' },
        { title: 'B', link: 'https://b.example' },
        { title: 'C', link: 'https://c.example' },
      ],
    });

    const results = await SearchApiProvider.search('a & b', { numResults: 2 }, { searchapiApiKey: ' k ' });

    const [url, init, opts] = spy.mock.calls[0]!;
    expect(url).toBe('https://www.searchapi.io/api/v1/search?engine=google&q=a+%26+b');
    expect((init!.headers as Record<string, string>)['Authorization']).toBe('Bearer k');
    expect(opts?.maxRedirects).toBe(0);
    expect(results).toEqual([
      { url: 'https://a.example', title: 'A', snippet: 'about a' },
      { url: 'https://b.example', title: 'B', snippet: '' },
    ]);
  });

  it('drops inline images at every level', async () => {
    const image = 'data:image/png;base64,AAAA';
    mock({
      ...done,
      knowledge_graph: { image },
      organic_results: [
        { title: 'A', link: 'https://a.example', favicon: image, thumbnail: image, sitelinks: { inline: [{ image }] } },
      ],
    });
    const output = await executeSearch(['q'], { provider: 'searchapi' }, config);
    expect(output.results).toHaveLength(1);
    expect(JSON.stringify(output)).not.toContain('data:image');
  });

  it('returns 5 results by default', async () => {
    mock({ ...done, organic_results: Array.from({ length: 9 }, (_, i) => ({ title: 't', link: `https://${i}.example` })) });
    expect(await SearchApiProvider.search('q', {}, config)).toHaveLength(5);
  });

  it('names the site behind a Google redirect', async () => {
    mock({
      ...done,
      organic_results: [
        { title: 'Tokio', link: redirect, domain: 'tokio.rs' },
        { title: 'Unknown', link: `${redirect}d` },
      ],
    });
    expect(await SearchApiProvider.search('q', {}, config)).toEqual([
      { url: redirect, title: 'Tokio (tokio.rs)', snippet: '', site: 'tokio.rs' },
      { url: `${redirect}d`, title: 'Unknown', snippet: '' },
    ]);
  });

  it.each([
    { ...done, error: "Google didn't return any results." },
    { ...done },
    { ...done, organic_results: [] },
  ])('treats %j as no results', async (body) => {
    mock(body);
    expect(await SearchApiProvider.search('q', {}, config)).toEqual([]);
  });

  it.each([
    { error: "Google didn't return any results." },
    { ...done, error: 'secret detail', organic_results: [{ link: 'https://a.example' }] },
    { search_metadata: { status: 'Processing' }, organic_results: [] },
    { search_metadata: {} },
    {},
    null,
    { ...done, organic_results: 'x' },
    { ...done, organic_results: [{ title: 'no link' }] },
  ])('throws on %j', async (body) => {
    mock(body);
    const error = await SearchApiProvider.search('q', {}, config).catch((e) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain('[searchapi] error');
    expect(error.message).not.toContain('secret detail');
  });

  it('reports the HTTP status', async () => {
    vi.spyOn(fetchModule, 'safeFetch').mockResolvedValue({ ok: false, status: 401, statusText: 'Unauthorized' } as any);
    await expect(SearchApiProvider.search('q', {}, config)).rejects.toThrow('[searchapi] error: 401 Unauthorized');
  });

  it('rejects a missing or malformed key before any request', async () => {
    vi.stubEnv('SEARCHAPI_API_KEY', '');
    const spy = mock({});
    await expect(SearchApiProvider.search('q', {}, {})).rejects.toThrow('not configured');
    const error = await SearchApiProvider.search('q', {}, { searchapiApiKey: 'se\ncret' }).catch((e) => e);
    expect(error.message).toContain('not valid in a header');
    expect(error.message).not.toContain('cret');
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('SearchApi in the registry', () => {
  it('is picked by id and by defaultProvider', () => {
    expect(resolveProvider('searchapi', {}).id).toBe('searchapi');
    expect(resolveProvider(undefined, { ...config, defaultProvider: 'searchapi' }).id).toBe('searchapi');
  });

  it('is never picked by the auto chain, and needs a key as defaultProvider', () => {
    for (const name of ['BRAVE_API_KEY', 'TAVILY_API_KEY', 'PERPLEXITY_API_KEY', 'SEARXNG_URL', 'SEARCHAPI_API_KEY']) {
      vi.stubEnv(name, '');
    }
    expect(resolveProvider(undefined, config).id).toBe('duckduckgo');
    expect(resolveProvider(undefined, { defaultProvider: 'searchapi' }).id).toBe('duckduckgo');
  });

  it('treats blank keys as unavailable for defaultProvider', () => {
    for (const name of ['BRAVE_API_KEY', 'TAVILY_API_KEY', 'PERPLEXITY_API_KEY', 'SEARXNG_URL']) {
      vi.stubEnv(name, '');
    }
    vi.stubEnv('SEARCHAPI_API_KEY', '   ');
    expect(SearchApiProvider.isAvailable({ searchapiApiKey: '   ' })).toBe(false);
    expect(resolveProvider(undefined, { defaultProvider: 'searchapi', searchapiApiKey: '   ' }).id).toBe('duckduckgo');
  });

  it('uses a non-blank environment key when the configured key is blank', async () => {
    vi.stubEnv('SEARCHAPI_API_KEY', ' env-key ');
    const spy = mock(done);
    await SearchApiProvider.search('q', {}, { searchapiApiKey: '   ' });
    expect((spy.mock.calls[0]![1]!.headers as Record<string, string>)['Authorization']).toBe('Bearer env-key');
  });

  it('drops SearchApi redirects without a site when filtering', async () => {
    mock({
      ...done,
      organic_results: [
        { title: 'Unknown', link: redirect },
        { title: 'Direct Google', link: 'https://www.google.com/search?q=tokio' },
      ],
    });
    const { results } = await executeSearch(
      ['q'],
      { provider: 'searchapi', domainFilter: ['google.com'] },
      config,
    );
    expect(results.map((r) => r.title)).toEqual(['Direct Google']);
  });

  it('preserves direct Google links when filtering', async () => {
    mock({
      ...done,
      organic_results: [{ title: 'Direct Google', link: 'https://www.google.com/search?q=tokio' }],
    });
    const searchApi = await executeSearch(
      ['q'],
      { provider: 'searchapi', domainFilter: ['google.com'] },
      config,
    );
    expect(searchApi.results.map((r) => r.title)).toEqual(['Direct Google']);
  });

  it('filters redirects by the real site', async () => {
    mock({
      ...done,
      organic_results: [
        { title: 'Docs', link: redirect, domain: 'docs.tokio.rs' },
        { title: 'Other', link: `${redirect}2`, domain: 'other.example' },
        { title: 'Unknown', link: `${redirect}3` },
        { title: 'Direct', link: 'https://tokio.rs/' },
      ],
    });
    const { results } = await executeSearch(['q'], { provider: 'searchapi', domainFilter: ['tokio.rs'] }, config);
    expect(results.map((r) => r.title)).toEqual(['Direct']);
  });

  it('does not use reported redirect metadata as verified URL identity', async () => {
    mock({
      ...done,
      organic_results: [
        { title: 'Redirected', link: redirect, domain: 'claimed.example' },
        { title: 'Direct', link: 'https://claimed.example/' },
      ],
    });

    const { results } = await executeSearch(
      ['q'],
      { provider: 'searchapi', domainFilter: ['claimed.example'] },
      config,
    );

    expect(results.map((r) => r.url)).toEqual(['https://claimed.example']);
  });
});
