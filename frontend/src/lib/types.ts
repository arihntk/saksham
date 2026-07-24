export type Language = "hi" | "te" | "bn" | "en";

export type TabKey = "video" | "doubt" | "study";

export interface HealthResponse {
  status?: string;
  local_litert?: { available?: boolean } | null;
}

export interface KnowledgeStatus {
  ready?: boolean;
  has_documents?: boolean;
  error?: string;
}

export interface IngestResponse {
  ingested_chunks: number;
  cleared_chunks?: number;
  source: string;
}

export interface DoubtSource {
  text?: string;
  source?: string;
  page?: number | string;
  score?: number;
  [key: string]: unknown;
}

export interface DoubtResponse {
  question?: string;
  answer?: string;
  language?: string;
  provider?: string;
  model?: string;
  sources?: DoubtSource[];
  audio_base64?: string;
}

export interface VideoResponse {
  job_id: string;
  original_text?: string;
  translated_text?: string;
  language?: string;
  detected_language?: string;
  language_probability?: number;
  tts_voice?: string;
  video_path?: string;
  duration?: number;
  segment_count?: number;
  truncated?: boolean;
  original_duration?: number | null;
}

export interface ProgressDetail {
  detected_language?: string;
  language_probability?: number;
  segments?: number;
  duration?: number;
  target?: string;
  voice?: string;
  segment_count?: number;
  sources?: number;
  pages?: number;
  translated?: number;
  failed?: number;
  [key: string]: unknown;
}

export interface ProgressResponse {
  job_id: string;
  stage: string;
  detail?: ProgressDetail;
}

export interface StudyResponse {
  pdf_base64: string;
  pages_processed: number;
  translated_count: number;
  failed_count: number;
  language: string;
}

export type ConnectionMode = "local" | "cloud" | "offline";
