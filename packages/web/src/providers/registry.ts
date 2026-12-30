import type { WebConfig, SearchProvider, SearchOptions, SearchResultItem } from './types.js';
import { DuckDuckGoProvider } from './duckduckgo.js';
import { BraveProvider } from './brave.js';
import { TavilyProvider } from './tavily.js';
import { PerplexityProvider } from './perplexity.js';
import { SearXNGProvider } from './searxng.js';
import { KeenableProvider } from './keenable.js';
import { FirecrawlProvider } from './firecrawl.js';
import { SpecStreamProvider } from './specstream.js';
import { SearchApiProvider, isGoogleRedirect } from './searchapi.js';
import { TinyFishProvider } from './tinyfish.js';
import pLimit from 'p-limit';

const ALL_PROVIDERS: SearchProvider[] = [
  BraveProvider,
  TavilyProvider,
  PerplexityProvider,
  SearXNGProvider,
  DuckDuckGoProvider
];

// Providers picked only by id (`provider` or `defaultProvider`), never by the
// auto chain below. Keenable and Firecrawl need no key, so they are always
// "available" and would otherwise jump ahead of the DuckDuckGo fallback.
// SpecStream, TinyFish and SearchApi are keyed, but a key alone should not change the
// provider for an existing setup.
const OPT_IN_PROVIDERS: SearchProvider[] = [KeenableProvider, FirecrawlProvider, SpecStreamProvider, TinyFishProvider, SearchApiProvider];

const findProvider = (id: string): SearchProvider | undefined =>
  ALL_PROVIDERS.find(p => p.id === id) ?? OPT_IN_PROVIDERS.find(p => p.id === id);

export const resolveProvider = (requested: string | undefined, config: WebConfig): SearchProvider => {
  if (requested) {
    const provider = findProvider(requested);
    if (provider) return provider;
  }
  
  if (config.defaultProvider && config.defaultProvider !== 'auto') {
    const provider = findProvider(config.defaultProvider);
    if (provider && provider.isAvailable(config)) return provider;
  }

  // Brave -> Tavily -> Perplexity -> SearXNG -> DuckDuckGo
  for (const provider of ALL_PROVIDERS) {
    if (provider.isAvailable(config)) return provider;
  }
  
  return DuckDuckGoProvider;
};

export const executeSearch = async (
  queries: string[],
  options: SearchOptions,
  config: WebConfig
): Promise<{ provider: string; results: SearchResultItem[] }> => {
  if (queries.length === 0) {
    throw new Error('Queries array is empty');
  }

  const provider = resolveProvider(options.provider, config);
  const limit = pLimit(3);
  
  const results = await Promise.all(queries.map(q => limit(async () => provider.search(q, options, config))));
  let merged = results.flat();

  
  if (options.domainFilter && options.domainFilter.length > 0) {
    merged = merged.filter((r) => {
      try {
        // A Google wrapper's `site` is unverified response metadata, not the
        // destination. Do not let it satisfy a caller's domain filter.
        if (provider.id === 'searchapi' && isGoogleRedirect(r.url)) return false;
        const h = r.site ?? new URL(r.url).hostname;
        return options.domainFilter!.some((d) => h === d || h.endsWith('.' + d));
      } catch {
        return false;
      }
    });
  }

  const unique = Array.from(new Map(merged.map(r => {
    try {
      const url = new URL(r.url);
      url.hash = '';
      const canonical = url.toString().replace(/\/$/, '');
      return [canonical, { ...r, url: canonical }];
    } catch {
      return [r.url, r];
    }
  })).values());
  
  return { provider: provider.id, results: unique };
};
