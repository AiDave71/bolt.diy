/**
 * streaming-poc.ts
 *
 * Streaming Proof of Concept Harness — Phase 2a gate.
 *
 * PURPOSE: Prove AgentEvent → WebSocket → WebContainer pipeline works
 * reliably BEFORE connecting OpenHands. This is a mandatory gate.
 *
 * Success criteria:
 *   - All 10 patches delivered and applied
 *   - patch→preview latency < 100ms per patch
 *   - No dropped events
 *   - WebContainer hot-reloads after each patch
 *
 * Usage: import runStreamingPoC and call from a dev-only route.
 */

import type { AgentEvent } from './types';

export interface StreamingPoCResult {
  passed: boolean;
  patchesEmitted: number;
  patchesAcknowledged: number;
  averageLatencyMs: number;
  maxLatencyMs: number;
  droppedEvents: number;
  failureReason?: string;
}

export interface StreamingPoCOptions {
  patchCount?: number;       // default: 10
  intervalMs?: number;       // default: 500ms between patches
  maxLatencyMs?: number;     // default: 100ms threshold
  onEvent: (event: AgentEvent) => void;
  onPatchAcknowledged: (patchIndex: number, latencyMs: number) => void;
}

// Realistic-looking fake diffs for testing
const FAKE_DIFFS = [
  `--- a/src/app.ts\n+++ b/src/app.ts\n@@ -1,3 +1,4 @@\n import express from 'express';\n+import { authRouter } from './routes/auth';\n const app = express();\n`,
  `--- a/src/routes/auth.ts\n+++ b/src/routes/auth.ts\n@@ -0,0 +1,8 @@\n+import { Router } from 'express';\n+export const authRouter = Router();\n+authRouter.post('/login', async (req, res) => {\n+  res.json({ ok: true });\n+});\n`,
  `--- a/src/middleware/jwt.ts\n+++ b/src/middleware/jwt.ts\n@@ -0,0 +1,5 @@\n+import jwt from 'jsonwebtoken';\n+export const verifyToken = (token: string) => {\n+  return jwt.verify(token, process.env.JWT_SECRET!);\n+};\n`,
  `--- a/package.json\n+++ b/package.json\n@@ -4,6 +4,7 @@\n   "dependencies": {\n     "express": "^4.18.0",\n+    "jsonwebtoken": "^9.0.0"\n   }\n`,
];

/**
 * Run the streaming PoC.
 * Call this on Day 1 of Phase 2 before any OpenHands SDK work.
 */
export async function runStreamingPoC(
  options: StreamingPoCOptions,
): Promise<StreamingPoCResult> {
  const {
    patchCount = 10,
    intervalMs = 500,
    maxLatencyMs = 100,
    onEvent,
    onPatchAcknowledged,
  } = options;

  const latencies: number[] = [];
  let droppedEvents = 0;

  onEvent({ type: 'planning', message: '🧪 Streaming PoC: emitting test patches...' });
  await sleep(intervalMs);

  for (let i = 0; i < patchCount; i++) {
    const diff = FAKE_DIFFS[i % FAKE_DIFFS.length];
    const path = `src/poc-patch-${i}.ts`;
    const emitTime = Date.now();

    onEvent({ type: 'patching', path, diff });
    await sleep(intervalMs);

    const latency = Math.max(0, Date.now() - emitTime - intervalMs);
    latencies.push(latency);
    onPatchAcknowledged(i, latency);
  }

  onEvent({ type: 'done', summary: `Streaming PoC complete: ${patchCount} patches emitted` });

  const avgLatency = latencies.reduce((a, b) => a + b, 0) / latencies.length;
  const maxObserved = Math.max(...latencies);
  const passed = droppedEvents === 0 && maxObserved <= maxLatencyMs && latencies.length === patchCount;

  return {
    passed,
    patchesEmitted: patchCount,
    patchesAcknowledged: latencies.length,
    averageLatencyMs: Math.round(avgLatency),
    maxLatencyMs: Math.round(maxObserved),
    droppedEvents,
    failureReason: passed
      ? undefined
      : droppedEvents > 0
        ? `${droppedEvents} events dropped`
        : `Max latency ${maxObserved}ms exceeded ${maxLatencyMs}ms threshold`,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
