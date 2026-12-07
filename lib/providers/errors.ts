export class ProviderError extends Error {
  readonly provider: string;

  constructor(message: string, provider: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "ProviderError";
    this.provider = provider;
  }
}

/** Quota journalier du provider épuisé (ex. quota GPU ZeroGPU). */
export class QuotaExceededError extends ProviderError {
  constructor(message: string, provider: string, options?: { cause?: unknown }) {
    super(message, provider, options);
    this.name = "QuotaExceededError";
  }
}
