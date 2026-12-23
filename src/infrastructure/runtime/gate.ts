import { singleton } from "./singleton";

/** The server is at capacity (or the Hub quota is spent): retry after a while. */
export class ServerBusyError extends Error {
  constructor(public readonly retryAfterSec: number, message = "Many people are unwrapping right now. Please try again in a moment.") {
    super(message);
    this.name = "ServerBusyError";
  }
}

export interface GateOptions {
  /** Jobs running at the same time. */
  concurrency: number;
  /** Jobs allowed to wait; one more is refused at once. */
  maxQueue: number;
  /** Longest wait for a free slot before the job is refused. */
  maxWaitMs: number;
  /** What a refused caller is told to wait. */
  retryAfterSec: number;
}

interface Waiter {
  start: () => void;
  timer: ReturnType<typeof setTimeout>;
}

/** FIFO concurrency limit with a bounded queue: refuses work instead of piling it up. */
export class Gate {
  private running = 0;
  private readonly waiting: Waiter[] = [];

  constructor(private readonly o: GateOptions) {}

  get stats() {
    return { running: this.running, waiting: this.waiting.length };
  }

  async run<T>(job: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await job();
    } finally {
      const next = this.waiting.shift();
      if (next) {
        // The slot is handed over: `running` does not change.
        clearTimeout(next.timer);
        next.start();
      } else this.running -= 1;
    }
  }

  private acquire(): Promise<void> {
    if (this.running < this.o.concurrency) {
      this.running += 1;
      return Promise.resolve();
    }
    if (this.waiting.length >= this.o.maxQueue) return Promise.reject(new ServerBusyError(this.o.retryAfterSec));
    return new Promise((resolve, reject) => {
      const waiter: Waiter = {
        start: resolve,
        timer: setTimeout(() => {
          this.waiting.splice(this.waiting.indexOf(waiter), 1);
          reject(new ServerBusyError(this.o.retryAfterSec));
        }, this.o.maxWaitMs),
      };
      this.waiting.push(waiter);
    });
  }
}

/** Fresh generations (Hub reads + AI + card). Cached reports never wait here. */
export const generationGate = () =>
  singleton("gate:generation", () => new Gate({ concurrency: 6, maxQueue: 40, maxWaitMs: 25_000, retryAfterSec: 15 }));

/** Hub Twin computations (many small Hub reads each). */
export const twinGate = () => singleton("gate:twin", () => new Gate({ concurrency: 2, maxQueue: 30, maxWaitMs: 20_000, retryAfterSec: 20 }));

/** CPU-heavy image work (2 vCPU): card PNGs and thumbnails. */
export const imageGate = () => singleton("gate:image", () => new Gate({ concurrency: 2, maxQueue: 200, maxWaitMs: 20_000, retryAfterSec: 5 }));
