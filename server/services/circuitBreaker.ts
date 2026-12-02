import CircuitBreaker from 'opossum';
import { logger } from './logger.ts';

export interface BreakerOptions<TArgs extends unknown[], TResult> {
  name: string;
  timeoutMs?: number;
  errorThresholdPercentage?: number;
  resetTimeoutMs?: number;
  fallback?: (...args: TArgs) => TResult | Promise<TResult>;
}

export function createResilientBreaker<TArgs extends unknown[], TResult>(
  action: (...args: TArgs) => Promise<TResult>,
  options: BreakerOptions<TArgs, TResult>
): CircuitBreaker<TArgs, TResult> {
  const breaker = new CircuitBreaker(action, {
    timeout: options.timeoutMs ?? 4000,
    errorThresholdPercentage: options.errorThresholdPercentage ?? 50,
    resetTimeout: options.resetTimeoutMs ?? 15000,
    volumeThreshold: 3,
  });

  if (options.fallback) {
    breaker.fallback(options.fallback);
  }

  breaker.on('open', () => {
    logger.warn('Circuit breaker opened', { breaker: options.name });
  });

  breaker.on('halfOpen', () => {
    logger.info('Circuit breaker half-open', { breaker: options.name });
  });

  breaker.on('close', () => {
    logger.info('Circuit breaker closed', { breaker: options.name });
  });

  breaker.on('failure', (err) => {
    logger.warn('Circuit breaker recorded failure', { breaker: options.name, err });
  });

  return breaker;
}

/**
 * Exponential backoff with full jitter strictly for idempotent operations.
 * Never wrap non-idempotent message creation writes in blind retries.
 */
export async function retryIdempotentWithJitter<T>(
  operation: () => Promise<T>,
  maxAttempts = 3,
  baseDelayMs = 120
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt === maxAttempts) break;
      const maxDelay = baseDelayMs * Math.pow(2, attempt - 1);
      const jitteredDelay = Math.floor(Math.random() * maxDelay);
      await new Promise((resolve) => setTimeout(resolve, jitteredDelay));
    }
  }
  throw lastError;
}
