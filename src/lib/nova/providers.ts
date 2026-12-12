export interface LlmProviderConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  provider: "groq" | "groq_backup" | "gemini" | "openrouter" | "openai";
}

export const DEFAULT_OPENROUTER_SITE_URL = "https://makemistakes.in";
export const DEFAULT_OPENROUTER_APP_NAME = "MakeMistakes BuildOS Nova";

function trimEnv(value: string | undefined): string {
  return (value || "").trim().replace(/^["']|["']$/g, "");
}

/**
 * Resolves configured LLM providers in priority order, normalizing whitespace/quotes
 * and keeping each provider's key paired strictly with its matching API base URL.
 */
export function getProviderConfigs(): LlmProviderConfig[] {
  const configs: LlmProviderConfig[] = [];
  const seen = new Set<string>();

  const pushUnique = (config: LlmProviderConfig) => {
    const fingerprint = `${config.baseUrl}|${config.apiKey}|${config.model}`;
    if (seen.has(fingerprint)) return;
    seen.add(fingerprint);
    configs.push(config);
  };

  const groqKey = trimEnv(process.env.GROQ_API_KEY);
  const groqKey2 = trimEnv(process.env.GROQ_API_KEY_2);
  const geminiKey = trimEnv(process.env.GEMINI_API_KEY);
  const openRouterKey = trimEnv(process.env.OPENROUTER_API_KEY);
  const openAiKey = trimEnv(process.env.OPENAI_API_KEY);

  const groqBaseUrl = trimEnv(process.env.GROQ_BASE_URL) || "https://api.groq.com/openai/v1";
  const groqModel = trimEnv(process.env.NOVA_MODEL) || "qwen/qwen3.6-27b";

  if (groqKey) {
    pushUnique({
      apiKey: groqKey,
      baseUrl: groqBaseUrl,
      model: groqModel,
      provider: "groq",
    });
  }

  if (groqKey2) {
    pushUnique({
      apiKey: groqKey2,
      baseUrl: groqBaseUrl,
      model: groqModel,
      provider: "groq_backup",
    });
  }

  if (geminiKey) {
    pushUnique({
      apiKey: geminiKey,
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
      model: trimEnv(process.env.GEMINI_MODEL) || "gemini-2.5-flash",
      provider: "gemini",
    });
  }

  if (openRouterKey) {
    pushUnique({
      apiKey: openRouterKey,
      baseUrl: "https://openrouter.ai/api/v1",
      model: trimEnv(process.env.OPENROUTER_MODEL) || "openrouter/auto",
      provider: "openrouter",
    });
  }

  if (openAiKey && !openAiKey.startsWith("sk-or-")) {
    pushUnique({
      apiKey: openAiKey,
      baseUrl: trimEnv(process.env.OPENAI_BASE_URL) || "https://api.openai.com/v1",
      model: trimEnv(process.env.OPENAI_MODEL) || "gpt-4o-mini",
      provider: "openai",
    });
  }

  return configs;
}

/**
 * Safely extracts text from an OpenAI-compatible chat completion payload,
 * handling both string content, multipart text arrays, and optional reasoning fields.
 */
export function extractAssistantMessageText(
  data: unknown,
  opts: { allowReasoningFallback?: boolean } = {}
): string {
  const record = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  const choices = Array.isArray(record?.choices) ? (record.choices as Array<Record<string, unknown>>) : [];
  const message =
    choices[0]?.message && typeof choices[0].message === "object"
      ? (choices[0].message as Record<string, unknown>)
      : null;

  if (!message) return "";

  const content = message.content;
  if (typeof content === "string" && content.trim()) {
    return content;
  }

  if (Array.isArray(content)) {
    const joined = content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string") {
          return (part as { text: string }).text;
        }
        return "";
      })
      .join("");
    if (joined.trim()) return joined;
  }

  if (opts.allowReasoningFallback) {
    for (const field of ["reasoning", "reasoning_content"]) {
      const val = message[field];
      if (typeof val === "string" && val.trim()) {
        return val;
      }
    }
  }

  return "";
}
