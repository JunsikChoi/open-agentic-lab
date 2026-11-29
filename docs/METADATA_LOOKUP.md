# Crossref bibliographic lookup

The private lab can retrieve bibliographic metadata for a fixed research theme. A refresh makes a single read request to Crossref. Opening the dashboard, browsing the catalogue, starting a project and reading cached results do not initiate retrieval. Source verification, data rights, novelty checks and project triage remain separate operator decisions.

## What is sent

The public REST service supports requests without an account. The adapter sends one of the following reviewed query strings to `https://api.crossref.org/works`, using `query.bibliographic`, `rows=5` and `select=DOI,title,published`. Crossref selects relevance order. The adapter supplies an application user agent. It does not include an email address, lab ID, local question, key or project records in the request. Crossref receives the normal connection metadata, including the requesting IP. See [Crossref REST API](https://www.crossref.org/documentation/retrieve-metadata/rest-api/) and [selecting fields and rows](https://www.crossref.org/documentation/retrieve-metadata/rest-api/tips-for-using-the-crossref-rest-api/).

| Domain | Query |
| --- | --- |
| hydrology | observed daily river discharge out-of-basin benchmark |
| observational_astronomy | periodic variable star photometry independent survey validation |
| climate_science | urban air temperature satellite surface temperature comparison |
| environmental_monitoring | urban in-situ temperature station observational comparison |
| energy_data | building load forecasting held-out building benchmark |

Requests use a fixed TLS host, direct connection and a five-second socket timeout. The body reader checks a ten-second elapsed deadline between reads and rejects responses larger than 64 KiB. Response redirects are refused. The service waits at least one minute between refreshes across all domains in one lab and permits one request at a time. A 429 records a backoff of at least 15 minutes and honors any longer valid Retry-After. Retries require another explicit operator command. See [Crossref access, rate limits and caching guidance](https://www.crossref.org/documentation/retrieve-metadata/rest-api/access-and-authentication/).

## Read and refresh

`MetadataLookup(store).cached(domain)` is an offline read. `refresh(domain)` enables one network request. `snapshot(domain, revision)` retrieves an exact historical success offline. Successful snapshots contain normalized DOI, title and publication year, the original fixed query, retrieval time, normalization exclusions and SHA-256 of the raw response. Raw responses, abstracts and full text are excluded from storage. The DOI parser accepts a conservative ASCII subset. It normalizes casing and deduplicates DOIs within the page. Missing titles and years are null. The `skipped` count includes repeated and unusable identifiers. Empty results provide no evidence about prior work.

The separate schema-v1 cache lives in the private data directory. Each completed attempt appends a row in one transaction. Interrupted refreshes leave the previous snapshot available. Failures record an error code and retry time. A refresh rejected during cooldown leaves the journal untouched.

SQLite stores a distinct application ID and schema version for this cache. Both reads and writes check the header. Foreign and newer files are refused. A headerless development cache is readable only if its sole schema object exactly matches the original attempts table. The next completed refresh upgrades this layout in the same transaction, preserving revision IDs and adding database triggers that reject updates and deletion. A failed migration rolls back. Before upgrading an installation, make a copy of the private directory with all writers stopped.

| Status | Meaning |
| --- | --- |
| empty | This domain has no completed attempt. |
| fresh | A successful snapshot exists and is less than 24 hours old. An empty page can be fresh. |
| stale | The last success is at least 24 hours old, the query changed, or a subsequent refresh failed. The last success remains visible. |
| unavailable | An attempt failed before the first success. |

Bibliographic matches remain unverified leads. Compare the paper and dataset records, publication status, corrections, scope and search coverage before using any match in a study. The lookup creates no project and grants no research permissions.

Run `python -m unittest -v tests.test_metadata` for offline coverage of the exact HTTP request, cooldown and concurrent refresh, rejected redirects, invalid content, normalization, history, stale data and recovery. All network responses in this suite are synthetic.
