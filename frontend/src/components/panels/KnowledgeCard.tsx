import { useState } from "react";
import { useSystem } from "../../context/SystemContext";
import { useToast } from "../../context/ToastContext";
import { ingestPdf } from "../../api/client";
import Card from "../ui/Card";
import Button from "../ui/Button";
import Dropzone from "../ui/Dropzone";
import styles from "./KnowledgeCard.module.css";

export default function KnowledgeCard() {
  const { backendOnline, kbReady, kbChecked, refreshKnowledge } = useSystem();
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  const statusInfo = () => {
    if (!backendOnline) return { kind: "error", text: "Backend offline. Start the API to check documents." };
    if (!kbChecked) return { kind: "empty", text: "Checking knowledge base..." };
    if (kbReady) return { kind: "ready", text: "Reference documents indexed" };
    return { kind: "empty", text: "No reference documents. Upload a PDF to enable doubts." };
  };

  const handleIngest = async () => {
    if (!backendOnline) return toast("Backend is offline.", "error");
    if (!file) return toast("Select a PDF to index.", "warning");
    if (!file.name.toLowerCase().endsWith(".pdf")) return toast("File must be a PDF.", "warning");

    setBusy(true);
    try {
      const data = await ingestPdf(file, true);
      const cleared = data.cleared_chunks ? `Replaced ${data.cleared_chunks} old chunks. ` : "";
      toast(`${cleared}Indexed ${data.ingested_chunks} chunks`, "success");
      await refreshKnowledge();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Indexing failed", "error");
    } finally {
      setBusy(false);
    }
  };

  const status = statusInfo();

  return (
    <Card title="Reference documents">
      <div className={`${styles.status} ${styles[status.kind]}`}>
        <span className={styles.dot} />
        <span>{status.text}</span>
      </div>

      <Dropzone
        accept=".pdf"
        file={file}
        onFile={setFile}
        title="Upload PDF"
        meta=".pdf only"
        compact
        disabled={!backendOnline}
      />

      <Button variant="secondary" onClick={handleIngest} loading={busy} disabled={!backendOnline}>
        Replace &amp; index PDF
      </Button>
    </Card>
  );
}
