import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  DEFAULT_OPENAI_BASE,
  DEFAULT_OPENAI_MODEL,
  DEFAULT_XAI_BASE,
  DEFAULT_XAI_MODEL,
  aiApiKey,
  aiBaseUrl,
  aiChatCompletionsUrl,
  aiConfigured,
  aiModel,
  aiProvider,
} from "../src/lib/ai-provider";

const KEYS = [
  "AI_API_KEY",
  "XAI_API_KEY",
  "AI_PROVIDER",
  "AI_BASE_URL",
  "AI_MODEL",
  "XAI_MODEL",
] as const;

const saved: Record<string, string | undefined> = {};
for (const k of KEYS) saved[k] = process.env[k];

function clear() {
  for (const k of KEYS) delete process.env[k];
}

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("AI bring-your-own-key defaults", () => {
  it("is unconfigured and uses the public xAI endpoint when no key is set", () => {
    clear();
    assert.equal(aiApiKey(), "");
    assert.equal(aiConfigured(), false);
    assert.equal(aiProvider(), "xai");
    assert.equal(aiBaseUrl(), DEFAULT_XAI_BASE);
    assert.equal(aiModel(), DEFAULT_XAI_MODEL);
    assert.equal(aiChatCompletionsUrl(), `${DEFAULT_XAI_BASE}/chat/completions`);
  });

  it("prefers AI_API_KEY over the XAI_API_KEY alias", () => {
    clear();
    process.env.XAI_API_KEY = "legacy-alias";
    process.env.AI_API_KEY = "preferred";
    assert.equal(aiApiKey(), "preferred");
    assert.equal(aiConfigured(), true);
  });

  it("accepts the XAI_API_KEY alias when AI_API_KEY is empty", () => {
    clear();
    process.env.XAI_API_KEY = "legacy-alias";
    assert.equal(aiApiKey(), "legacy-alias");
  });

  it("uses OpenAI defaults when AI_PROVIDER=openai and no base or model is set", () => {
    clear();
    process.env.AI_PROVIDER = "openai";
    process.env.AI_API_KEY = "sk-test";
    assert.equal(aiProvider(), "openai");
    assert.equal(aiBaseUrl(), DEFAULT_OPENAI_BASE);
    assert.equal(aiModel(), DEFAULT_OPENAI_MODEL);
  });

  it("honors a custom OpenAI-compatible base URL and model", () => {
    clear();
    process.env.AI_PROVIDER = "custom";
    process.env.AI_API_KEY = "local-key";
    process.env.AI_BASE_URL = "http://127.0.0.1:8080/v1/";
    process.env.AI_MODEL = "local-model";
    assert.equal(aiProvider(), "custom");
    assert.equal(aiBaseUrl(), "http://127.0.0.1:8080/v1");
    assert.equal(aiModel(), "local-model");
    assert.equal(aiChatCompletionsUrl(), "http://127.0.0.1:8080/v1/chat/completions");
  });

  it("does not point at a bundled or Ilion-hosted proxy", () => {
    clear();
    const url = aiBaseUrl().toLowerCase();
    assert.equal(url.startsWith("https://api.x.ai/"), true);
    assert.doesNotMatch(url, /ilionit/);
    assert.doesNotMatch(url, /lodgeware\.ilionit/);
  });
});
