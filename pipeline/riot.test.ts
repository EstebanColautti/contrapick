import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeadlineError, RiotAuthError, RiotClient } from './riot';

const KEY = 'RGAPI-secreta';
const HOST = 'na1.api.riotgames.com';
type Reply = Response | Error;

const status = (code: number, headers: Record<string, string> = {}) => new Response('{}', { status: code, headers });
const ok = (body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { headers });

function setup(reply: (n: number, url: string) => Reply, deadline?: number) {
  const clock = { t: 0 };
  const sleeps: number[] = [];
  const fetchFn = vi.fn(async (url: unknown, _init?: RequestInit) => {
    const r = reply(fetchFn.mock.calls.length, String(url));
    if (r instanceof Error) throw r;
    return r;
  });
  const client = new RiotClient(KEY, {
    fetchFn: fetchFn as unknown as typeof fetch,
    deadline,
    now: () => clock.t,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock.t += ms;
    },
  });
  return { client, clock, sleeps, fetchFn };
}

afterEach(() => vi.restoreAllMocks());

describe('RiotClient', () => {
  it('sends X-Riot-Token', async () => {
    const { client, fetchFn } = setup(() => ok({ a: 1 }));
    expect(await client.get(HOST, '/x')).toEqual({ a: 1 });
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe(`https://${HOST}/x`);
    expect(init?.headers).toEqual({ 'X-Riot-Token': KEY });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('returns null on 404', async () => {
    const { client, fetchFn } = setup(() => status(404));
    expect(await client.get(HOST, '/x')).toBeNull();
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('retries after 429 using Retry-After', async () => {
    const { client, sleeps } = setup((n) => (n === 1 ? status(429, { 'Retry-After': '7' }) : ok(1)));
    expect(await client.get(HOST, '/x')).toBe(1);
    expect(sleeps).toEqual([7_000]);
  });

  it('waits 1 s on 429 without Retry-After', async () => {
    const { client, sleeps } = setup((n) => (n === 1 ? status(429) : ok(1)));
    expect(await client.get(HOST, '/x')).toBe(1);
    expect(sleeps).toEqual([1_000]);
  });

  it('gives up after 10 429s', async () => {
    const { client, fetchFn } = setup(() => status(429));
    await expect(client.get(HOST, '/x')).rejects.toThrow('429');
    expect(fetchFn).toHaveBeenCalledTimes(10);
  });

  it.each([
    ['5xx', () => status(503)],
    ['network errors', () => new TypeError('fetch failed')],
    ['broken bodies', () => new Response('{"a":')],
  ])('retries %s 3 times then throws', async (_name, reply) => {
    const { client, fetchFn, sleeps } = setup(reply);
    await expect(client.get(HOST, '/x')).rejects.toThrow(HOST);
    expect(fetchFn).toHaveBeenCalledTimes(4);
    expect(sleeps).toEqual([1_000, 2_000, 4_000]);
  });

  it('throws on other 4xx without retry', async () => {
    const { client, fetchFn } = setup(() => status(400));
    await expect(client.get(HOST, '/x')).rejects.toThrow('400');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it.each([401, 403])('throws RiotAuthError on %i', async (code) => {
    const { client, fetchFn } = setup(() => status(code));
    await expect(client.get(HOST, '/x')).rejects.toBeInstanceOf(RiotAuthError);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('throws DeadlineError after deadline', async () => {
    const { client, clock, fetchFn } = setup(() => ok(1), 1_000);
    await client.get(HOST, '/x');
    clock.t = 1_001;
    await expect(client.get(HOST, '/x')).rejects.toBeInstanceOf(DeadlineError);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Retry-After', () => status(429, { 'Retry-After': '60' })],
    ['backoff', () => status(500)],
  ])('does not sleep past the deadline: %s', async (_name, reply) => {
    const { client, sleeps } = setup(reply, 500);
    await expect(client.get(HOST, '/x')).rejects.toBeInstanceOf(DeadlineError);
    expect(sleeps).toEqual([]);
  });

  it('does not sleep past the deadline: rate limit', async () => {
    const { client, sleeps } = setup(() => ok(1), 500);
    for (let i = 0; i < 19; i++) await client.get(HOST, '/x');
    await expect(client.get(HOST, '/x')).rejects.toBeInstanceOf(DeadlineError);
    expect(sleeps).toEqual([]);
  });

  describe('after a rejected key', () => {
    const OTHER = 'kr.api.riotgames.com';

    // La espera de OTHER queda abierta hasta release(); HOST responde 403 mientras tanto.
    async function abortWhileWaiting(other: () => Reply, before = 0) {
      let release = () => {};
      let sleeps = 0;
      const urls: string[] = [];
      const client = new RiotClient(KEY, {
        fetchFn: (async (url: unknown) => {
          urls.push(String(url));
          const r = String(url).includes(HOST) ? status(403) : other();
          if (r instanceof Error) throw r;
          return r;
        }) as typeof fetch,
        now: () => 0,
        sleep: () => {
          if (++sleeps > 1) throw new Error('segunda espera');
          return new Promise((resolve) => (release = resolve));
        },
      });
      for (let i = 0; i < before; i++) await client.get(OTHER, '/x');
      const waiting = client.get(OTHER, '/x').catch((e: unknown) => e);
      await vi.waitFor(() => expect(sleeps).toBe(1));
      await expect(client.get(HOST, '/x')).rejects.toBeInstanceOf(RiotAuthError);
      const sent = urls.length;
      release();
      expect(await waiting).toBeInstanceOf(RiotAuthError);
      expect(urls).toHaveLength(sent);
      return { client, urls };
    }

    it.each([
      ['rate limit', () => ok(1), 19],
      ['Retry-After', () => status(429, { 'Retry-After': '60' }), 0],
      ['backoff', () => status(503), 0],
    ])('a request waiting on %s is not sent', async (_name, other, before) => {
      await abortWhileWaiting(other, before);
    });

    it('new requests are not sent', async () => {
      const { client, fetchFn } = setup(() => status(401));
      await expect(client.get(HOST, '/x')).rejects.toBeInstanceOf(RiotAuthError);
      await expect(client.get(OTHER, '/x')).rejects.toBeInstanceOf(RiotAuthError);
      expect(fetchFn).toHaveBeenCalledTimes(1);
    });
  });

  it('adopts X-App-Rate-Limit per host', async () => {
    const { client, sleeps } = setup((_n, url) =>
      url.includes(HOST) ? ok(1, { 'X-App-Rate-Limit': '500:10' }) : ok(1),
    );
    for (let i = 0; i < 100; i++) await client.get(HOST, '/x');
    expect(sleeps).toEqual([]);
    for (let i = 0; i < 20; i++) await client.get('kr.api.riotgames.com', '/x');
    expect(sleeps).toEqual([1_000]);
  });

  it('never logs the key', async () => {
    const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
    const spies = methods.map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const replies: Reply[] = [status(403), status(400), status(500), status(429), new TypeError(`bad header ${KEY}`)];
    for (const r of replies) {
      const { client } = setup(() => r);
      const e = (await client.get(HOST, '/x').catch((x: unknown) => x)) as Error;
      expect(e).toBeInstanceOf(Error);
      expect(`${e.message} ${e.stack} ${String(e.cause)}`).not.toContain(KEY);
    }
    expect(JSON.stringify(spies.map((s) => s.mock.calls))).not.toContain(KEY);
  });
});
