/**
 * video-deconstruct —— 公共入口。
 *
 * 把一条参考视频低成本拆解为「镜头时间轴 + 风格 + 音频 + 节奏」结构化拆解包。
 * 零视频 token：只用 ffmpeg 抽关键帧，交给多模态模型「看图」。
 */
export { deconstructVideo, isShotTimingTrustworthy, buildSamplingTimes } from './deconstruct.js';
export {
  detectSceneCuts,
  extractFramesAt,
  buildShots,
  parseSceneCutTimes,
  probeVideoMeta,
  DEFAULT_THRESHOLD,
  FALLBACK_THRESHOLD,
  DEFAULT_MAX_SHOTS,
} from './shotDetector.js';
export { extractVideoFrames, DEFAULT_FRAME_COUNT } from './frames.js';
export { buildPrompt, buildTimingLine, parseJson, DECONSTRUCT_SCHEMA, FRAME_COUNT } from './prompt.js';
export { setLogger } from './logger.js';

import { deconstructVideo } from './deconstruct.js';
export default deconstructVideo;
