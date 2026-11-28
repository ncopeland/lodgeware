/**
 * Bring-your-own-key AI settings for SISec and any later assistant features.
 * LodgeWare never ships a shared key, proxy, or Ilion-hosted endpoint.
 *
 * Preferred env: AI_API_KEY, AI_PROVIDER, AI_BASE_URL, AI_MODEL.
 * XAI_API_KEY and XAI_MODEL remain accepted aliases.
 */

export type AiProviderId = "xai" | "openai" | "custom";

export const DEFAULT_XAI_BASE = "https://api.x.ai/v1";
export const DEFAULT_OPENAI_BASE = "https://api.openai.com/v1";
export const DEFAULT_XAI_MODEL = "grok-4.7";
export const DEFAULT_OPENAI_MODEL = "gpt-4o-mini";

export function aiApiKey(): string {
  return process.env.AI_API_KEY?.trim() || process.env.XAI_API_KEY?.trim() || "";
}

export function aiProvider(): AiProviderId {
  const raw = (process.env.AI_PROVIDER?.trim() || "xai").toLowerCase();
  if (raw === "openai") return "openai";
  if (raw === "custom") return "custom";
  return "xai";
}

export function aiBaseUrl(): string {
  const explicit = process.env.AI_BASE_URL?.trim().replace(/\/+$/, "");
  if (explicit) return explicit;
  return aiProvider() === "openai" ? DEFAULT_OPENAI_BASE : DEFAULT_XAI_BASE;
}

export function aiModel(): string {
  const explicit = process.env.AI_MODEL?.trim() || process.env.XAI_MODEL?.trim();
  if (explicit) return explicit;
  return aiProvider() === "openai" ? DEFAULT_OPENAI_MODEL : DEFAULT_XAI_MODEL;
}

export function aiConfigured(): boolean {
  return Boolean(aiApiKey());
}

/** Chat Completions URL for an OpenAI-compatible server (xAI, OpenAI, or custom). */
export function aiChatCompletionsUrl(): string {
  return `${aiBaseUrl()}/chat/completions`;
}

export function aiMissingKeyMessage(): string {
  return (
    "The Super Intelligent Secretary is turned on for this lodge, but no AI API key is configured. " +
    "Add your own key as AI_API_KEY (or XAI_API_KEY) in the instance .env and restart. " +
    "You can set AI_PROVIDER (xai, openai, or custom), AI_BASE_URL, and AI_MODEL if you are not using xAI's default. " +
    "LodgeWare does not ship a shared key or proxy. See docs/self-hosting.md."
  );
}
