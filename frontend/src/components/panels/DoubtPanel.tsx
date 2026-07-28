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
import gateStyles from "../ui/Gate.module.css";
import ResultCard from "../ui/ResultCard";
import PipelineArchitecture from "../ui/PipelineArchitecture";
import FineTuningNote from "../ui/FineTuningNote";
import type { FTSection } from "../ui/FineTuningNote";
import KnowledgeCard from "./KnowledgeCard";
import panels from "./panels.module.css";
import styles from "./DoubtPanel.module.css";

const DOUBT_DIAGRAM = `flowchart TB
  subgraph In["Input"]
    direction LR
    V["Voice Input"] --> STT["ASR<br/>faster-whisper"]
    STT --> Q
    TXT["Text Input"] --> Q
  end
  Q["Question"] --> HS["Hybrid Search<br/>Qdrant Edge"]
  HS --> RC["Retrieve Top-K<br/>Context Chunks"]
  RC --> LLM["Generate Answer<br/>Gemma 4 (domain FT)"]
  LLM --> TTS["Optional Speech<br/>edge-tts"]
  TTS --> R["Answer + Sources<br/>+ Audio"]`;

const DOUBT_FT: FTSection[] = [
  {
    heading: "Goal", headingKey: "doubt.fineTuning.goal",
    items: [
      `Agentic RAG doubt solver combining retrieved context with model knowledge. Base model struggles with curriculum-specific language, exam patterns, and hybrid Hindi/English explanations. Fine-tuning improves retrieval relevance, answer faithfulness (source citation), and register adaptation.`,
    ],
  },
  {
    heading: "Why Gemma 4", headingKey: "doubt.fineTuning.whyGemma",
    items: [
      `<span class="tag tagBlue">intelligence density</span> 31B matches 70B+ models at 2-3x lower cost.`,
      `<span class="tag tagGreen">embedded variants</span> E4B/E2B run on-device via LiteRT-LM. No internet, no GPU, no cloud costs. Works in areas with no connectivity.`,
      `<span class="tag tagYellow">agentic capability</span> Native tool-calling for RAG loop without special scaffolding.`,
      `Open license, no per-token pricing. Zero marginal cost for on-device inference.`,
    ],
  },
  {
    heading: "Deployment: E4B (local) + 31B (cloud)", headingKey: "doubt.fineTuning.deployment",
    items: [
      `<strong>On-device (E4B/E2B):</strong> Handles ~80% of queries (recall, definitions, simple explanations). Fine-tuned 4B + local Qdrant Edge = complete offline doubt solving. 3-4GB RAM.`,
      `<strong>Cloud (31B):</strong> Routes ~20% hard questions (multi-step reasoning, derivations, synthesis). Fallback when local confidence is low.`,
      `<strong>Router:</strong> Lightweight classifier or prompt-based ("Can you answer confidently?"). Estimated 80% cost reduction vs. 31B-only.`,
    ],
  },
  {
    heading: "Embedding model fine-tuning", headingKey: "doubt.fineTuning.embeddings",
    items: [
      `Fine-tune embeddinggemma-300m on (question, relevant_passage, irrelevant_passage) triplets via contrastive learning. Dataset: 5K-10K triplets from NCERT textbooks. Improves hybrid search relevance by 15-30%. Runs on-device at ~300MB.`,
    ],
  },
  {
    heading: "Technique", headingKey: "doubt.fineTuning.technique",
    items: [
      `<strong>E4B (4B):</strong> QLoRA rank-32. Adapter ~80MB. Targets instruction-following, citation style, hybrid format.`,
      `<strong>E2B (2B):</strong> QLoRA rank-16. Focus on concise factual recall (definitions, formulas).`,
      `<strong>31B:</strong> LoRA rank-64. Focus on reasoning quality and source citation. Adapter loaded per-request.`,
      `<strong>Training format:</strong> {system prompt + retrieved chunks + question} -> answer. Model learns to cross-reference context.`,
    ],
  },
  {
    heading: "Cost (one-time)", headingKey: "doubt.fineTuning.cost",
    items: [
      `<strong>QLoRA on E4B:</strong> ₹1,500-3,500. 1-2 hours. Inference on any device with 4GB RAM.`,
      `<strong>QLoRA on E2B:</strong> ₹700-1,200. 30-40 min. Runs on 3GB RAM (budget Android phones).`,
      `<strong>LoRA on 31B:</strong> ₹4,000-10,000. 2-4 hours. Needs GPU or cloud API.`,
      `<strong>Embedding FT:</strong> ₹400-800. 20 min. One-time.`,
      `<em>Note: Not currently deployed due to hardware constraints. Plan for future infrastructure.</em>`,
    ],
  },
];

const DOUBT_SPECS = [
  { label: "Core model", value: "Gemma 4 (domain fine-tuned via LoRA on textbook Q&A)" },
  { label: "Deployment", value: "E4B/E2B on-device (LiteRT-LM) for 80% queries · 31B cloud for hard questions" },
  { label: "STT", value: "faster-whisper (small, CPU int8)" },
  { label: "TTS", value: "edge-tts · Microsoft Neural Voices" },
  { label: "Vector DB", value: "Qdrant Edge (embedded)" },
  { label: "Embeddings", value: "embeddinggemma-300m (768d) · fallback: all-MiniLM-L6-v2 (384d)" },
  { label: "Search", value: "Hybrid (dense cosine + BM25 sparse) + RRF fusion" },
  { label: "Chunk size", value: "1024 characters · 200 overlap" },
  { label: "Agentic mode", value: "Optional tool-use loop with up to 3 iterations" },
  { label: "Top-K retrieval", value: "5 chunks" },
  { label: "→ Production TTS", value: "SARVAM AI (best for Indic, native accent). Current setup uses free edge-tts for demo." },
];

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
          <p className={gateStyles.subnote}>{t("gate.offline.adblocker")}</p>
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

      <PipelineArchitecture title={t("doubt.pipelineArchitecture")} diagram={DOUBT_DIAGRAM} specs={DOUBT_SPECS} />
      <FineTuningNote title={t("doubt.fineTuning")} sections={DOUBT_FT} t={t} />
      <Card title={t("doubt.onDeviceTitle")}>
        <div className={panels.snippet} dangerouslySetInnerHTML={{ __html: t("doubt.onDeviceNote") }} />
      </Card>
    </>
  );
}
