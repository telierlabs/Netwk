// src/lib/runwareModels.ts
// Daftar model AI berbayar (Runware). Isinya cuma nama + ID, BUKAN API key.
// minPlan = paket minimal untuk memakai model itu (harus sama dengan kunci di server api/ai.ts).

export type RunwareKind = 'chat' | 'image' | 'video' | 'voice';
export type PlanId = 'free' | 'lite' | 'plus' | 'pro';

export interface RunwareModel {
  id: string;        // ID asli di Runware, jangan diubah
  name: string;      // Nama yang tampil ke user
  kind: RunwareKind;
  minPlan?: PlanId;  // kosong = semua orang boleh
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
  { id: 'anthropic:claude@opus-5.5',      name: 'Claude Opus 5.5',       kind: 'chat', minPlan: 'lite' },
  { id: 'google:gemini@4-neon',           name: 'Gemini 4 Neon',         kind: 'chat', minPlan: 'plus' },
  { id: 'anthropic:claude@fable-5.2',     name: 'Claude Fable 5.2',      kind: 'chat', minPlan: 'plus' },
  { id: 'openai:gpt@6.3-astra',           name: 'GPT-6.3 Astra',         kind: 'chat', minPlan: 'plus' },

  // ---------- GAMBAR ----------
  { id: 'runware:400@6',                  name: 'FLUX.2 Klein 9B',       kind: 'image' },

  // ---------- VIDEO ----------
  { id: 'bytedance:2@2',                  name: 'Seedance 1.0 Pro Fast', kind: 'video', minPlan: 'lite' },

  // ---------- SUARA ----------
  { id: 'heygen:voice@1.0-turbo',         name: 'HeyGen Voice 1.0 Turbo', kind: 'voice' },
] as const satisfies readonly RunwareModel[];

export type RunwareModelId = (typeof RUNWARE_MODELS)[number]['id'];

export const modelsByKind = (kind: RunwareKind) =>
  RUNWARE_MODELS.filter((m) => m.kind === kind);

export const findRunwareModel = (id: string) =>
  RUNWARE_MODELS.find((m) => m.id === id);

// ---------- KUNCI PAKET ----------
const RANK: Record<PlanId, number> = { free: 0, lite: 1, plus: 2, pro: 3 };
export const PLAN_LABEL: Record<PlanId, string> = { free: 'Free', lite: 'Lite', plus: 'Plus', pro: 'Pro' };

/** Kalau model terkunci untuk paket ini, balikannya nama paket minimal (mis. 'Plus'). Kalau terbuka: ''. */
export function lockedPlan(idOrName: string, userPlan: string | undefined | null): string {
  const key = String(idOrName || '').trim().toLowerCase();
  const m = (RUNWARE_MODELS as readonly RunwareModel[]).find(
    (x) => x.id === idOrName || x.name.toLowerCase() === key
  );
  const need = m?.minPlan;
  if (!need) return '';
  const have = (userPlan && RANK[userPlan as PlanId] !== undefined ? userPlan : 'free') as PlanId;
  return RANK[have] >= RANK[need] ? '' : PLAN_LABEL[need];
}
