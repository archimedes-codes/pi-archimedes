import { describe, it, expect, vi } from 'vitest';
import { extractContent } from './pipeline.js';
import * as fetchModule from '../network/fetch.js';

describe('pipeline', () => {
  it('should route to readable extractor for generic URLs', async () => {
    vi.spyOn(fetchModule, 'safeFetch').mockResolvedValue({
      ok: true,
      headers: new Headers({ 'content-type': 'text/html' }),
      text: async () => '<html><body><h1>Hello</h1></body></html>',
      url: 'http://example.com/final',
    } as any);

    const result = await extractContent('http://example.com');
    expect(result.extractor).toBe('readable');
    expect(result.markdown).toContain('Hello');
    expect(result.url).toBe('http://example.com/final');
  });

  it('reports the final URL after redirects', async () => {
    vi.spyOn(fetchModule, 'safeFetch').mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'text/plain' }),
      text: async () => 'final body',
      url: 'https://publisher.example/landing',
    } as any);

    const result = await extractContent('https://www.google.com/goto?url=token', 'raw');
    expect(result).toMatchObject({
      url: 'https://publisher.example/landing',
      markdown: 'final body',
      extractor: 'raw',
    });
  });
});
