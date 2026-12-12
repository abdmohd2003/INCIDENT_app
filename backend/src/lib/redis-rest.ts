import { env } from "../config/env.js";

export function createRedisRESTClient(
  url: string,
  token: string,
  fetcher: typeof fetch = fetch,
) {
  return async (command: (string | number)[]): Promise<unknown> => {
    // Credentials stay in headers; errors deliberately omit URL, body and token.
    try {
      const result = await fetcher(url, {
        method: "POST",
        redirect: "error",
        cache: "no-store",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(command),
        signal: AbortSignal.timeout(3000),
      });
      if (!result.ok) throw new Error("Redis REST request failed");
      const data = (await result.json()) as {
        result?: unknown;
        error?: unknown;
      };
      if (data.error || !("result" in data))
        throw new Error("Redis REST returned an invalid response");
      return data.result;
    } catch {
      throw new Error("Redis REST request failed");
    }
  };
}
export const redisREST = (command: (string | number)[]) =>
  createRedisRESTClient(
    env.UPSTASH_REDIS_REST_URL!,
    env.UPSTASH_REDIS_REST_TOKEN!,
  )(command);

// Increment, TTL and optional login block are one atomic operation.
export const consumeScript = `
local blocked = redis.call('pttl', KEYS[2])
if blocked > 0 then return {-1, blocked} end
local count = redis.call('incr', KEYS[1])
if count == 1 then redis.call('pexpire', KEYS[1], ARGV[2]) end
local ttl = redis.call('pttl', KEYS[1])
if count > tonumber(ARGV[1]) and tonumber(ARGV[3]) > 0 then
  redis.call('set', KEYS[2], '1', 'PX', ARGV[3]); ttl = tonumber(ARGV[3])
end
return {count, ttl}`;

export async function consumeRESTLimit(
  prefix: string,
  key: string,
  points: number,
  duration: number,
  block = 0,
) {
  const base = `${env.REDIS_PREFIX}:${prefix}:${key}`;
  const result = await redisREST([
    "EVAL",
    consumeScript,
    2,
    base,
    `${base}:blocked`,
    points,
    duration * 1000,
    block * 1000,
  ]);
  if (
    !Array.isArray(result) ||
    result.length !== 2 ||
    !result.every(Number.isFinite)
  )
    throw new Error("Invalid rate limit response");
  const [used, ttl] = result as number[];
  return {
    allowed: used >= 0 && used <= points,
    remaining: used < 0 ? 0 : Math.max(0, points - used),
    retryAfter: Math.max(1, Math.ceil(ttl / 1000)),
  };
}
