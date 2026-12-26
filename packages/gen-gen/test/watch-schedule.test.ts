import {describe, expect, test} from "bun:test";

import {createWatchSchedule} from "../src/watch-schedule.js";

const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** `blood/core/watch_tests.blood` proves the scheduler. This checks the code that carries it out. */
describe("watch schedule", () => {
  test("any order of events: runs never overlap, none starts after closing, every change gets one", async () => {
    for (let seed = 1; seed <= 300; seed += 1) {
      let state = seed;
      const pick = (n: number): number => {
        state = (Math.imul(state, 1103515245) + 12345) >>> 0;
        return (state >>> 16) % n;
      };

      const timers = new Set<() => void>();
      const running: (() => void)[] = [];
      let runs = 0;
      let unseen = 0;
      let settled = 0;
      let calls = 0;
      const schedule = createWatchSchedule(
        () => {
          runs += 1;
          unseen = 0;
          expect(schedule.closed).toBeFalse();
          return new Promise((resolve) => running.push(resolve));
        },
        {
          setTimer(callback) {
            timers.add(callback);
            return callback as unknown as ReturnType<typeof setTimeout>;
          },
          clearTimer: (timer) => timers.delete(timer as unknown as () => void),
        },
      );
      const fire = (): void => {
        const [timer] = timers;
        if (timer) {
          timers.delete(timer);
          timer();
        }
      };
      const request = (event: "start" | "change"): void => {
        calls += 1;
        unseen += 1;
        void schedule[event]().then(() => (settled += 1));
      };
      const events = [() => request("start"), () => request("change"), fire, () => running.shift()?.()];

      for (let i = 0; i < 30; i += 1) {
        events[pick(events.length)]!();
        await tick();
        expect(running.length).toBeLessThanOrEqual(1);
        expect(timers.size).toBeLessThanOrEqual(1);
      }

      if (seed % 2 === 0) {
        const before = runs;
        schedule.close();
        request("start");
        request("change");
        expect(timers.size).toBe(0);
        running.shift()?.();
        await tick();
        expect(runs).toBe(before);
      } else {
        for (let i = 0; i < 4; i += 1) {
          fire();
          running.shift()?.();
          await tick();
        }
        expect(unseen).toBe(0);
      }
      expect(running.length + timers.size).toBe(0);
      expect(settled).toBe(calls);
    }
  });
});
