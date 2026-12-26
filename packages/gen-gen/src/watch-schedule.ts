import fs from "node:fs";

/** The host side of `blood/core/watch.blood`, which documents these and lists them in this order. */
enum Phase {Idle, Waiting, Running, Stale, Closed}
enum Event {Start, Change, Timer, Finish, Close}
enum Action {Nothing, SetTimer, Run, Stop}

const DELAY_MS = 80;

type Step = (phase: Phase, event: Event) => number;
let step: Step | undefined;

function loadStep(): Step {
  if (!step) {
    const module = new WebAssembly.Module(fs.readFileSync(new URL("./core.wasm", import.meta.url)));
    // The scheduler calls none of the core's imports, but WebAssembly won't start without them.
    const env = Object.fromEntries(WebAssembly.Module.imports(module).map(({name}) => [name, () => 0]));
    step = new WebAssembly.Instance(module, {env}).exports.gen_gen_watch as Step;
  }
  return step;
}

export interface Timers {
  setTimer(callback: () => void, delayMs: number): ReturnType<typeof setTimeout>;
  clearTimer(timer: ReturnType<typeof setTimeout>): void;
}

/** `start` and `change` resolve when a run that began after the call ends, or on `close`. */
export interface WatchSchedule {
  /** Runs now. During a run, it runs again afterwards. */
  start(): Promise<void>;
  /** Runs soon, so that changes made together share a run. */
  change(): Promise<void>;
  /** Starts no more runs. One in progress ends on its own. */
  close(): void;
  readonly closed: boolean;
}

/** `run` must handle its own errors. */
export function createWatchSchedule(
  run: () => Promise<void>,
  {setTimer, clearTimer}: Timers = {setTimer: setTimeout, clearTimer: clearTimeout},
): WatchSchedule {
  const next = loadStep();
  let phase = Phase.Idle;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Callers whose run hasn't begun. */
  let waiting: (() => void)[] = [];

  const release = (callers: (() => void)[]): void => callers.forEach((resolve) => resolve());

  const send = (event: Event): void => {
    const answer = next(phase, event);
    phase = answer & 0xff;
    const action: Action = answer >> 8;
    if (action === Action.Nothing) {
      return;
    }

    if (timer !== undefined) {
      clearTimer(timer);
      timer = undefined;
    }
    if (action === Action.SetTimer) {
      timer = setTimer(() => {
        timer = undefined;
        send(Event.Timer);
      }, DELAY_MS);
      return;
    }

    const callers = waiting;
    waiting = [];
    if (action === Action.Stop) {
      release(callers);
      return;
    }
    void run().finally(() => {
      send(Event.Finish);
      release(callers);
    });
  };

  const request = (event: Event): Promise<void> =>
    new Promise((resolve) => {
      if (phase === Phase.Closed) {
        resolve();
        return;
      }
      waiting.push(resolve);
      send(event);
    });

  return {
    start: () => request(Event.Start),
    change: () => request(Event.Change),
    close: () => send(Event.Close),
    get closed() {
      return phase === Phase.Closed;
    },
  };
}
