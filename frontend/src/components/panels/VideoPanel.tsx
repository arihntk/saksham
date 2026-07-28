import { useEffect, useRef, useState } from "react";
import { useSystem } from "../../context/SystemContext";
import { useToast } from "../../context/ToastContext";
import { useI18n } from "../../i18n/I18nContext";
import { useVideoJob } from "../../hooks/useVideoJob";
import { videoDownloadUrl, videoStreamUrl } from "../../api/client";
import { cleanReasoningText, clip, renderMarkdown } from "../../lib/text";
import Card from "../ui/Card";
import Button from "../ui/Button";
import Segmented from "../ui/Segmented";
import Dropzone from "../ui/Dropzone";
import Gate from "../ui/Gate";
import gateStyles from "../ui/Gate.module.css";
import ProgressBar from "../ui/ProgressBar";
import ResultCard from "../ui/ResultCard";
import PipelineArchitecture from "../ui/PipelineArchitecture";
import FineTuningNote from "../ui/FineTuningNote";
import DemoVideos from "../ui/DemoVideos";
import type { FTSection } from "../ui/FineTuningNote";
import panels from "./panels.module.css";

const VIDEO_DIAGRAM = `flowchart TB
  subgraph In["Input"]
    direction LR
    YT["YouTube URL"] --> YD["Download<br/>yt-dlp"]
    UF["Upload File"] --> SV["Save to Disk"]
  end
  YD --> EA
  SV --> EA
  subgraph Pipe["Dubbing Pipeline"]
    EA["Extract Audio<br/>ffmpeg"] --> ASR["Transcribe<br/>faster-whisper"]
    ASR --> TR["Translate Segments<br/>Gemma 4 (domain FT)<br/>concurrency=6"]
    TR --> GS["Generate Speech<br/>edge-tts voices"]
    GS --> BT["Build Timed Audio<br/>ffmpeg atempo"]
    BT --> MV["Merge Video + Audio<br/>ffmpeg"]
  end
  MV --> OP["Dubbed MP4<br/>+ SRT Subtitles"]`;

const VIDEO_SPECS = [
  { label: "Core model", value: "Gemma 4 (domain fine-tuned via LoRA on educational transcripts)" },
  { label: "Deployment", value: "31B cloud (Google AI Studio) · E4B/E2B on-device (LiteRT-LM) for offline" },
  { label: "STT", value: "faster-whisper (small, CPU int8)" },
  { label: "TTS", value: "edge-tts · Microsoft Neural Voices" },
  { label: "TTS voices", value: "Hindi: hi-IN-MadhurNeural · Telugu: te-IN-MohanNeural · Bengali: bn-IN-BashkarNeural" },
  { label: "Video tools", value: "yt-dlp · ffmpeg" },
  { label: "Concurrency", value: "6 parallel translations · 6 parallel TTS" },
  { label: "Output", value: "MP4 (H.264 + AAC) · SRT subtitles" },
  { label: "→ Production TTS", value: "SARVAM AI (best for Indic, native accent). Current setup uses free edge-tts for demo." },
];

const VIDEO_FT: FTSection[] = [
  {
    heading: "Goal", headingKey: "video.fineTuning.goal",
    items: [
      `Foreign educational video lectures dubbed to Hindi/Telugu/Bengali with English technical terms preserved and explained. Fine-tuning improves domain vocabulary retention and hybrid style consistency.`,
    ],
  },
  {
    heading: "Why Gemma 4", headingKey: "video.fineTuning.whyGemma",
    items: [
      `<span class="tag tagBlue">intelligence density</span> 31B matches 70B+ models on reasoning but is smaller to run and fine-tune.`,
      `<span class="tag tagGreen">embedded variants</span> E4B (4B) and E2B (2B) run on-device via LiteRT-LM, no GPU or cloud required.`,
      `<span class="tag tagYellow">easy to fine-tune</span> LoRA/QLoRA adapters train on consumer 24GB VRAM. Adapter file ~50MB.`,
      `Open license with no per-output pricing, viable for non-profit educational use at scale.`,
    ],
  },
  {
    heading: "Technique: LoRA / QLoRA", headingKey: "video.fineTuning.technique",
    items: [
      `<strong>LoRA:</strong> rank-16 to rank-64 adapter on attention layers. Frozen base model. Adapter ~50-200MB. Preserves base capabilities while adapting to domain.`,
      `<strong>QLoRA:</strong> 4-bit quantized base. Enables 31B fine-tuning on a single RTX 4090 (24GB). Quality loss ~1-2%.`,
      `<strong>Full fine-tune:</strong> Only for E4B/E2B. Requires 8GB VRAM (E2B) to 16GB (E4B).`,
    ],
  },
  {
    heading: "Datasets", headingKey: "video.fineTuning.datasets",
    items: [
      `<strong>Primary:</strong> Educational YouTube transcripts (NPTEL, MIT OCW, Khan Academy) paired with Hindi/Telugu/Bengali translations. Target 10K-50K segments.`,
      `<strong>Synthetic:</strong> Base Gemma 4 generates hybrid translations of textbook sections, filtered by confidence.`,
      `<strong>Public:</strong> IITB English-Hindi (1.6M sentences), Samanantar, PMIndia. Need post-processing for hybrid style.`,
    ],
  },
  {
    heading: "Cost (one-time)", headingKey: "video.fineTuning.cost",
    items: [
      `<strong>LoRA on 31B:</strong> ₹4,000-10,000 on A100 spot. 2-4 hours.`,
      `<strong>QLoRA on 31B:</strong> ₹2,500-5,000 on RTX 4090. 4-6 hours.`,
      `<strong>LoRA on E4B:</strong> ₹1,200-2,500. 1 hour. Runs on-device after tuning.`,
      `<strong>QLoRA on E2B:</strong> ₹700-1,200. 30-40 min. Runs on laptop CPU.`,
      `<em>Note: Not currently deployed due to hardware constraints. Plan for future infrastructure.</em>`,
    ],
  },
];

type Source = "youtube" | "upload";

const YT_PATTERN = /^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\//i;

export default function VideoPanel() {
  const { backendOnline, language, refreshSystem } = useSystem();
  const toast = useToast();
  const { t } = useI18n();
  const { phase, percent, stageKey, detail, result, error, start } = useVideoJob();

  const [sourceKind, setSourceKind] = useState<Source>("upload");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const notified = useRef(false);
  const toastedLang = useRef(false);
  const toastedVoice = useRef(false);
  const toastedDuration = useRef(false);
  const toastedSegments = useRef(false);

  const running = phase === "running";

  useEffect(() => {
    if (phase === "running") {
      notified.current = false;
      toastedLang.current = false;
      toastedVoice.current = false;
      toastedDuration.current = false;
      toastedSegments.current = false;
    }
    if (phase === "done" && !notified.current) {
      notified.current = true;
      toast(t("video.ready"), "success");
    }
    if (phase === "error" && !notified.current) {
      notified.current = true;
      toast(error, "error");
    }
  }, [phase, error, toast, t]);

  useEffect(() => {
    if (detail.detected_language && !toastedLang.current) {
      toastedLang.current = true;
      const prob = detail.language_probability != null ? ` (${(detail.language_probability * 100).toFixed(0)}%)` : "";
      toast(`${t("video.detectedLang")}: ${detail.detected_language}${prob}`, "info");
    }
    if (detail.voice && !toastedVoice.current) {
      toastedVoice.current = true;
      toast(`${t("video.ttsVoice")}: ${detail.voice}`, "info");
    }
    if (detail.duration != null && !toastedDuration.current) {
      toastedDuration.current = true;
      toast(`${t("video.duration")}: ${detail.duration.toFixed(1)}s`, "info");
    }
    if (detail.segments != null && !toastedSegments.current) {
      toastedSegments.current = true;
      toast(`${t("video.segments")}: ${detail.segments}`, "info");
    }
  }, [detail, toast, t]);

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
          <p className={gateStyles.subnote}>{t("gate.offline.adblocker")}</p>
        </Gate>
      )}

      <Card>
        <div className={panels.deployWarning}>
          <span className={panels.deployWarningIcon}>i</span>
          <div className={panels.deployWarningContent}>
            <strong>{t("video.processingDisabledTitle")}</strong>
            <p>{t("video.processingDisabled")}</p>
          </div>
        </div>

        <Segmented<Source>
          ariaLabel={t("video.source")}
          value={sourceKind}
          onChange={setSourceKind}
          options={[
            { value: "youtube", label: t("video.youtube"), disabled: true },
            { value: "upload", label: t("video.upload"), disabled: true },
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
              disabled
              readOnly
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
              disabled
            />
          </div>
        )}

        <Button onClick={handleSubmit} loading={running} disabled={true}>
          {t("video.start")}
        </Button>

        {running && <ProgressBar percent={percent} label={t(`video.stage.${stageKey}`)} />}

        {phase === "done" && result && (
          <ResultCard status="ok" heading={t("video.done")}>
            <video controls preload="metadata" playsInline src={videoStreamUrl(result.job_id)}>
              {t("video.noVideoSupport")}
            </video>

            {result.truncated && (
              <p className={panels.constraintNote}>
                {t("video.truncatedNote", { duration: result.original_duration ?? "" })}
              </p>
            )}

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
                <div className={panels.snippet} dangerouslySetInnerHTML={{ __html: renderMarkdown(translated) }} />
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

      <Card title={t("video.demo")}>
        <DemoVideos note={t("video.demoNote")} />
      </Card>

      <PipelineArchitecture title={t("video.pipelineDetails")} diagram={VIDEO_DIAGRAM} specs={VIDEO_SPECS} />
      <FineTuningNote title={t("video.fineTuning")} sections={VIDEO_FT} t={t} />
      <Card title={t("video.onDeviceTitle")}>
        <div className={panels.snippet} dangerouslySetInnerHTML={{ __html: t("video.onDeviceNote") }} />
      </Card>
    </>
  );
}
