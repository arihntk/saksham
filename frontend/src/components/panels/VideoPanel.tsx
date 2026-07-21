import { useEffect, useRef, useState } from "react";
import { useSystem } from "../../context/SystemContext";
import { useToast } from "../../context/ToastContext";
import { useVideoJob } from "../../hooks/useVideoJob";
import { videoDownloadUrl, videoStreamUrl } from "../../api/client";
import { cleanReasoningText, clip } from "../../lib/text";
import Card from "../ui/Card";
import Button from "../ui/Button";
import Segmented from "../ui/Segmented";
import Dropzone from "../ui/Dropzone";
import Gate from "../ui/Gate";
import ProgressBar from "../ui/ProgressBar";
import ResultCard from "../ui/ResultCard";
import panels from "./panels.module.css";

type Source = "youtube" | "upload";

const YT_PATTERN = /^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\//i;

export default function VideoPanel() {
  const { backendOnline, language, refreshSystem } = useSystem();
  const toast = useToast();
  const { phase, percent, label, result, error, start } = useVideoJob();

  const [sourceKind, setSourceKind] = useState<Source>("youtube");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const notified = useRef(false);

  const running = phase === "running";

  useEffect(() => {
    if (phase === "running") notified.current = false;
    if (phase === "done" && !notified.current) {
      notified.current = true;
      toast("Video ready", "success");
    }
    if (phase === "error" && !notified.current) {
      notified.current = true;
      toast(error, "error");
    }
  }, [phase, error, toast]);

  const handleSubmit = () => {
    if (!backendOnline) {
      toast("Backend is offline. Start the API first.", "error");
      return;
    }
    if (sourceKind === "youtube") {
      if (!url.trim()) return toast("Enter a YouTube URL.", "warning");
      if (!YT_PATTERN.test(url.trim())) return toast("URL must be a YouTube link.", "warning");
    } else if (!file) {
      return toast("Choose a video file to upload.", "warning");
    }
    void start({ kind: sourceKind, url: url.trim(), file, language });
  };

  const original = result ? clip(result.original_text, 200) : "";
  const translated = result ? cleanReasoningText(result.translated_text) : "";

  return (
    <>
      <header className={panels.header}>
        <h1 className={panels.title}>Video dubbing</h1>
        <p className={panels.desc}>
          Transcribe, translate, and dub a lecture into the selected language.
        </p>
      </header>

      {!backendOnline && (
        <Gate kind="error" actions={[{ label: "Retry connection", onClick: () => void refreshSystem() }]}>
          API is offline. Start the backend, then retry.
        </Gate>
      )}

      <Card>
        <Segmented<Source>
          ariaLabel="Video source"
          value={sourceKind}
          onChange={setSourceKind}
          options={[
            { value: "youtube", label: "YouTube" },
            { value: "upload", label: "Upload" },
          ]}
        />

        {sourceKind === "youtube" ? (
          <div className={panels.field}>
            <label className={panels.label} htmlFor="youtube-url">
              YouTube URL
            </label>
            <input
              id="youtube-url"
              className={panels.input}
              type="url"
              placeholder="https://www.youtube.com/watch?v=..."
              value={url}
              onChange={(event) => setUrl(event.target.value)}
            />
          </div>
        ) : (
          <div className={panels.field}>
            <span className={panels.label}>Video file</span>
            <Dropzone
              accept="video/*"
              file={file}
              onFile={setFile}
              title="Drop video or click to browse"
              meta="MP4, WebM, MKV"
            />
          </div>
        )}

        <Button onClick={handleSubmit} loading={running} disabled={!backendOnline}>
          Start dubbing
        </Button>

        {running && <ProgressBar percent={percent} label={label} />}

        {phase === "done" && result && (
          <ResultCard status="ok" heading="Done">
            <video controls preload="metadata" playsInline src={videoStreamUrl(result.job_id)}>
              Your browser does not support video playback.
            </video>
            {original && (
              <p>
                <strong>Original</strong>
                <br />
                {original}
              </p>
            )}
            {translated && (
              <details className={panels.details}>
                <summary>Show entire translation</summary>
                <p className={panels.snippet}>{translated}</p>
              </details>
            )}
            <div className={panels.actions}>
              <a className={panels.downloadBtn} href={videoDownloadUrl(result.job_id)} download>
                Download dubbed video
              </a>
            </div>
          </ResultCard>
        )}

        {phase === "error" && (
          <ResultCard status="error" heading="Error">
            <p>{error}</p>
          </ResultCard>
        )}
      </Card>
    </>
  );
}
