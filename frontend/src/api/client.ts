import { formatDetail } from "../lib/text";
import type {
  DoubtResponse,
  HealthResponse,
  IngestResponse,
  KnowledgeStatus,
  Language,
  ProgressResponse,
  StudyResponse,
  VideoResponse,
} from "../lib/types";

function resolveApiBase(): string {
  const configured = import.meta.env.VITE_API_BASE;
  if (configured) return configured.replace(/\/$/, "");
  const host = typeof location !== "undefined" ? location.hostname : "";
  if (!host || host === "localhost" || host === "127.0.0.1") {
    return "http://localhost:8000";
  }
  return "https://saksham-api.example.com";
}

export const API_BASE = resolveApiBase();

/** Parse a JSON response, raising the FastAPI `detail` message on error. */
async function parseJson<T>(res: Response, fallback: string): Promise<T> {
  const data = await res.json().catch(() => ({}) as Record<string, unknown>);
  if (!res.ok) {
    throw new Error(formatDetail((data as { detail?: never }).detail) || fallback);
  }
  return data as T;
}

export async function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const res = await fetch(`${API_BASE}/health`, { signal });
  if (!res.ok) throw new Error("Health check failed");
  return res.json();
}

export async function getKnowledgeStatus(signal?: AbortSignal): Promise<KnowledgeStatus> {
  const res = await fetch(`${API_BASE}/knowledge/status`, { signal });
  return res.json();
}

export async function ingestPdf(file: File, replaceExisting = true): Promise<IngestResponse> {
  const form = new FormData();
  form.append("pdf", file);
  form.append("replace_existing", String(replaceExisting));
  const res = await fetch(`${API_BASE}/knowledge/ingest/pdf`, { method: "POST", body: form });
  return parseJson<IngestResponse>(res, "Indexing failed");
}

export async function askDoubtText(
  question: string,
  language: Language,
  jobId?: string,
): Promise<DoubtResponse> {
  const form = new FormData();
  form.append("question", question);
  form.append("language", language);
  if (jobId) form.append("job_id", jobId);
  const res = await fetch(`${API_BASE}/doubt/text`, { method: "POST", body: form });
  return parseJson<DoubtResponse>(res, "Request failed");
}

export async function askDoubtVoice(
  audio: Blob,
  language: Language,
  jobId?: string,
): Promise<DoubtResponse> {
  const form = new FormData();
  form.append("audio", audio, "question.webm");
  form.append("language", language);
  if (jobId) form.append("job_id", jobId);
  const res = await fetch(`${API_BASE}/doubt/voice`, { method: "POST", body: form });
  return parseJson<DoubtResponse>(res, "Request failed");
}

export async function dubYouTube(
  url: string,
  language: Language,
  jobId: string,
): Promise<VideoResponse> {
  const form = new FormData();
  form.append("url", url);
  form.append("language", language);
  form.append("job_id", jobId);
  const res = await fetch(`${API_BASE}/video/youtube`, { method: "POST", body: form });
  return parseJson<VideoResponse>(res, "Dubbing failed");
}

export async function dubUpload(
  video: File,
  language: Language,
  jobId: string,
): Promise<VideoResponse> {
  const form = new FormData();
  form.append("video", video);
  form.append("language", language);
  form.append("job_id", jobId);
  const res = await fetch(`${API_BASE}/video/upload`, { method: "POST", body: form });
  return parseJson<VideoResponse>(res, "Dubbing failed");
}

export async function getVideoProgress(
  jobId: string,
  signal?: AbortSignal,
): Promise<ProgressResponse> {
  const res = await fetch(`${API_BASE}/video/progress/${jobId}`, { signal });
  if (!res.ok) throw new Error("Progress check failed");
  return res.json();
}

export function videoStreamUrl(jobId: string): string {
  return `${API_BASE}/video/stream/${encodeURIComponent(jobId)}`;
}

export function videoDownloadUrl(jobId: string): string {
  return `${API_BASE}/video/download/${encodeURIComponent(jobId)}`;
}

export async function convertStudyPdf(
  file: File,
  language: Language,
  jobId?: string,
): Promise<StudyResponse> {
  const form = new FormData();
  form.append("pdf", file);
  form.append("language", language);
  form.append("max_pages", "2");
  if (jobId) form.append("job_id", jobId);
  const res = await fetch(`${API_BASE}/study/convert`, { method: "POST", body: form });
  return parseJson<StudyResponse>(res, "Conversion failed");
}

export function pdfBase64ToBlobUrl(pdfBase64: string): string {
  const binary = atob(pdfBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
}

export async function getDoubtProgress(
  jobId: string,
  signal?: AbortSignal,
): Promise<ProgressResponse> {
  const res = await fetch(`${API_BASE}/doubt/progress/${jobId}`, { signal });
  if (!res.ok) throw new Error("Progress check failed");
  return res.json();
}

export async function getStudyProgress(
  jobId: string,
  signal?: AbortSignal,
): Promise<ProgressResponse> {
  const res = await fetch(`${API_BASE}/study/progress/${jobId}`, { signal });
  if (!res.ok) throw new Error("Progress check failed");
  return res.json();
}
