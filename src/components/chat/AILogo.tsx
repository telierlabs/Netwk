// src/components/chat/AILogo.tsx
// Logo tiap AI, diambil dari koleksi ikon @lobehub/icons-static-svg (CDN unpkg).
// Kalau logonya tidak ada / gagal dimuat, yang tampil huruf awal.
import React, { useState } from 'react';

const BASE = 'https://unpkg.com/@lobehub/icons-static-svg@latest/icons/';

// Urutan penting: yang lebih spesifik di atas. Cocok dengan nama @mention maupun nama model.
const LOGOS: [RegExp, string[]][] = [
  [/gemma/, ['gemma-color', 'gemma']],
  [/banana/, ['nanobanana-color', 'nanobanana', 'gemini-color']],
  [/seedance|bytedance/, ['seedance-color', 'seedance', 'bytedance-color', 'bytedance']],
  [/gemini|hydrogen|omni|neon/, ['gemini-color', 'gemini']],
  [/chatgpt|gpt|luna|astra/, ['openai']],
  [/claude|sonnet|opus|haiku|fable/, ['claude-color', 'claude']],
  [/deepseek/, ['deepseek-color', 'deepseek']],
  [/grok/, ['grok']],
  [/minimax/, ['minimax-color', 'minimax']],
  [/glm/, ['zhipu-color', 'zhipu', 'chatglm-color']],
  [/kimi/, ['kimi-color', 'kimi', 'moonshot']],
  [/qwen/, ['qwen-color', 'qwen']],
  [/flux/, ['flux', 'bfl']],
  [/juggernaut/, ['rundiffusion-color', 'rundiffusion']],
  [/kling/, ['kling-color', 'kling']],
  [/video ?pro|p-video/, ['pruna-color', 'pruna']],
  [/suara|heygen/, ['heygen-color', 'heygen']],
];

export const AILogo: React.FC<{ name?: string; size?: number }> = ({ name = '', size = 28 }) => {
  const key = name.toLowerCase();
  const slugs = LOGOS.find(([re]) => re.test(key))?.[1] || [];
  const [tries, setTries] = useState<Record<string, number>>({});
  const slug = slugs[tries[key] || 0];
  return (
    // latar putih supaya logo hitam tetap kelihatan di mode gelap
    <span
      className="flex-shrink-0 rounded-full overflow-hidden flex items-center justify-center bg-[#ffffff] border border-[var(--bd)] font-bold text-[#111111]"
      style={{ width: size, height: size, fontSize: size * 0.45 }}
    >
      {slug ? (
        <img
          key={slug}
          src={`${BASE}${slug}.svg`}
          alt=""
          width={size * 0.64}
          height={size * 0.64}
          loading="lazy"
          onError={() => setTries(t => ({ ...t, [key]: (t[key] || 0) + 1 }))}
        />
      ) : (
        (name.trim()[0] || '?').toUpperCase()
      )}
    </span>
  );
};
