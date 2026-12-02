/**
 * The heavy work of the MCP tools, off the main thread.
 *
 * `simulate()` is synchronous and a paired run of two thousand hands takes
 * tens of seconds; a replay of a thousand recorded decisions is the same
 * order. On the main thread that is the UI frozen and, worse, the autopilot
 * loop not reading the table. So the tools spawn this as a worker thread: the
 * job comes in as `workerData`, progress and the result go back as messages,
 * and the main process stays responsive.
 *
 * Bundled as its own entry (vite.config.ts) and, in a packaged build, compiled
 * to bytecode like the main process (scripts/harden.mjs) — it carries the
 * whole engine, so it gets the same treatment.
 */

import { parentPort, workerData } from 'node:worker_threads';
import { simulate, type SimConfig } from '@shared/sim';
import { replayDecisions, type RecordedDecision, type ReplayCandidate, type ReplayOptions } from '@shared/analysis/replay';

export type WorkerJob =
  | { kind: 'simulate'; sim: SimConfig }
  | { kind: 'replay'; decisions: RecordedDecision[]; candidates: ReplayCandidate[]; opts: ReplayOptions };

const port = parentPort;
if (!port) throw new Error('simWorker must run as a worker thread');

const job = workerData as WorkerJob;
try {
  if (job.kind === 'replay') {
    port.postMessage({ result: replayDecisions(job.decisions, job.candidates, job.opts) });
  } else {
    const result = simulate({
      ...job.sim,
      progressEvery: job.sim.progressEvery ?? 100,
      onProgress: (done, total) => port.postMessage({ progress: { done, total } }),
    });
    // Stats only. The per-hand summaries with their decision trails are the
    // bulk of the result and nothing across this boundary needs them.
    port.postMessage({
      result: {
        stats: result.stats,
        statsB: result.statsB ?? null,
        duplicate: result.duplicate ?? null,
        poolSize: result.poolSize,
      },
    });
  }
} catch (err) {
  port.postMessage({ error: (err as Error)?.message ?? String(err) });
}
