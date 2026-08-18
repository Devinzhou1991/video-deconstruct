export interface Shot {
  shotNo: number;
  start: number;
  end: number;
  duration: number;
}

export interface VideoMeta {
  duration: number | null;
  width: number | null;
  height: number | null;
  frameCount: number;
  shotCount: number | null;
  detection: 'scenes' | 'uniform';
  degraded: boolean;
}

export interface DeconstructAnalysis {
  summary: string;
  videoType: string;
  tone: Record<string, string>;
  timeline: Record<string, string>;
  shots: Array<{
    shotNo: number;
    duration: number;
    purpose: string;
    tempo: string;
    content: string;
    camera: string;
    lighting: string;
    transition: string;
  }>;
  style: Record<string, string>;
  audio: Record<string, string>;
  rhythm: Record<string, string>;
}

export interface LlmArgs {
  system: string;
  user: string;
  images: string[];
  model?: string;
  maxTokens?: number;
}

export interface DeconstructOptions {
  llm: (args: LlmArgs) => Promise<string>;
  model?: string;
  frameCount?: number;
  maxTokens?: number;
  maxRetries?: number;
}

export interface DeconstructResult {
  analysis: DeconstructAnalysis;
  videoMeta: VideoMeta;
}

export function deconstructVideo(
  buffer: Buffer,
  options: DeconstructOptions
): Promise<DeconstructResult>;

export function detectSceneCuts(
  videoBuffer: Buffer,
  opts?: { threshold?: number; maxShots?: number }
): Promise<any>;

export function buildShots(cutTimes: number[], duration: number | null, maxShots?: number): Shot[];

export function parseSceneCutTimes(stderr: string): number[];

export function buildSamplingTimes(shots: Shot[], duration: number | null, minCount?: number): number[];

export function isShotTimingTrustworthy(shots: Shot[], duration: number | null): boolean;

export function extractVideoFrames(
  videoBuffer: Buffer,
  count?: number
): Promise<{ frames: Buffer[]; meta: { duration: number | null; width: number | null; height: number | null } }>;

export function buildPrompt(opts?: {
  shots?: Shot[] | null;
  duration?: number | null;
  frameCount?: number;
}): { system: string; user: string };

export function parseJson(text: string): any;

export function setLogger(logger: Partial<Console> | null): void;

export const DEFAULT_THRESHOLD: number;
export const FALLBACK_THRESHOLD: number;
export const DEFAULT_MAX_SHOTS: number;
export const DEFAULT_FRAME_COUNT: number;
export const FRAME_COUNT: number;
export const DECONSTRUCT_SCHEMA: Record<string, unknown>;
