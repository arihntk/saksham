import { useEffect, useState } from "react";
import { useSystem } from "../../context/SystemContext";
import { useToast } from "../../context/ToastContext";
import { useRecorder } from "../../hooks/useRecorder";
import { askDoubtText, askDoubtVoice } from "../../api/client";
import { cleanReasoningText, clip } from "../../lib/text";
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

  const [mode, setMode] = useState<Mode>("voice");
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<DoubtResponse | null>(null);
  const [error, setError] = useState("");
  const [micHint, setMicHint] = useState("Hold to speak");

  const ready = backendOnline && kbReady;

  useEffect(() => {
    if (backendOnline) void refreshKnowledge();
    // Re-check documents whenever the panel becomes visible.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const requireReady = (): boolean => {
    if (!backendOnline) {
      toast("Backend is offline.", "error");
      return false;
    }
    if (!kbReady) {
      toast("Upload and index a reference PDF first.", "warning");
      return false;
    }
    return true;
  };

  const submitVoice = async (blob: Blob) => {
    if (!requireReady()) return;
    if (!blob || blob.size < 200) {
      toast("Recording too short. Hold the mic and speak.", "warning");
      return;
    }
    setBusy(true);
    setMicHint("Processing");
    setAnswer(null);
    setError("");
    try {
      const data = await askDoubtVoice(blob, language);
      setAnswer(data);
      toast("Answer ready", "success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
      toast(err instanceof Error ? err.message : "Request failed", "error");
    } finally {
      setBusy(false);
      setMicHint("Hold to speak");
    }
  };

  const recorder = useRecorder({
    onStop: (blob) => void submitVoice(blob),
    onError: (message) => toast(message, "error"),
  });

  const submitText = async () => {
    if (!requireReady()) return;
    const trimmed = question.trim();
    if (!trimmed) return toast("Enter a question.", "warning");
    setBusy(true);
    setAnswer(null);
    setError("");
    try {
      const data = await askDoubtText(trimmed, language);
      setAnswer(data);
      toast("Answer ready", "success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
      toast(err instanceof Error ? err.message : "Request failed", "error");
    } finally {
      setBusy(false);
    }
  };

  const startRec = () => {
    if (!ready || busy) return;
    if (!requireReady()) return;
    setMicHint("Listening. Release to send.");
    void recorder.start();
  };

  const stopRec = () => {
    if (recorder.recording) recorder.stop();
  };

  return (
    <>
      <header className={panels.header}>
        <h1 className={panels.title}>Doubt solver</h1>
        <p className={panels.desc}>Answers are grounded in your uploaded reference documents.</p>
      </header>

      {!backendOnline && (
        <Gate kind="error" actions={[{ label: "Retry connection", onClick: () => void refreshSystem() }]}>
          API is offline. Start the backend to use doubts.
        </Gate>
      )}

      {backendOnline && !kbReady && (
        <Gate actions={[{ label: "Refresh status", onClick: () => void refreshKnowledge() }]}>
          Reference documents are required before asking doubts. Upload and index a PDF below.
        </Gate>
      )}

      <KnowledgeCard />

      <Card>
        <Segmented<Mode>
          ariaLabel="Input mode"
          value={mode}
          onChange={setMode}
          options={[
            { value: "voice", label: "Voice" },
            { value: "text", label: "Text" },
          ]}
        />

        {mode === "voice" ? (
          <div className={`${styles.micArea} ${recorder.recording ? styles.isRecording : ""}`}>
            <button
              type="button"
              className={`${styles.mic} ${recorder.recording ? styles.recording : ""}`}
              aria-label="Hold to speak"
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
              Question
            </label>
            <textarea
              id="doubt-question"
              className={panels.textarea}
              rows={4}
              placeholder="Type your question"
              value={question}
              disabled={!ready}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === "Enter") void submitText();
              }}
            />
            <Button onClick={() => void submitText()} loading={busy} disabled={!ready}>
              Ask
            </Button>
          </div>
        )}

        {answer && (
          <ResultCard status="ok" heading="Answer">
            {(answer.question || question) && (
              <p>
                <strong>Question</strong>
                <br />
                {answer.question || question}
              </p>
            )}
            <p>
              <strong>Answer</strong>
              <br />
              <span className={panels.snippet}>{cleanReasoningText(answer.answer)}</span>
            </p>
            {answer.audio_base64 && (
              <audio controls autoPlay src={`data:audio/mp3;base64,${answer.audio_base64}`} />
            )}
            {answer.sources && answer.sources.length > 0 && (
              <div className={panels.sources}>
                <span className={panels.sourcesTitle}>Sources</span>
                {answer.sources.map((source, index) => (
                  <div key={index} className={panels.sourceItem}>
                    {clip(source.text ?? String(source), 160)}
                  </div>
                ))}
              </div>
            )}
          </ResultCard>
        )}

        {error && !answer && (
          <ResultCard status="error" heading="Error">
            <p>{error}</p>
          </ResultCard>
        )}
      </Card>
    </>
  );
}
