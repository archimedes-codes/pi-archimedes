# @pi-archimedes/web

Web search and content extraction package for the Pi Archimedes agent.

## Tools

- `web_search`: Search the web using configured providers (Brave, Tavily, Perplexity, OpenAI, SearXNG, DuckDuckGo, and opt-in Keenable, Firecrawl, SpecStream, TinyFish and SearchApi).
- `fetch_content`: Extract readable content from URLs, with specialized handlers for GitHub, YouTube, and PDFs.
- `get_search_content`: Retrieve and optionally search through cached search/fetch results.

## Configuration

Settings are read from `~/.pi/agent/settings.json` under the `archimedes.web` namespace, or via environment variables:

- `braveApiKey` / `BRAVE_API_KEY`
- `tavilyApiKey` / `TAVILY_API_KEY`
- `keenableApiKey` / `KEENABLE_API_KEY` (optional, see below)
- `firecrawlApiKey` / `FIRECRAWL_API_KEY` (optional, see below)
- `specstreamApiKey` / `SPECSTREAM_API_KEY` (opt-in, see below)
- `searchapiApiKey` / `SEARCHAPI_API_KEY` (opt-in, see below)
- `tinyfishApiKey` / `TINYFISH_API_KEY` (opt-in, see below)
- `openaiApiKey` / `OPENAI_API_KEY`
- `perplexityApiKey` / `PERPLEXITY_API_KEY`
- `searxngUrl` / `SEARXNG_URL`
- `proxy` / `HTTP_PROXY` / `HTTPS_PROXY`

### Keenable (opt-in)

[Keenable](https://keenable.ai) is never picked by the automatic Brave → Tavily → Perplexity → SearXNG → DuckDuckGo chain. Use it with `provider: "keenable"` on a `web_search` call, or set `"defaultProvider": "keenable"` under `archimedes.web`.

It works without a key: requests then go to Keenable's public endpoint, which is rate limited per IP. On its default data policy Keenable logs requests with the query, results and IP, with or without a key ([data and privacy](https://docs.keenable.ai/data-privacy)). Set `keenableApiKey` / `KEENABLE_API_KEY` to use the keyed endpoint and get higher limits.

### Firecrawl (opt-in)

[Firecrawl](https://firecrawl.dev) Search is never picked by the automatic Brave → Tavily → Perplexity → SearXNG → DuckDuckGo chain. Use it with `provider: "firecrawl"` on a `web_search` call, or set `"defaultProvider": "firecrawl"` under `archimedes.web`.

It works without a key, within a rate limit. Set `firecrawlApiKey` / `FIRECRAWL_API_KEY` to send a key with requests. With a key, the same key also reaches data providers through [Firecrawl Alexandria](https://alexandria.firecrawl.dev/benchmarks/developer-docs).

### SpecStream (opt-in)

[SpecStream](https://specstream.ai) is never picked by the automatic chain, even when its key is set. Set `specstreamApiKey` / `SPECSTREAM_API_KEY`, then use `provider: "specstream"` on a `web_search` call, or set `"defaultProvider": "specstream"` under `archimedes.web`. Without a key, `defaultProvider` falls back to the automatic chain.

Requests use SpecStream's fast search tier and return up to 20 results per query.

### SearchApi (opt-in)

[SearchApi](https://www.searchapi.io) returns Google results. It is never picked by the automatic chain, even when its key is set. Set `searchapiApiKey` / `SEARCHAPI_API_KEY`, then use `provider: "searchapi"` on a `web_search` call, or set `"defaultProvider": "searchapi"` under `archimedes.web`. Without a key, `defaultProvider` falls back to the automatic chain.

Each query returns one page of Google results, up to 10. Some links are Google redirects (`google.com/goto?...`). Those results show the reported site in the title, as in `Title (site.com)`, but that metadata is not verified redirect destination. While `domainFilter` is active, Google redirect results are excluded because their destination cannot be verified from the search response; direct result URLs are filtered normally. `fetch_content` reports the final URL after redirects and may not be able to open a Google redirect.

An explicit `provider` must name a provider supported by the running build. An older build that does not know `searchapi` cannot honor that selection; do not roll back to such a build for callers using it.

### TinyFish (opt-in)

[TinySearch](https://docs.tinyfish.ai/tinysearch) from TinyFish is never picked by the automatic chain, even when its key is set. Set `tinyfishApiKey` / `TINYFISH_API_KEY`, then use `provider: "tinyfish"` on a `web_search` call, or set `"defaultProvider": "tinyfish"` under `archimedes.web`. Without a key, `defaultProvider` falls back to the automatic chain.

TinySearch has no result-count parameter: one page comes back and is cut to `numResults` (at most 10). No location or language is sent, so results use TinySearch's default of US/English. `domainFilter` is also sent to TinySearch as `include_domains` (up to 1000 characters of domains; past that, only the local filter applies). Each request carries an `X-TF-Client-Name: pi-archimedes` header, a fixed string with no user or machine data, so TinyFish can tell this integration's traffic apart.

## Features

- Multi-provider search routing.
- Cached content retrieval.
- Intelligent content extraction.
- Dynamic TUI rendering.
