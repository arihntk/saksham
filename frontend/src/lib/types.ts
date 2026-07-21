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
  [key: string]: unknown;
}

export interface DoubtResponse {
  question?: string;
  answer?: string;
  language?: string;
  provider?: string;
  sources?: DoubtSource[];
  audio_base64?: string;
}

export interface VideoResponse {
  job_id: string;
  original_text?: string;
  translated_text?: string;
  language?: string;
  video_path?: string;
  duration?: number;
  segment_count?: number;
}

export interface ProgressResponse {
  job_id: string;
  stage: string;
}

export type ConnectionMode = "local" | "cloud" | "offline";
