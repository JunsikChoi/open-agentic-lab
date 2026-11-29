# 0002. Operator-triggered bibliographic metadata

The local evidence store and fixed catalogue are available offline. A literature check also needs a way to find recent citations without sending a private research question to a search service. Add one optional read-only Crossref lookup for each approved domain.

The caller explicitly requests a refresh. Each request sends a fixed public search phrase to the reviewed HTTPS endpoint, requests at most five records and limits response size, retries and refresh frequency. Retain a normalized, revisioned snapshot of the returned citation identifiers in a private cache with the query, retrieval time and response digest. An error leaves the prior snapshot available for inspection. Reading the cache never performs a refresh. A search hit is bibliographic metadata awaiting source verification. Candidate acceptance, access to full text, research execution and publication remain separate operator actions.

Keep this interface outside the research transaction. Provider credentials, lab records and human free text have no place in the network request. Fixtures exercise the transport and cache without depending on live Crossref availability. See the [lookup contract](../METADATA_LOOKUP.md) for limits, status fields and source documentation.
