import { DEFAULT_LIMITS, parseLimitHeader, RateLimiter, realSleep } from './rateLimiter';

export class RiotAuthError extends Error {}
export class DeadlineError extends Error {}

const TIMEOUT_MS = 30_000;
const MAX_THROTTLED = 10;
const BACKOFF_MS = [1_000, 2_000, 4_000];

export interface RiotClientOptions {
  fetchFn?: typeof fetch;
  deadline?: number; // epoch ms
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export class RiotClient {
  private readonly fetchFn: typeof fetch;
  private readonly deadline: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private rejected: RiotAuthError | null = null;
  private readonly hosts = new Map<string, { limiter: RateLimiter; adopted: boolean }>();

  constructor(private readonly apiKey: string, opts: RiotClientOptions = {}) {
    this.fetchFn = opts.fetchFn ?? fetch;
    this.deadline = opts.deadline ?? Infinity;
    this.now = opts.now ?? Date.now;
    const sleep = opts.sleep ?? realSleep;
    this.sleep = async (ms) => {
      this.checkKey();
      if (this.now() + ms > this.deadline) throw new DeadlineError('Tiempo agotado');
      await sleep(ms);
      this.checkKey(); // otro host pudo recibir el rechazo durante la espera
    };
  }

  async get<T>(host: string, path: string): Promise<T | null> {
    const h = this.hostState(host);
    let throttled = 0;
    let failures = 0;
    for (;;) {
      await h.limiter.acquire();
      this.checkKey();
      if (this.now() >= this.deadline) throw new DeadlineError('Tiempo agotado');

      let reason: string;
      try {
        const res = await this.fetchFn(`https://${host}${path}`, {
          headers: { 'X-Riot-Token': this.apiKey },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        this.adoptLimits(h, res);
        if (res.ok) return (await res.json()) as T;
        await res.body?.cancel().catch(() => {});
        if (res.status === 404) return null;
        if (res.status === 401 || res.status === 403) {
          this.rejected = new RiotAuthError(`Riot API ${host}: ${res.status}, clave sin permiso o vencida`);
          throw this.rejected;
        }
        if (res.status === 429) {
          if (++throttled >= MAX_THROTTLED) throw new RequestError(`Riot API ${host}: 429 repetido`);
          h.limiter.pause(retryAfterMs(res));
          continue;
        }
        if (res.status < 500) throw new RequestError(`Riot API ${host}: ${res.status}`);
        reason = String(res.status);
      } catch (e) {
        if (e instanceof RiotAuthError || e instanceof RequestError) throw e;
        // El mensaje original se descarta: fetch incluye el valor del header si es inválido.
        reason = 'sin respuesta válida';
      }

      const wait = BACKOFF_MS[failures++];
      if (wait === undefined) throw new RequestError(`Riot API ${host}: ${reason}`);
      await this.sleep(wait);
    }
  }

  private checkKey(): void {
    if (this.rejected) throw this.rejected;
  }

  private hostState(host: string) {
    let h = this.hosts.get(host);
    if (!h) {
      h = { limiter: new RateLimiter(DEFAULT_LIMITS, this.now, this.sleep), adopted: false };
      this.hosts.set(host, h);
    }
    return h;
  }

  private adoptLimits(h: { limiter: RateLimiter; adopted: boolean }, res: Response): void {
    if (h.adopted) return;
    const limits = parseLimitHeader(res.headers.get('X-App-Rate-Limit') ?? '');
    if (limits.length === 0) return;
    h.limiter.setLimits(limits);
    h.adopted = true;
  }
}

class RequestError extends Error {}

function retryAfterMs(res: Response): number {
  const s = Number(res.headers.get('Retry-After'));
  return s > 0 ? s * 1_000 : 1_000;
}
