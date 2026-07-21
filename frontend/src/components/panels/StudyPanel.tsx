import { useEffect, useRef, useState } from "react";
import { useSystem } from "../../context/SystemContext";
import { useToast } from "../../context/ToastContext";
import { useI18n } from "../../i18n/I18nContext";
import { useProgressPoller } from "../../hooks/useProgressPoller";
import { convertStudyPdf, getStudyProgress } from "../../api/client";
import type { StudyResponse } from "../../lib/types";
import Card from "../ui/Card";
import Button from "../ui/Button";
import Dropzone from "../ui/Dropzone";
import Gate from "../ui/Gate";
import ResultCard from "../ui/ResultCard";
import panels from "./panels.module.css";

export default function StudyPanel() {
  const { backendOnline, language, refreshSystem } = useSystem();
  const toast = useToast();
  const { t } = useI18n();

  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState(2);
  const [busy, setBusy] = useState(false);
  const [htmlUrl, setHtmlUrl] = useState<string | null>(null);
  const [stats, setStats] = useState<StudyResponse | null>(null);
  const [error, setError] = useState("");

  const { detail, start: startPolling, stop: stopPolling } = useProgressPoller(getStudyProgress);
  const toastedPages = useRef(false);
  const toastedTranslated = useRef(false);

  useEffect(() => {
    return () => {
      if (htmlUrl) URL.revokeObjectURL(htmlUrl);
    };
  }, [htmlUrl]);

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
    if (!Number.isFinite(pages) || pages < 1 || pages > 5) {
      return toast(t("study.pagesRange"), "warning");
    }

    setBusy(true);
    setError("");
    if (htmlUrl) URL.revokeObjectURL(htmlUrl);
    setHtmlUrl(null);
    setStats(null);
    const jobId = crypto.randomUUID().replace(/-/g, "").slice(0, 8);
    startPolling(jobId);
    try {
      const data = await convertStudyPdf(file, language, pages, jobId);
      const url = URL.createObjectURL(new Blob([data.html], { type: "text/html" }));
      setHtmlUrl(url);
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

        <div className={`${panels.field} ${panels.narrow}`}>
          <label className={panels.label} htmlFor="max-pages">
            {t("study.pages")}
          </label>
          <input
            id="max-pages"
            className={panels.input}
            type="number"
            min={1}
            max={5}
            value={pages}
            onChange={(event) => setPages(Number(event.target.value))}
          />
        </div>

        <Button onClick={() => void handleConvert()} loading={busy} disabled={!backendOnline}>
          {t("study.convert")}
        </Button>

        {htmlUrl && (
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
            <iframe src={htmlUrl} title={t("study.title")} />
            <div className={panels.actions}>
              <a className={panels.downloadBtn} href={htmlUrl} download="saksham-material.html">
                {t("study.downloadHtml")}
              </a>
            </div>
          </ResultCard>
        )}

        {error && !htmlUrl && (
          <ResultCard status="error" heading={t("common.error")}>
            <p>{error}</p>
          </ResultCard>
        )}
      </Card>
    </>
  );
}
