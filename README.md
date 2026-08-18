# video-deconstruct

把一条参考视频**低成本拆解**为结构化「拆解包」：镜头时间轴 + 风格 + 音频 + 节奏。

**核心卖点：零视频 token。** 不上传视频给模型，只用 ffmpeg 做场景切分、抽取关键帧，再交给任意多模态模型「看图」，产出导演级 JSON 拆解包。

## 它能做什么

输入一条视频，输出：

```
拆解包
├── summary        一句话总述
├── videoType      推断类型（产品展示 / 场景种草 / 品牌调性 / 模特展示 / vlog / 通用）
├── tone           全片定调（品牌主张 / 视觉风格 / 色彩 / 质感 / 人物 / 音乐 / 负面约束）
├── timeline       时间轴（连接 / 节奏 / 情绪曲线 / 运镜规则）
├── shots[]        逐镜（shotNo / duration / purpose / tempo / content / camera / lighting / transition）
├── style          风格（色彩 / 光线 / 质感 / 人物气质）
├── audio          音频（环境音 / 配乐）
└── rhythm         节奏（主节奏 / 曲线）
```

典型用途：心仪一条视频 → 拆解其镜头编排、展示方式与视觉风格 → 反推出适合自己产品/时长的视频提示词。

## 特性

- **镜头检测**：兼容 ffmpeg 4.1（无 `scdet`），用 `select='gt(scene,T)' + showinfo` 切分，含阈值梯度、病态分布可信度判断、镜头去重/合并。
- **智能采样**：每镜中点抽帧 + 不足时均匀网格补齐，覆盖整片节奏。
- **稳健降级**：ffmpeg 不可用 / 检测失败时，自动退化为均匀抽帧，拆解照常进行。
- **模型无关**：通过 provider 注入，接 OpenAI / Gemini / Claude / 本地模型均可。
- **零私有依赖**：纯 Node，不依赖任何特定云厂商网关。

## 安装

```bash
npm install video-deconstruct
```

（镜头检测依赖 ffmpeg，已通过 [`@ffmpeg-installer/ffmpeg`](https://www.npmjs.com/package/@ffmpeg-installer/ffmpeg) 自动提供；也可用环境变量 `VD_FFMPEG_PATH` / `VD_FFPROBE_PATH` 指定系统安装的二进制。）

## 快速开始

### 1. 编程式 API

```js
import { deconstructVideo } from 'video-deconstruct';

const { analysis, videoMeta } = await deconstructVideo(videoBuffer, {
  llm: async ({ system, user, images, maxTokens }) => {
    // images: base64 jpeg 数组（不含 data: 前缀）
    // 调用你自己的多模态模型，返回 JSON 文本
    return callMyMultimodalModel({ system, user, images });
  },
  model: 'gpt-4o', // 透传给 llm，可选
});

console.log(analysis.shots);
console.log(videoMeta); // { duration, width, height, detection, degraded, ... }
```

### 2. OpenAI 兼容 provider（开箱即用）

```js
import fs from 'node:fs';
import OpenAI from 'openai';
import { deconstructVideo } from 'video-deconstruct';
import { createOpenAIProvider } from 'video-deconstruct/src/providers/openai';

const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const llm = createOpenAIProvider({ client, model: 'gpt-4o' });

const { analysis } = await deconstructVideo(fs.readFileSync('./demo.mp4'), { llm });
```

### 3. 命令行

```bash
npm install openai
export OPENAI_API_KEY=sk-xxx
npx video-deconstruct ./demo.mp4 -o out.json --model gpt-4o
```

### 4. 最小 Web demo

```bash
cd demo/web
npm install
OPENAI_API_KEY=sk-xxx node server.js
# 打开 http://localhost:3000
```

## `llm` 函数契约

拆解管线和模型完全解耦，注入的 `llm` 函数接收：

```ts
{
  system: string,      // 系统提示词
  user: string,        // 用户提示词（含 JSON schema + 要求）
  images: string[],    // 关键帧 base64（jpeg）
  model?: string,      // 透传的模型名
  maxTokens?: number,  // 建议最大 token
}
```

返回模型正文文本（JSON 字符串）。库会自动做 JSON 解析、空内容重试（默认 3 次）。

## 完整 API

| 导出 | 说明 |
|---|---|
| `deconstructVideo(buffer, options)` | 主入口：拆解视频 Buffer |
| `detectSceneCuts(buffer, opts)` | 仅镜头检测 |
| `extractFramesAt(buffer, times)` | 按时间点抽帧 |
| `extractVideoFrames(buffer, count)` | 均匀抽帧 |
| `buildShots(cutTimes, duration)` | 切点 → 镜头区间 |
| `parseSceneCutTimes(stderr)` | 解析 ffmpeg 切点 |
| `buildPrompt(opts)` / `buildTimingLine(opts)` | 构建拆解 prompt |
| `parseJson(text)` | 鲁棒 JSON 解析 |
| `isShotTimingTrustworthy(shots, duration)` | 镜头时序可信度 |
| `buildSamplingTimes(shots, duration)` | 采样时间表 |
| `setLogger(logger)` | 注入自定义 logger |

## 环境变量

| 变量 | 说明 |
|---|---|
| `VD_FFMPEG_PATH` | 自定义 ffmpeg 路径 |
| `VD_FFPROBE_PATH` | 自定义 ffprobe 路径 |
| `OPENAI_API_KEY` | OpenAI 兼容 provider 使用 |
| `OPENAI_BASE_URL` | 可选，OpenAI 兼容网关地址 |
| `VD_OPENAI_MODEL` | 可选，默认模型名（默认 `gpt-4o`） |

## 目录结构

```
video-deconstruct/
├── src/
│   ├── index.js           # 公共入口
│   ├── deconstruct.js     # 拆解管线核心
│   ├── shotDetector.js    # 镜头检测
│   ├── frames.js          # 均匀抽帧
│   ├── prompt.js          # prompt / schema
│   ├── ffmpeg.js          # ffmpeg 封装
│   ├── logger.js          # 极简 logger
│   └── providers/openai.js# OpenAI 兼容 provider
├── cli/index.js           # CLI
├── demo/web/              # 最小 Web demo
├── examples/openai.js     # 示例
└── test/                  # 单测
```

## 许可证

[MIT](./LICENSE)
