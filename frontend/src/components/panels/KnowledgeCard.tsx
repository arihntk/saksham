import { useState } from "react";
import { useSystem } from "../../context/SystemContext";
import { useToast } from "../../context/ToastContext";
import { useI18n } from "../../i18n/I18nContext";
import { ingestPdf } from "../../api/client";
import Card from "../ui/Card";
import Button from "../ui/Button";
import Dropzone from "../ui/Dropzone";
import styles from "./KnowledgeCard.module.css";

export default function KnowledgeCard() {
  const { backendOnline, kbReady, kbChecked, refreshKnowledge } = useSystem();
  const toast = useToast();
  const { t } = useI18n();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  const statusInfo = () => {
    if (!backendOnline) return { kind: "error", text: t("knowledge.offline") };
    if (!kbChecked) return { kind: "empty", text: t("knowledge.checking") };
    if (kbReady) return { kind: "ready", text: t("knowledge.indexed") };
    return { kind: "empty", text: t("knowledge.empty") };
  };

  const handleIngest = async () => {
    if (!backendOnline) return toast(t("doubt.backendOffline"), "error");
    if (!file) return toast(t("knowledge.selectPdf"), "warning");
    if (!file.name.toLowerCase().endsWith(".pdf")) return toast(t("knowledge.mustBePdf"), "warning");

    setBusy(true);
    try {
      const data = await ingestPdf(file, true);
      const cleared = data.cleared_chunks ? t("knowledge.replaced", { n: data.cleared_chunks }) : "";
      toast(`${cleared}${t("knowledge.indexedChunks", { n: data.ingested_chunks })}`, "success");
      await refreshKnowledge();
    } catch (err) {
      toast(err instanceof Error ? err.message : t("knowledge.indexingFailed"), "error");
    } finally {
      setBusy(false);
    }
  };

  const status = statusInfo();

  return (
    <Card title={t("knowledge.title")}>
      <div className={`${styles.status} ${styles[status.kind]}`}>
        <span className={styles.dot} />
        <span>{status.text}</span>
      </div>

      <Dropzone
        accept=".pdf"
        file={file}
        onFile={setFile}
        title={t("knowledge.uploadPdf")}
        meta={t("knowledge.pdfOnly")}
        compact
        disabled={!backendOnline}
      />

      <Button variant="secondary" onClick={handleIngest} loading={busy} disabled={!backendOnline}>
        {t("knowledge.replaceIndex")}
      </Button>
    </Card>
  );
}
