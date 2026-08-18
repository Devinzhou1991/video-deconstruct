#!/usr/bin/env node
/**
 * 命令行：npx video-deconstruct <video> [--output out.json] [--model gpt-4o] [--frame-count 12]
 *
 * 使用 OpenAI 兼容接口（需自行安装 openai 包并配置 OPENAI_API_KEY）。
 */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { deconstructVideo, setLogger } from '../src/index.js';

function parseArgs(argv) {
  const args = { input: null, output: null, model: process.env.VD_OPENAI_MODEL || 'gpt-4o', frameCount: 12 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--output' || a === '-o') args.output = argv[++i];
    else if (a === '--model' || a === '-m') args.model = argv[++i];
    else if (a === '--frame-count') args.frameCount = Number(argv[++i]);
    else if (a === '--help' || a === '-h') { printHelp(); process.exit(0); }
    else if (!args.input) args.input = a;
  }
  return args;
}

function printHelp() {
  console.log(`
用法：video-deconstruct <video> [选项]

参数：
  <video>               视频文件路径（MP4 / MOV 等）

选项：
  -o, --output <path>   输出 JSON 文件路径（默认打印到 stdout）
  -m, --model <model>   视觉模型名（默认 gpt-4o，可设环境变量 VD_OPENAI_MODEL）
  --frame-count <n>     均匀抽帧数量（默认 12）
  -h, --help            显示帮助

环境变量：
  OPENAI_API_KEY        必填，OpenAI 兼容接口密钥
  OPENAI_BASE_URL       可选，OpenAI 兼容网关地址
  VD_FFMPEG_PATH        可选，自定义 ffmpeg 可执行文件路径
  VD_FFPROBE_PATH       可选，自定义 ffprobe 可执行文件路径
`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.input) {
    printHelp();
    process.exit(1);
  }

  setLogger(console);

  // 延迟加载 openai，避免未安装时影响其它入口
  let createOpenAIProvider;
  let OpenAI;
  try {
    OpenAI = (await import('openai')).default;
    createOpenAIProvider = (await import('../src/providers/openai.js')).createOpenAIProvider;
  } catch {
    console.error('错误：CLI 需要 openai 包。请先执行 `npm install openai` 并配置 OPENAI_API_KEY。');
    process.exit(1);
  }

  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, baseURL: process.env.OPENAI_BASE_URL });
  const llm = createOpenAIProvider({ client, model: args.model });

  const buffer = fs.readFileSync(path.resolve(args.input));
  console.error('拆解中（抽帧 + 看图，约 30-90 秒）…');
  const { analysis, videoMeta } = await deconstructVideo(buffer, { llm, model: args.model, frameCount: args.frameCount });

  const out = JSON.stringify({ analysis, videoMeta }, null, 2);
  if (args.output) {
    fs.writeFileSync(path.resolve(args.output), out);
    console.error(`已写入 ${args.output}`);
  } else {
    console.log(out);
  }
}

main().catch((err) => {
  console.error('拆解失败：', err.message || err);
  process.exit(1);
});
