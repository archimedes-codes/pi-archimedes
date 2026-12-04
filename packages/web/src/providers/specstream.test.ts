import { describe, it, expect, vi, afterEach } from 'vitest';
import { SpecStreamProvider } from './specstream.js';
import { resolveProvider } from './registry.js';
import * as fetchModule from '../network/fetch.js';

const ok = (body: unknown) =>
  ({ ok: true, status: 200, statusText: 'OK', json: async () => body }) as any;

describe('SpecStreamProvider', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('sends the query, count and fast tier with a Bearer key', async () => {
    vi.stubEnv('SPECSTREAM_API_KEY', '');
    const spy = vi.spyOn(fetchModule, 'safeFetch').mockResolvedValue(ok({ data: { sources: [] } }));

    await SpecStreamProvider.search('rust async', { numResults: 3 }, { specstreamApiKey: 'k' });

    const [url, init] = spy.mock.calls[0]!;
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe('https://api.specstream.ai/v1/web-search');
    expect(parsed.searchParams.get('q')).toBe('rust async');
    expect(parsed.searchParams.get('num')).toBe('3');
    expect(parsed.searchParams.get('speed')).toBe('fast');
    expect((init!.headers as Record<string, string>)['Authorization']).toBe('Bearer k');
  });

  it('clamps numResults to 1..20', async () => {
    const spy = vi.spyOn(fetchModule, 'safeFetch').mockResolvedValue(ok({ data: { sources: [] } }));

    await SpecStreamProvider.search('q', { numResults: 100 }, { specstreamApiKey: 'k' });
    await SpecStreamProvider.search('q', { numResults: 0 }, { specstreamApiKey: 'k' });

    expect(new URL(spy.mock.calls[0]![0]).searchParams.get('num')).toBe('20');
    expect(new URL(spy.mock.calls[1]![0]).searchParams.get('num')).toBe('1');
  });

  it('reads results from data.sources', async () => {
    vi.spyOn(fetchModule, 'safeFetch').mockResolvedValue(
      ok({
        data: {
          sources: [
            { url: 'https://a.example', title: 'A', snippet: 'about a', published: '2026-11-01', highlights: [] },
            { url: 'https://b.example', title: 'B', snippet: '', published: null, highlights: ['one', 'two'] },
            { title: 'no url', snippet: 'x' },
          ],
        },
      }),
    );

    const results = await SpecStreamProvider.search('q', {}, { specstreamApiKey: 'k' });

    expect(results).toEqual([
      { url: 'https://a.example', title: 'A', snippet: 'about a', publishedDate: '2026-11-01' },
      { url: 'https://b.example', title: 'B', snippet: 'one two' },
    ]);
  });

  it('returns nothing for a top-level sources array', async () => {
    vi.spyOn(fetchModule, 'safeFetch').mockResolvedValue(
      ok({ sources: [{ url: 'https://a.example', title: 'A', snippet: 'a' }] }),
    );

    expect(await SpecStreamProvider.search('q', {}, { specstreamApiKey: 'k' })).toEqual([]);
  });

  it('surfaces the error message from a non-OK response', async () => {
    vi.spyOn(fetchModule, 'safeFetch').mockResolvedValue({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      json: async () => ({ error: { code: 'invalid_api_key', message: 'Invalid API key' } }),
    } as any);

    await expect(SpecStreamProvider.search('q', {}, { specstreamApiKey: 'k' })).rejects.toThrow(
      '[specstream] error: 401 Invalid API key',
    );
  });

  it('falls back to the status text when the error body is not JSON', async () => {
    vi.spyOn(fetchModule, 'safeFetch').mockResolvedValue({
      ok: false,
      status: 502,
      statusText: 'Bad Gateway',
      json: async () => { throw new SyntaxError('Unexpected token'); },
    } as any);

    await expect(SpecStreamProvider.search('q', {}, { specstreamApiKey: 'k' })).rejects.toThrow(
      '[specstream] error: 502 Bad Gateway',
    );
  });

  it('throws without a key', async () => {
    vi.stubEnv('SPECSTREAM_API_KEY', '');
    const spy = vi.spyOn(fetchModule, 'safeFetch');

    await expect(SpecStreamProvider.search('q', {}, {})).rejects.toThrow('SpecStream API Key not configured');
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('SpecStream in the registry', () => {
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
    expect(resolveProvider('specstream', {}).id).toBe('specstream');
  });

  it('is picked by defaultProvider when a key is set', () => {
    expect(resolveProvider(undefined, { defaultProvider: 'specstream', specstreamApiKey: 'k' }).id).toBe('specstream');
  });

  it('is skipped by defaultProvider when no key is set', () => {
    clearOtherKeys();
    vi.stubEnv('SPECSTREAM_API_KEY', '');
    expect(resolveProvider(undefined, { defaultProvider: 'specstream' }).id).toBe('duckduckgo');
  });

  it('is never picked by the auto chain, even with a key', () => {
    clearOtherKeys();
    vi.stubEnv('SPECSTREAM_API_KEY', 'k');
    expect(resolveProvider(undefined, { specstreamApiKey: 'k' }).id).toBe('duckduckgo');
    expect(resolveProvider(undefined, { defaultProvider: 'auto', specstreamApiKey: 'k' }).id).toBe('duckduckgo');
  });
});
