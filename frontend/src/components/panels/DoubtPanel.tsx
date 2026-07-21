import { useEffect, useRef, useState } from "react";
import { useSystem } from "../../context/SystemContext";
import { useToast } from "../../context/ToastContext";
import { useI18n } from "../../i18n/I18nContext";
import { useRecorder } from "../../hooks/useRecorder";
import { useProgressPoller } from "../../hooks/useProgressPoller";
import { askDoubtText, askDoubtVoice, getDoubtProgress } from "../../api/client";
import { clip, renderMarkdown } from "../../lib/text";
import type { DoubtResponse } from "../../lib/types";
import Card from "../ui/Card";
import Button from "../ui/Button";
import Segmented from "../ui/Segmented";
import Gate from "../ui/Gate";
import ResultCard from "../ui/ResultCard";
import KnowledgeCard from "./KnowledgeCard";
import panels from "./panels.module.css";
import styles from "./DoubtPanel.module.css";

type Mode = "voice" | "text";

export default function DoubtPanel() {
  const { backendOnline, kbReady, language, refreshSystem, refreshKnowledge } = useSystem();
  const toast = useToast();
  const { t } = useI18n();

  const [mode, setMode] = useState<Mode>("voice");
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<DoubtResponse | null>(null);
  const [error, setError] = useState("");
  const [micHint, setMicHint] = useState(t("doubt.hold"));

  const { detail, start: startPolling, stop: stopPolling } = useProgressPoller(getDoubtProgress);
  const toastedSources = useRef(false);

  const ready = backendOnline && kbReady;

  useEffect(() => {
    if (backendOnline) void refreshKnowledge();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (busy) {
      toastedSources.current = false;
    }
  }, [busy]);

  useEffect(() => {
    if (detail.sources != null && !toastedSources.current) {
      toastedSources.current = true;
      toast(`${t("doubt.sources")}: ${detail.sources}`, "info");
    }
  }, [detail, toast, t]);

  const requireReady = (): boolean => {
    if (!backendOnline) {
      toast(t("doubt.backendOffline"), "error");
      return false;
    }
    if (!kbReady) {
      toast(t("doubt.uploadFirst"), "warning");
      return false;
    }
    return true;
  };

  const submitVoice = async (blob: Blob) => {
    if (!requireReady()) return;
    if (!blob || blob.size < 200) {
      toast(t("doubt.recordShort"), "warning");
      return;
    }
    const jobId = crypto.randomUUID().replace(/-/g, "").slice(0, 8);
    setBusy(true);
    setMicHint(t("doubt.processing"));
    setAnswer(null);
    setError("");
    startPolling(jobId);
    try {
      const data = await askDoubtVoice(blob, language, jobId);
      setAnswer(data);
      toast(t("doubt.answerReady"), "success");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doubt.requestFailed"));
      toast(err instanceof Error ? err.message : t("doubt.requestFailed"), "error");
    } finally {
      stopPolling();
      setBusy(false);
      setMicHint(t("doubt.hold"));
    }
  };

  const recorder = useRecorder({
    onStop: (blob) => void submitVoice(blob),
    onError: (message) => toast(message, "error"),
  });

  const submitText = async () => {
    if (!requireReady()) return;
    const trimmed = question.trim();
    if (!trimmed) return toast(t("doubt.enterQuestion"), "warning");
    const jobId = crypto.randomUUID().replace(/-/g, "").slice(0, 8);
    setBusy(true);
    setAnswer(null);
    setError("");
    startPolling(jobId);
    try {
      const data = await askDoubtText(trimmed, language, jobId);
      setAnswer(data);
      toast(t("doubt.answerReady"), "success");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("doubt.requestFailed"));
      toast(err instanceof Error ? err.message : t("doubt.requestFailed"), "error");
    } finally {
      stopPolling();
      setBusy(false);
    }
  };

  const startRec = () => {
    if (!ready || busy) return;
    if (!requireReady()) return;
    setMicHint(t("doubt.listening"));
    void recorder.start();
  };

  const stopRec = () => {
    if (recorder.recording) recorder.stop();
  };

  return (
    <>
      <header className={panels.header}>
        <h1 className={panels.title}>{t("doubt.title")}</h1>
      </header>

      {!backendOnline && (
        <Gate kind="error" actions={[{ label: t("common.retry"), onClick: () => void refreshSystem() }]}>
          {t("gate.offline.doubt")}
        </Gate>
      )}

      {backendOnline && !kbReady && (
        <Gate actions={[{ label: t("gate.refreshStatus"), onClick: () => void refreshKnowledge() }]}>
          {t("gate.kbRequired")}
        </Gate>
      )}

      <KnowledgeCard />

      <Card>
        <Segmented<Mode>
          ariaLabel={t("doubt.mode")}
          value={mode}
          onChange={setMode}
          options={[
            { value: "voice", label: t("doubt.voice") },
            { value: "text", label: t("doubt.text") },
          ]}
        />

        {mode === "voice" ? (
          <div className={`${styles.micArea} ${recorder.recording ? styles.isRecording : ""}`}>
            <button
              type="button"
              className={`${styles.mic} ${recorder.recording ? styles.recording : ""}`}
              aria-label={t("doubt.hold")}
              disabled={!ready || busy}
              onMouseDown={startRec}
              onMouseUp={stopRec}
              onMouseLeave={stopRec}
              onTouchStart={(event) => {
                event.preventDefault();
                startRec();
              }}
              onTouchEnd={(event) => {
                event.preventDefault();
                stopRec();
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                <line x1="12" y1="19" x2="12" y2="23" />
                <line x1="8" y1="23" x2="16" y2="23" />
              </svg>
            </button>
            <p className={styles.micHint}>{micHint}</p>
          </div>
        ) : (
          <div className={panels.field}>
            <label className={panels.label} htmlFor="doubt-question">
              {t("doubt.questionLabel")}
            </label>
            <textarea
              id="doubt-question"
              className={panels.textarea}
              rows={4}
              placeholder={t("doubt.questionPlaceholder")}
              value={question}
              disabled={!ready}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === "Enter") void submitText();
              }}
            />
            <Button onClick={() => void submitText()} loading={busy} disabled={!ready}>
              {t("doubt.ask")}
            </Button>
          </div>
        )}

        {answer && (
          <ResultCard status="ok" heading={t("doubt.answer")}>
            {(answer.question || question) && (
              <p>
                <strong>{t("doubt.question")}</strong>
                <br />
                {answer.question || question}
              </p>
            )}
            <p>
              <strong>{t("doubt.answer")}</strong>
            </p>
            <div
              className={panels.snippet}
              dangerouslySetInnerHTML={{ __html: renderMarkdown(answer.answer) }}
            />
            {(answer.provider || answer.model) && (
              <p className={panels.metaLine}>
                {answer.provider && <span>{t("doubt.provider")}: <strong>{answer.provider}</strong></span>}
                {answer.model && <span>{t("doubt.model")}: <strong>{answer.model}</strong></span>}
              </p>
            )}
            {answer.audio_base64 && (
              <audio controls autoPlay src={`data:audio/mp3;base64,${answer.audio_base64}`} />
            )}
            {answer.sources && answer.sources.length > 0 && (
              <details className={panels.details}>
                <summary>
                  {t("doubt.sources")} ({answer.sources.length})
                </summary>
                <div className={panels.sources}>
                  {answer.sources.map((source, index) => (
                    <div key={index} className={panels.sourceItem}>
                      {source.score != null && (
                        <span className={panels.sourceScore}>{source.score.toFixed(3)}</span>
                      )}
                      {clip(source.text ?? String(source), 160)}
                    </div>
                  ))}
                </div>
              </details>
            )}
          </ResultCard>
        )}

        {error && !answer && (
          <ResultCard status="error" heading={t("common.error")}>
            <p>{error}</p>
          </ResultCard>
        )}
      </Card>
    </>
  );
}
