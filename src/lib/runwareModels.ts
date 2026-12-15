// src/lib/runwareModels.ts
// Daftar model AI berbayar (Runware). Isinya cuma nama + ID, BUKAN API key.
// Limit dan pembagian paket diatur nanti.

export type RunwareKind = 'chat' | 'image' | 'video' | 'voice';

export interface RunwareModel {
  id: string;        // ID asli di Runware, jangan diubah
  name: string;      // Nama yang tampil ke user
  kind: RunwareKind;
}

export const RUNWARE_MODELS = [
  // ---------- CHAT ----------
  { id: 'deepseek:v4@flash',              name: 'DeepSeek V4 Flash',     kind: 'chat' },
  { id: 'openai:gpt@6-luna',              name: 'GPT-6 Luna',            kind: 'chat' },
  { id: 'anthropic:claude@haiku-5.5',     name: 'Claude Haiku 5.5',      kind: 'chat' },
  { id: 'anthropic:claude@sonnet-5.5',    name: 'Claude Sonnet 5.5',     kind: 'chat' },
  { id: 'google:gemini@3.1-flash-lite',   name: 'Gemini 3.1 Flash Lite', kind: 'chat' },
  { id: 'google:gemma@4-31b',             name: 'Gemma 4 31B',           kind: 'chat' },
  { id: 'minimax:m3.1@flash',             name: 'MiniMax M3.1 Flash',    kind: 'chat' },
  { id: 'zai:glm@5.3-flash',              name: 'GLM-5.3 Flash',         kind: 'chat' },
  { id: 'xai:grok@4.3',                   name: 'Grok 4.3',              kind: 'chat' },
  { id: 'alibaba:qwen@4-max',             name: 'Qwen4 Max',             kind: 'chat' },
  { id: 'google:gemini@4-hydrogen',       name: 'Gemini 4 Hydrogen',     kind: 'chat' },
  { id: 'moonshotai:kimi@k3.1-pro',       name: 'Kimi K3.1 Pro',         kind: 'chat' },
  { id: 'anthropic:claude@opus-5.5',      name: 'Claude Opus 5.5',       kind: 'chat' },

  // ---------- GAMBAR ----------
  { id: 'runware:400@6',                  name: 'FLUX.2 Klein 9B',       kind: 'image' },
  { id: 'rundiffusion:300@100',           name: 'Juggernaut Z Fast',     kind: 'image' },
  { id: 'klingai:kling-image@3',          name: 'Kling Image 3.0',       kind: 'image' },
  { id: 'google:gemini-nano-banana@3',    name: 'Gemini Nano Banana 3',  kind: 'image' },

  // ---------- VIDEO ----------
  { id: 'prunaai:p-video@2-pro',          name: 'P-Video 2 Pro',         kind: 'video' },
  { id: 'xai:grok-imagine@video-1.5-lite', name: 'Grok Imagine Video 1.5 Lite', kind: 'video' },
  { id: 'google:gemini@omni-flash-1.2',   name: 'Gemini Omni Flash 1.2', kind: 'video' },

  // ---------- SUARA ----------
  { id: 'heygen:voice@1.0-turbo',         name: 'HeyGen Voice 1.0 Turbo', kind: 'voice' },
] as const satisfies readonly RunwareModel[];

export type RunwareModelId = (typeof RUNWARE_MODELS)[number]['id'];

export const modelsByKind = (kind: RunwareKind) =>
  RUNWARE_MODELS.filter((m) => m.kind === kind);

export const findRunwareModel = (id: string) =>
  RUNWARE_MODELS.find((m) => m.id === id);
