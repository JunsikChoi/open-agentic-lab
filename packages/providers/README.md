# Provider adapters (planned)

Vendor-neutral interface for bounded, opt-in language-model suggestions and recorded usage. Provide an offline mock implementation before any live API integration. Treat returned content as untrusted and unverified. Adapters must not have arbitrary tools, local filesystem access, or hidden publication capability.

Actual provider authentication and billing remain the lab operator's responsibility. No credentials or API integration are included.

