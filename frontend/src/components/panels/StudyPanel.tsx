import { useEffect, useRef, useState } from "react";
import { useSystem } from "../../context/SystemContext";
import { useToast } from "../../context/ToastContext";
import { useI18n } from "../../i18n/I18nContext";
import { useProgressPoller } from "../../hooks/useProgressPoller";
import { convertStudyPdf, getStudyProgress, pdfBase64ToBlobUrl } from "../../api/client";
import type { StudyResponse } from "../../lib/types";
import Card from "../ui/Card";
import Button from "../ui/Button";
import Dropzone from "../ui/Dropzone";
import Gate from "../ui/Gate";
import gateStyles from "../ui/Gate.module.css";
import ResultCard from "../ui/ResultCard";
import PipelineArchitecture from "../ui/PipelineArchitecture";
import FineTuningNote from "../ui/FineTuningNote";
import type { FTSection } from "../ui/FineTuningNote";
import panels from "./panels.module.css";

const STUDY_DIAGRAM = `flowchart TB
  PDF["Upload PDF"] --> EX["Extract Text &<br/>Render Pages<br/>PyMuPDF"]
  EX --> BL["Extract Text<br/>Blocks"]
  BL --> TL["Translate Blocks<br/>Gemma 4 (domain FT)"]
  EX --> IMG["Page Images<br/>200 DPI PNG"]
  IMG --> OVL["Overlay Translation<br/>on Original PDF"]
  TL --> OVL
  OVL --> OP["Download Translated PDF"]`;

const STUDY_SPECS = [
  { label: "Core model", value: "Gemma 4 (domain fine-tuned via LoRA on textbook translations)" },
  { label: "Deployment", value: "31B cloud · E4B on-device (LiteRT-LM) for privacy-sensitive content" },
  { label: "PDF engine", value: "PyMuPDF (fitz)" },
  { label: "Output format", value: "Translated PDF · original images preserved" },
  { label: "Max pages", value: "2 (resource constraint)" },
  { label: "Min block length", value: "20 characters" },
  { label: "Page rendering", value: "200 DPI PNG images as PDF background" },
  { label: "Translation style", value: "Hybrid (English terms preserved, regional explanation)" },
];

const STUDY_FT: FTSection[] = [
  {
    heading: "Goal", headingKey: "study.fineTuning.goal",
    items: [
      `Replace English textbook text blocks with hybrid English+regional language translations in PDF, preserving images, tables, and layout. Fine-tuning improves consistency across pages, technical term handling, and format preservation (LaTeX, code blocks, lists).`,
    ],
  },
  {
    heading: "Why Gemma 4", headingKey: "study.fineTuning.whyGemma",
    items: [
      `<span class="tag tagBlue">context window</span> 32K tokens for translating long textbook sections in a single pass.`,
      `<span class="tag tagGreen">instruction adherence</span> Follows hybrid style ("keep English terms, explain in Hindi") without mode collapse.`,
      `<span class="tag tagYellow">embedded deployment</span> E4B runs on-device via LiteRT-LM, keeping sensitive content off external APIs.`,
    ],
  },
  {
    heading: "Technique", headingKey: "study.fineTuning.technique",
    items: [
      `<strong>LoRA on 31B:</strong> rank-32 adapter on translation and formatting heads. Dataset: 5K-15K section pairs. Best quality, needs cloud GPU.`,
      `<strong>QLoRA on E4B:</strong> Ideal balance. Fine-tune on textbook data, run on-device with LiteRT-LM. Adapter ~50MB.`,
      `<strong>Key detail:</strong> Include block metadata (heading level, list type, equation flag) in the training prompt to preserve formatting.`,
    ],
  },
  {
    heading: "Datasets", headingKey: "study.fineTuning.datasets",
    items: [
      `<strong>NCERT textbooks:</strong> Free parallel English textbooks for K-12 science/math. ~50 books x 200 pages.`,
      `<strong>OpenStax + translations:</strong> College open textbooks with community Hindi/Telugu/Bengali translations.`,
      `<strong>Synthetic:</strong> Base Gemma 4 generates hybrid translations of textbook pages, filtered for quality.`,
    ],
  },
  {
    heading: "Cost (one-time)", headingKey: "study.fineTuning.cost",
    items: [
      `<strong>LoRA on 31B:</strong> ₹4,000-8,500. 2-3 hours on A100.`,
      `<strong>QLoRA on E4B:</strong> ₹1,200-2,500. 1 hour. Runs on-device.`,
      `<em>Note: Not currently deployed due to hardware constraints. Plan for future infrastructure.</em>`,
    ],
  },
];

export default function StudyPanel() {
  const { backendOnline, language, refreshSystem } = useSystem();
  const toast = useToast();
  const { t } = useI18n();

  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [stats, setStats] = useState<StudyResponse | null>(null);
  const [error, setError] = useState("");

  const { detail, start: startPolling, stop: stopPolling } = useProgressPoller(getStudyProgress);
  const toastedPages = useRef(false);
  const toastedTranslated = useRef(false);

  useEffect(() => {
    return () => {
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    };
  }, [pdfUrl]);

  useEffect(() => {
    if (busy) {
      toastedPages.current = false;
      toastedTranslated.current = false;
    }
  }, [busy]);

  useEffect(() => {
    if (detail.pages != null && !toastedPages.current) {
      toastedPages.current = true;
      toast(`${t("study.pages")}: ${detail.pages}`, "info");
    }
    if (detail.translated != null && detail.translated > 0 && !toastedTranslated.current) {
      toastedTranslated.current = true;
      toast(`${t("study.sectionsTranslated")}: ${detail.translated}`, "info");
    }
  }, [detail, toast, t]);

  const handleConvert = async () => {
    if (!backendOnline) return toast(t("study.backendOffline"), "error");
    if (!file) return toast(t("study.selectPdf"), "warning");
    if (!file.name.toLowerCase().endsWith(".pdf")) return toast(t("study.mustBePdf"), "warning");

    setBusy(true);
    setError("");
    if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    setPdfUrl(null);
    setStats(null);
    const jobId = crypto.randomUUID().replace(/-/g, "").slice(0, 8);
    startPolling(jobId);
    try {
      const data = await convertStudyPdf(file, language, jobId);
      const url = pdfBase64ToBlobUrl(data.pdf_base64);
      setPdfUrl(url);
      setStats(data);
      toast(
        `${t("study.convertedToast")} — ${data.translated_count} ${t("study.sectionsTranslated")}` +
          (data.failed_count > 0 ? `, ${data.failed_count} ${t("study.sectionsFailed")}` : ""),
        "success",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t("study.conversionFailed"));
      toast(err instanceof Error ? err.message : t("study.conversionFailed"), "error");
    } finally {
      stopPolling();
      setBusy(false);
    }
  };

  return (
    <>
      <header className={panels.header}>
        <h1 className={panels.title}>{t("study.title")}</h1>
      </header>

      {!backendOnline && (
        <Gate kind="error" actions={[{ label: t("common.retry"), onClick: () => void refreshSystem() }]}>
          {t("study.backendOffline")}
          <p className={gateStyles.subnote}>{t("gate.offline.adblocker")}</p>
        </Gate>
      )}

      <Card>
        <div className={panels.field}>
          <span className={panels.label}>{t("study.pdf")}</span>
          <Dropzone
            accept=".pdf"
            file={file}
            onFile={setFile}
            title={t("study.dropPdf")}
            meta={t("study.pdfOnly")}
            disabled={!backendOnline}
          />
        </div>

        <p className={panels.constraintNote}>{t("study.twoPageNote")}</p>

        <Button onClick={() => void handleConvert()} loading={busy} disabled={!backendOnline}>
          {t("study.convert")}
        </Button>

        {pdfUrl && (
          <ResultCard status="ok" heading={t("study.converted")}>
            {stats && (
              <p className={panels.metaLine}>
                <span>{t("study.pagesProcessed")}: <strong>{stats.pages_processed}</strong></span>
                <span>{t("study.sectionsTranslated")}: <strong>{stats.translated_count}</strong></span>
                {stats.failed_count > 0 && (
                  <span>{t("study.sectionsFailed")}: <strong>{stats.failed_count}</strong></span>
                )}
              </p>
            )}
            <embed src={pdfUrl} type="application/pdf" className={panels.pdfViewer} />
            <div className={panels.actions}>
              <a className={panels.downloadBtn} href={pdfUrl} download="saksham-translated.pdf">
                {t("study.downloadPdf")}
              </a>
            </div>
          </ResultCard>
        )}

        {error && !pdfUrl && (
          <ResultCard status="error" heading={t("common.error")}>
            <p>{error}</p>
          </ResultCard>
        )}
      </Card>

      <PipelineArchitecture title={t("study.pipelineArchitecture")} diagram={STUDY_DIAGRAM} specs={STUDY_SPECS} />
      <FineTuningNote title={t("study.fineTuning")} sections={STUDY_FT} t={t} />
      <Card title={t("study.onDeviceTitle")}>
        <div className={panels.snippet} dangerouslySetInnerHTML={{ __html: t("study.onDeviceNote") }} />
      </Card>
    </>
  );
}
