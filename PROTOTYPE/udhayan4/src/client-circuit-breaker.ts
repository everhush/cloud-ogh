export type CircuitResult<T> =
  | { ok: true; mode: "connected"; data: T }
  | { ok: false; mode: "local_continue"; reason: string };

/**
 * Reference client-side circuit breaker proving CSI's Local Continuity Guarantee:
 * if the cloud provider fails, times out, or returns 5xx mid-stream, local RTMP/RTMPS
 * multistreaming MUST continue uninterrupted.
 */
export class CsiCircuitBreaker {
  private failures = 0;
  private openUntilMs = 0;
  private readonly threshold: number;
  private readonly cooldownMs: number;

  constructor(threshold = 2, cooldownMs = 5000) {
    this.threshold = threshold;
    this.cooldownMs = cooldownMs;
  }

  isOpen(): boolean {
    return Date.now() < this.openUntilMs;
  }

  async call<T>(fn: () => Promise<Response>): Promise<CircuitResult<T>> {
    if (this.isOpen()) {
      return { ok: false, mode: "local_continue", reason: "circuit_open" };
    }
    try {
      const res = await fn();
      if (res.status >= 500) {
        this.recordFailure();
        return { ok: false, mode: "local_continue", reason: `provider_http_${res.status}` };
      }
      this.failures = 0;
      const data = (await res.json()) as T;
      return { ok: true, mode: "connected", data };
    } catch (err) {
      this.recordFailure();
      return {
        ok: false,
        mode: "local_continue",
        reason: err instanceof Error ? err.message : "network_error",
      };
    }
  }

  private recordFailure(): void {
    this.failures += 1;
    if (this.failures >= this.threshold) {
      this.openUntilMs = Date.now() + this.cooldownMs;
    }
  }
}
