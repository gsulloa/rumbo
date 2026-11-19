export type SerialThrottle = <T>(task: () => Promise<T>) => Promise<T>;

/** Cola serial que separa el inicio de cada tarea en al menos `minIntervalMs`. */
export function createSerialThrottle(opts: {
  minIntervalMs: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}): SerialThrottle {
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let tail: Promise<unknown> = Promise.resolve();
  let lastStart = -Infinity;
  return <T>(task: () => Promise<T>): Promise<T> => {
    const run = tail.then(async () => {
      const wait = lastStart + opts.minIntervalMs - now();
      if (wait > 0) await sleep(wait);
      lastStart = now();
      return task();
    });
    tail = run.catch(() => {});
    return run;
  };
}
