import {useCallback, useEffect, useRef, useState} from "react";

import type {PlaygroundInput, PlaygroundResult} from "./generate";
import type {WorkerRequest, WorkerResponse} from "./worker";

export interface GeneratorState {
  /** The last result, which stays on screen while a new one is on its way. */
  result: PlaygroundResult | null;
  failure: string | null;
}

/** Runs the generator in a worker. Only the answer to the latest request counts. */
export function useGenerator(): GeneratorState & {generate: (input: PlaygroundInput) => void} {
  const worker = useRef<Worker | null>(null);
  const latest = useRef(0);
  const [state, setState] = useState<GeneratorState>({result: null, failure: null});

  useEffect(() => {
    const started = new Worker(new URL("./worker.ts", import.meta.url), {type: "module"});
    worker.current = started;
    started.onmessage = ({data}: MessageEvent<WorkerResponse>) => {
      if (data.id !== latest.current) {
        return;
      }
      setState((previous) =>
        "result" in data
          ? {result: data.result, failure: null}
          : {result: previous.result, failure: data.failure},
      );
    };
    started.onerror = () => {
      setState((previous) => ({...previous, failure: "The generator couldn't start. Reload the page to try again."}));
    };
    return () => {
      started.terminate();
      worker.current = null;
    };
  }, []);

  const generate = useCallback((input: PlaygroundInput) => {
    latest.current += 1;
    worker.current?.postMessage({id: latest.current, ...input} satisfies WorkerRequest);
  }, []);

  return {...state, generate};
}
