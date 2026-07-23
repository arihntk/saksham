import { useCallback, useRef, useState } from "react";
import { dubUpload, dubYouTube, getVideoProgress } from "../api/client";
import type { Language, ProgressDetail, VideoResponse } from "../lib/types";

type Phase = "idle" | "running" | "done" | "error";

const STAGE_PERCENT: Record<string, number> = {
  preparing: 10,
  downloading: 15,
  extracting_audio: 25,
  transcribing: 40,
  translating: 60,
  generating_speech: 80,
  merging_video: 92,
};

function newJobId(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 8);
}

export interface VideoJobInput {
  kind: "youtube" | "upload";
  url?: string;
  file?: File | null;
  language: Language;
}

export function useVideoJob() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [percent, setPercent] = useState(0);
  const [stageKey, setStageKey] = useState("starting");
  const [detail, setDetail] = useState<ProgressDetail>({});
  const [result, setResult] = useState<VideoResponse | null>(null);
  const [error, setError] = useState("");
  const timer = useRef<number | null>(null);

  const stopPolling = useCallback(() => {
    if (timer.current !== null) {
      window.clearInterval(timer.current);
      timer.current = null;
    }
  }, []);

  const start = useCallback(
    async (input: VideoJobInput) => {
      const jobId = newJobId();
      setPhase("running");
      setPercent(5);
      setStageKey("starting");
      setDetail({});
      setResult(null);
      setError("");

      stopPolling();
      timer.current = window.setInterval(async () => {
        try {
          const progress = await getVideoProgress(jobId, AbortSignal.timeout(3000));
          const pct = STAGE_PERCENT[progress.stage];
          if (pct !== undefined) {
            setStageKey(progress.stage);
            setPercent(pct);
          }
          if (progress.detail && Object.keys(progress.detail).length > 0) {
            setDetail(progress.detail);
          }
        } catch {
          /* progress polling is best-effort */
        }
      }, 1200);

      try {
        const data =
          input.kind === "youtube"
            ? await dubYouTube(input.url ?? "", input.language, jobId)
            : await dubUpload(input.file as File, input.language, jobId);
        setPercent(100);
        setStageKey("done");
        setResult(data);
        setPhase("done");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Dubbing failed");
        setPhase("error");
      } finally {
        stopPolling();
      }
    },
    [stopPolling],
  );

  return { phase, percent, stageKey, detail, result, error, start };
}
