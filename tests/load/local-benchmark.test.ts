import http from 'node:http';
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';

vi.mock('../../server/services/firebaseAuthAdmin.ts', () => ({
  isAuthVerifierReady: () => true,
  verifyFirebaseIdToken: vi.fn(async (token: string) => ({
    uid: token,
    name: token,
    email: `${token}@load.test`,
    email_verified: true,
  })),
}));

import { createExpressApp } from '../../server/app.ts';
import { resetInMemoryRateLimits } from '../../server/middleware/rateLimiter.ts';
import { wsHub } from '../../server/services/wsHub.ts';

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

async function runStage(baseUrl: string, wsBaseUrl: string, concurrency: number) {
  resetInMemoryRateLimits();
  const cpuStart = process.cpuUsage();
  const memStart = process.memoryUsage();
  const healthLatencies: number[] = [];
  const apiLatencies: number[] = [];
  const wsLatencies: number[] = [];
  let healthErrors = 0;
  let apiErrors = 0;
  let apiRateLimited = 0;
  let wsErrors = 0;

  // 1. Concurrent /health probe requests (simulating unthrottled L7/probe load)
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      const t0 = performance.now();
      try {
        const res = await fetch(`${baseUrl}/health`);
        if (res.status !== 200) healthErrors++;
        await res.arrayBuffer();
      } catch {
        healthErrors++;
      } finally {
        healthLatencies.push(performance.now() - t0);
      }
    })
  );

  // 2. Concurrent authenticated API requests with distinct X-Forwarded-For client IPs
  // (trust proxy = 1; simulates distributed real users rather than single-NAT bottleneck)
  await Promise.all(
    Array.from({ length: concurrency }, async (_, i) => {
      const t0 = performance.now();
      const oct3 = Math.floor(i / 250) + 1;
      const oct4 = (i % 250) + 1;
      try {
        const res = await fetch(`${baseUrl}/api/v1/chats/config`, {
          headers: {
            Authorization: `Bearer load_user_${i}`,
            'X-Forwarded-For': `10.0.${oct3}.${oct4}`,
          },
        });
        if (res.status === 429) apiRateLimited++;
        else if (res.status !== 200) apiErrors++;
        await res.arrayBuffer();
      } catch {
        apiErrors++;
      } finally {
        apiLatencies.push(performance.now() - t0);
      }
    })
  );

  // 3. Concurrent WebSocket connections + typing/presence broadcast latency
  const sockets: WebSocket[] = [];
  await Promise.all(
    Array.from({ length: concurrency }, (_, i) => {
      return new Promise<void>((resolve) => {
        const t0 = performance.now();
        const ws = new WebSocket(`${wsBaseUrl}/ws`);
        const timer = setTimeout(() => {
          wsErrors++;
          resolve();
        }, 15_000);

        ws.once('open', () => {
          ws.send(JSON.stringify({ type: 'auth', token: `load_user_${i}` }));
        });

        const onMsg = (raw: WebSocket.RawData) => {
          try {
            const parsed = JSON.parse(raw.toString()) as { type?: string };
            if (parsed.type === 'presence:snapshot') {
              clearTimeout(timer);
              ws.off('message', onMsg);
              ws.send(JSON.stringify({ type: 'chat:subscribe', chatId: 'load_room_1' }));
              wsLatencies.push(performance.now() - t0);
              sockets.push(ws);
              resolve();
            }
          } catch {
            // ignore
          }
        };
        ws.on('message', onMsg);

        ws.once('error', () => {
          clearTimeout(timer);
          wsErrors++;
          resolve();
        });
      });
    })
  );

  // Allow in-flight chat:subscribe frames to settle before timing fanout delivery
  await new Promise((r) => setTimeout(r, 50));

  // Measure real WS fanout delivery latency on 1 broadcast if >= 2 sockets connected
  let fanoutMs = 0;
  if (sockets.length >= 2) {
    const sender = sockets[0];
    const receiver = sockets[sockets.length - 1];
    fanoutMs = await new Promise<number>((resolve) => {
      const t0 = performance.now();
      const timeout = setTimeout(() => resolve(-1), 5000);
      const onMsg = (raw: WebSocket.RawData) => {
        try {
          const parsed = JSON.parse(raw.toString()) as { type?: string; chatId?: string };
          if (parsed.type === 'typing:update' && parsed.chatId === 'load_room_1') {
            clearTimeout(timeout);
            receiver.off('message', onMsg);
            resolve(Number((performance.now() - t0).toFixed(2)));
          }
        } catch {
          // ignore
        }
      };
      receiver.on('message', onMsg);
      sender.send(JSON.stringify({ type: 'typing:start', chatId: 'load_room_1' }));
    });
  }

  await Promise.all(
    sockets.map(
      (ws) =>
        new Promise<void>((resolve) => {
          if (ws.readyState === WebSocket.CLOSED) return resolve();
          ws.once('close', () => resolve());
          ws.close(1000, 'Load stage complete');
        })
    )
  );

  const cpuDelta = process.cpuUsage(cpuStart);
  const memEnd = process.memoryUsage();

  healthLatencies.sort((a, b) => a - b);
  apiLatencies.sort((a, b) => a - b);
  wsLatencies.sort((a, b) => a - b);

  return {
    concurrency,
    health: {
      requests: concurrency,
      errors: healthErrors,
      p50Ms: percentile(healthLatencies, 50),
      p95Ms: percentile(healthLatencies, 95),
      p99Ms: percentile(healthLatencies, 99),
    },
    api: {
      requests: concurrency,
      errors: apiErrors,
      rateLimited: apiRateLimited,
      errorRatePct: Number((((apiErrors + apiRateLimited) / concurrency) * 100).toFixed(2)),
      p50Ms: percentile(apiLatencies, 50),
      p95Ms: percentile(apiLatencies, 95),
      p99Ms: percentile(apiLatencies, 99),
    },
    ws: {
      connected: sockets.length,
      errors: wsErrors,
      connectP50Ms: percentile(wsLatencies, 50),
      connectP95Ms: percentile(wsLatencies, 95),
      connectP99Ms: percentile(wsLatencies, 99),
      typingDeliveryMs: fanoutMs,
    },
    resources: {
      cpuUserMs: Number((cpuDelta.user / 1000).toFixed(1)),
      cpuSystemMs: Number((cpuDelta.system / 1000).toFixed(1)),
      heapUsedMb: Number((memEnd.heapUsed / (1024 * 1024)).toFixed(1)),
      rssDeltaMb: Number(((memEnd.rss - memStart.rss) / (1024 * 1024)).toFixed(1)),
    },
  };
}

describe('Safe Local Load Benchmark (10 -> 1000 concurrent users)', () => {
  let server: http.Server;
  let baseUrl = '';
  let wsBaseUrl = '';

  beforeAll(async () => {
    const app = createExpressApp();
    server = http.createServer(app);
    wsHub.attach(server);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
          wsBaseUrl = `ws://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await wsHub.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('measures 10, 50, 100, 500, and 1000 concurrent virtual users safely', async () => {
    const stages = [10, 50, 100, 500, 1000];
    const results = [];
    for (const stage of stages) {
      results.push(await runStage(baseUrl, wsBaseUrl, stage));
    }
    console.log('LOAD_BENCHMARK_RESULTS=' + JSON.stringify(results));

    for (const r of results) {
      expect(r.health.errors).toBe(0);
      expect(r.api.errors).toBe(0);
      expect(r.ws.errors).toBe(0);
      expect(r.ws.connected).toBe(r.concurrency);
    }
  }, 60_000);
});
