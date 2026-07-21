import { useEffect, useRef, useState } from "react";
import { useSystem } from "../../context/SystemContext";
import { useToast } from "../../context/ToastContext";
import { useI18n } from "../../i18n/I18nContext";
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
  const { t } = useI18n();
  const { phase, percent, stageKey, result, error, start } = useVideoJob();

  const [sourceKind, setSourceKind] = useState<Source>("youtube");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const notified = useRef(false);

  const running = phase === "running";

  useEffect(() => {
    if (phase === "running") notified.current = false;
    if (phase === "done" && !notified.current) {
      notified.current = true;
      toast(t("video.ready"), "success");
    }
    if (phase === "error" && !notified.current) {
      notified.current = true;
      toast(error, "error");
    }
  }, [phase, error, toast, t]);

  const handleSubmit = () => {
    if (!backendOnline) {
      toast(t("video.backendOffline"), "error");
      return;
    }
    if (sourceKind === "youtube") {
      if (!url.trim()) return toast(t("video.enterUrl"), "warning");
      if (!YT_PATTERN.test(url.trim())) return toast(t("video.mustBeYouTube"), "warning");
    } else if (!file) {
      return toast(t("video.chooseFile"), "warning");
    }
    void start({ kind: sourceKind, url: url.trim(), file, language });
  };

  const original = result ? clip(result.original_text, 200) : "";
  const translated = result ? cleanReasoningText(result.translated_text) : "";

  return (
    <>
      <header className={panels.header}>
        <h1 className={panels.title}>{t("video.title")}</h1>
      </header>

      {!backendOnline && (
        <Gate kind="error" actions={[{ label: t("common.retry"), onClick: () => void refreshSystem() }]}>
          {t("gate.offline.video")}
        </Gate>
      )}

      <Card>
        <Segmented<Source>
          ariaLabel={t("video.source")}
          value={sourceKind}
          onChange={setSourceKind}
          options={[
            { value: "youtube", label: t("video.youtube") },
            { value: "upload", label: t("video.upload") },
          ]}
        />

        {sourceKind === "youtube" ? (
          <div className={panels.field}>
            <label className={panels.label} htmlFor="youtube-url">
              {t("video.urlLabel")}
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
            <span className={panels.label}>{t("video.fileLabel")}</span>
            <Dropzone
              accept="video/*"
              file={file}
              onFile={setFile}
              title={t("video.dropVideo")}
              meta={t("video.videoFormats")}
            />
          </div>
        )}

        <Button onClick={handleSubmit} loading={running} disabled={!backendOnline}>
          {t("video.start")}
        </Button>

        {running && <ProgressBar percent={percent} label={t(`video.stage.${stageKey}`)} />}

        {phase === "done" && result && (
          <ResultCard status="ok" heading={t("video.done")}>
            <video controls preload="metadata" playsInline src={videoStreamUrl(result.job_id)}>
              {t("video.noVideoSupport")}
            </video>
            {original && (
              <p>
                <strong>{t("video.original")}</strong>
                <br />
                {original}
              </p>
            )}
            {translated && (
              <details className={panels.details}>
                <summary>{t("video.showTranslation")}</summary>
                <p className={panels.snippet}>{translated}</p>
              </details>
            )}
            <div className={panels.actions}>
              <a className={panels.downloadBtn} href={videoDownloadUrl(result.job_id)} download>
                {t("video.downloadVideo")}
              </a>
            </div>
          </ResultCard>
        )}

        {phase === "error" && (
          <ResultCard status="error" heading={t("common.error")}>
            <p>{error}</p>
          </ResultCard>
        )}
      </Card>
    </>
  );
}
