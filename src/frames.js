/**
 * 均匀抽帧工具（ffmpeg 兜底链路）。
 * 对应宿主项目 styleAnalyzer.extractVideoFrames 的通用化实现。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createCodeError, getFfmpegPath, getFfprobePath, runBin } from './ffmpeg.js';
import { logger } from './logger.js';

export const DEFAULT_FRAME_COUNT = 12;

/**
 * 从视频 Buffer 均匀抽 N 帧 + 读元数据。
 * 返回 { frames: Buffer[], meta: {duration,width,height} }
 * ffmpeg 不可用时抛错（code: FFMPEG_UNAVAILABLE），调用方负责降级。
 */
export async function extractVideoFrames(videoBuffer, count = DEFAULT_FRAME_COUNT) {
  const ffmpegPath = getFfmpegPath();
  if (!ffmpegPath) throw createCodeError('ffmpeg 静态二进制不可用', 'FFMPEG_UNAVAILABLE');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vd-frames-'));
  const inputPath = path.join(tmpDir, 'input_video');
  try {
    fs.writeFileSync(inputPath, videoBuffer);

    const meta = { duration: null, width: null, height: null };
    const ffprobePath = getFfprobePath();
    if (ffprobePath) {
      try {
        const { stdout } = await runBin(ffprobePath, [
          '-v', 'error', '-print_format', 'json',
          '-show_entries', 'format=duration:stream=width,height,codec_type',
          inputPath,
        ]);
        const parsed = JSON.parse(stdout || '{}');
        meta.duration = Number(parsed.format?.duration) || null;
        const vs = (parsed.streams || []).find((s) => s.codec_type === 'video');
        meta.width = vs?.width || null;
        meta.height = vs?.height || null;
      } catch (e) {
        logger.warn('[Frames] ffprobe 元数据读取失败（继续抽帧）', e);
      }
    }

    // 均匀抽帧：fps = count / duration；拿不到时长就用 fps=1 兜底再截断
    const fps = meta.duration && meta.duration > 0
      ? Math.max(count / meta.duration, 0.1).toFixed(3)
      : '1';
    await runBin(ffmpegPath, [
      '-y', '-i', inputPath,
      '-vf', `fps=${fps}`,
      '-frames:v', String(count),
      '-q:v', '4',
      path.join(tmpDir, 'frame_%02d.jpg'),
    ]);

    const frames = fs.readdirSync(tmpDir)
      .filter((f) => f.startsWith('frame_') && f.endsWith('.jpg'))
      .sort()
      .map((f) => fs.readFileSync(path.join(tmpDir, f)));
    if (!frames.length) throw new Error('抽帧结果为空');

    return { frames, meta };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* 忽略清理失败 */ }
  }
}
