import { useCallback, useRef, useState } from "react";
import { dubUpload, dubYouTube, getVideoProgress } from "../api/client";
import type { Language, VideoResponse } from "../lib/types";

type Phase = "idle" | "running" | "done" | "error";

interface StageInfo {
  label: string;
  percent: number;
}

const STAGES: Record<string, StageInfo> = {
  preparing: { label: "Preparing video", percent: 10 },
  downloading: { label: "Downloading video", percent: 15 },
  extracting_audio: { label: "Extracting audio", percent: 25 },
  transcribing: { label: "Transcribing speech", percent: 40 },
  translating: { label: "Translating segments", percent: 60 },
  generating_speech: { label: "Generating dubbed audio", percent: 80 },
  merging_video: { label: "Merging final video", percent: 92 },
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
  const [label, setLabel] = useState("");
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
      setLabel("Starting");
      setResult(null);
      setError("");

      stopPolling();
      timer.current = window.setInterval(async () => {
        try {
          const progress = await getVideoProgress(jobId, AbortSignal.timeout(3000));
          const stage = STAGES[progress.stage];
          if (stage) {
            setLabel(stage.label);
            setPercent(stage.percent);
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
        setLabel("Done");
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

  return { phase, percent, label, result, error, start };
}
