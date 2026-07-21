import { useEffect, useState } from "react";
import { useSystem } from "../../context/SystemContext";
import { useToast } from "../../context/ToastContext";
import { convertStudyPdf } from "../../api/client";
import Card from "../ui/Card";
import Button from "../ui/Button";
import Dropzone from "../ui/Dropzone";
import Gate from "../ui/Gate";
import ResultCard from "../ui/ResultCard";
import panels from "./panels.module.css";

export default function StudyPanel() {
  const { backendOnline, language, refreshSystem } = useSystem();
  const toast = useToast();

  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState(2);
  const [busy, setBusy] = useState(false);
  const [htmlUrl, setHtmlUrl] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    return () => {
      if (htmlUrl) URL.revokeObjectURL(htmlUrl);
    };
  }, [htmlUrl]);

  const handleConvert = async () => {
    if (!backendOnline) return toast("Backend is offline. Start the API first.", "error");
    if (!file) return toast("Select a PDF.", "warning");
    if (!file.name.toLowerCase().endsWith(".pdf")) return toast("File must be a PDF.", "warning");
    if (!Number.isFinite(pages) || pages < 1 || pages > 5) {
      return toast("Pages must be between 1 and 5.", "warning");
    }

    setBusy(true);
    setError("");
    if (htmlUrl) URL.revokeObjectURL(htmlUrl);
    setHtmlUrl(null);
    try {
      const html = await convertStudyPdf(file, language, pages);
      const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
      setHtmlUrl(url);
      toast("PDF converted", "success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Conversion failed");
      toast(err instanceof Error ? err.message : "Conversion failed", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <header className={panels.header}>
        <h1 className={panels.title}>Study material</h1>
        <p className={panels.desc}>
          Convert PDF pages into a bilingual original + translation document.
        </p>
      </header>

      {!backendOnline && (
        <Gate kind="error" actions={[{ label: "Retry connection", onClick: () => void refreshSystem() }]}>
          API is offline. Start the backend, then retry.
        </Gate>
      )}

      <Card>
        <div className={panels.field}>
          <span className={panels.label}>PDF</span>
          <Dropzone
            accept=".pdf"
            file={file}
            onFile={setFile}
            title="Drop PDF or click to browse"
            meta=".pdf only"
            disabled={!backendOnline}
          />
        </div>

        <div className={`${panels.field} ${panels.narrow}`}>
          <label className={panels.label} htmlFor="max-pages">
            Pages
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
          Convert
        </Button>

        {htmlUrl && (
          <ResultCard status="ok" heading="Converted">
            <iframe src={htmlUrl} title="Study material" />
            <div className={panels.actions}>
              <a className={panels.downloadBtn} href={htmlUrl} download="saksham-material.html">
                Download HTML
              </a>
            </div>
          </ResultCard>
        )}

        {error && !htmlUrl && (
          <ResultCard status="error" heading="Error">
            <p>{error}</p>
          </ResultCard>
        )}
      </Card>
    </>
  );
}
