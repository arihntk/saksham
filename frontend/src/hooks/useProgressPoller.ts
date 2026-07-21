import { useCallback, useRef, useState } from "react";
import type { ProgressDetail, ProgressResponse } from "../lib/types";

type ProgressFetcher = (jobId: string, signal?: AbortSignal) => Promise<ProgressResponse>;

export function useProgressPoller(fetcher: ProgressFetcher, intervalMs = 1200) {
  const [detail, setDetail] = useState<ProgressDetail>({});
  const timer = useRef<number | null>(null);

  const stop = useCallback(() => {
    if (timer.current !== null) {
      window.clearInterval(timer.current);
      timer.current = null;
    }
  }, []);

  const start = useCallback(
    (jobId: string) => {
      stop();
      setDetail({});
      timer.current = window.setInterval(async () => {
        try {
          const progress = await fetcher(jobId, AbortSignal.timeout(3000));
          if (progress.detail && Object.keys(progress.detail).length > 0) {
            setDetail(progress.detail);
          }
        } catch {
          /* best-effort */
        }
      }, intervalMs);
    },
    [fetcher, intervalMs, stop],
  );

  return { detail, start, stop };
}
