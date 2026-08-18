/**
 * ffmpeg / ffprobe 封装（无任何私有依赖）。
 *
 * 使用 @ffmpeg-installer/ffmpeg 与 @ffprobe-installer/ffprobe 提供的静态二进制路径，
 * 保证开箱即用；若两者未安装，允许调用方通过环境变量指定可执行文件路径：
 *   - VD_FFMPEG_PATH
 *   - VD_FFPROBE_PATH
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/** 统一错误：附带机器可读 code。 */
export function createCodeError(message, code) {
  const err = new Error(message);
  err.code = code;
  return err;
}

/** 运行二进制并收集 stdout / stderr，超时或非零退出码会 reject。 */
export function runBin(binPath, args, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const proc = spawn(binPath, args, { windowsHide: true });
    let stderr = '';
    let stdout = '';
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(createCodeError('命令执行超时', 'FFMPEG_TIMEOUT'));
    }, timeoutMs);
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.stdout.on('data', (d) => { stdout += d.toString(); });
    proc.on('error', (err) => { clearTimeout(timer); reject(err); });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else reject(createCodeError(`退出码 ${code}：${stderr.slice(-300)}`, 'FFMPEG_EXIT'));
    });
  });
}

/** 解析 ffmpeg 路径：优先环境变量，其次静态二进制包。 */
export function getFfmpegPath() {
  if (process.env.VD_FFMPEG_PATH) return process.env.VD_FFMPEG_PATH;
  try {
    return require('@ffmpeg-installer/ffmpeg').path;
  } catch {
    return null;
  }
}

/** 解析 ffprobe 路径：优先环境变量，其次静态二进制包。 */
export function getFfprobePath() {
  if (process.env.VD_FFPROBE_PATH) return process.env.VD_FFPROBE_PATH;
  try {
    return require('@ffprobe-installer/ffprobe').path;
  } catch {
    return null;
  }
}
