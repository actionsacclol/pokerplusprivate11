// The simulator, off the UI thread.
//
// A 5,000-hand run is thirty seconds of solving; nothing that long belongs on
// the thread that draws the page. The worker plays hands in small batches and
// yields between them so a cancel can land, posts progress as it goes, and
// sends back statistics rather than every hand — the per-hand results (one
// number each) come along for the bankroll bootstrap, the decision trails do
// not.

import { Simulation, bankroll, type BankrollConfig, type SimConfig, type SimStats, type DuplicateStats } from '@shared/sim';

export interface RunRequest {
  type: 'run';
  id: number;
  cfg: Omit<SimConfig, 'onProgress' | 'progressEvery'>;
}
export interface BankrollRequest {
  type: 'bankroll';
  id: number;
  cfg: BankrollConfig;
}
export interface CancelRequest {
  type: 'cancel';
}
export type WorkerRequest = RunRequest | BankrollRequest | CancelRequest;

export interface RunSummary {
  stats: SimStats;
  statsB?: SimStats;
  duplicate?: DuplicateStats;
  results: number[];
  resultsB?: number[];
  poolSize: number;
}
export type WorkerReply =
  | { type: 'progress'; id: number; done: number; total: number }
  | { type: 'result'; id: number; summary: RunSummary }
  | { type: 'bankroll'; id: number; stats: ReturnType<typeof bankroll> }
  | { type: 'error'; id: number; message: string }
  | { type: 'cancelled'; id: number };

const post = (m: WorkerReply): void => (self as unknown as { postMessage: (x: WorkerReply) => void }).postMessage(m);
let cancelled = false;

const yieldToQueue = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

async function run(req: RunRequest): Promise<void> {
  cancelled = false;
  const sim = new Simulation(req.cfg);
  let done = false;
  while (!done) {
    done = sim.step(25);
    post({ type: 'progress', id: req.id, done: sim.done, total: sim.total });
    await yieldToQueue();
    if (cancelled) {
      post({ type: 'cancelled', id: req.id });
      return;
    }
  }
  const r = sim.result();
  post({
    type: 'result',
    id: req.id,
    summary: {
      stats: r.stats,
      statsB: r.statsB,
      duplicate: r.duplicate,
      results: r.hands.map((h) => h.result),
      resultsB: r.handsB?.map((h) => h.result),
      poolSize: r.poolSize,
    },
  });
}

self.addEventListener('message', (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data;
  if (msg.type === 'cancel') {
    cancelled = true;
    return;
  }
  try {
    if (msg.type === 'run') void run(msg);
    else if (msg.type === 'bankroll') post({ type: 'bankroll', id: msg.id, stats: bankroll(msg.cfg) });
  } catch (err) {
    post({ type: 'error', id: msg.id, message: err instanceof Error ? err.message : String(err) });
  }
});
