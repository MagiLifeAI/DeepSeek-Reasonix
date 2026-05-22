import { describe, expect, test } from "vitest";
import { buildModelGenerationAttributes } from "../src/observability/model-generation.js";

describe("model generation OTel attributes", () => {
  test("maps model request details to GenAI and Langfuse attributes", () => {
    const attrs = buildModelGenerationAttributes({
      phase: "semantic_fold",
      model: "deepseek-v4-flash",
      payload: {
        model: "deepseek-v4-flash",
        messages: [{ role: "user", content: "summarize" }],
        reasoning_effort: "high",
        stream: false,
      },
      metadata: { reason: "history_fold", sessionName: "space:session" },
    });

    expect(attrs["gen_ai.system"]).toBe("deepseek");
    expect(attrs["gen_ai.request.model"]).toBe("deepseek-v4-flash");
    expect(attrs["gen_ai.operation.name"]).toBe("chat");
    expect(attrs["langfuse.observation.type"]).toBe("generation");
    expect(JSON.parse(String(attrs["langfuse.observation.input"]))).toEqual({
      model: "deepseek-v4-flash",
      messages: [{ role: "user", content: "summarize" }],
      reasoning_effort: "high",
      stream: false,
    });
    expect(attrs["langfuse.observation.metadata.phase"]).toBe("semantic_fold");
    expect(attrs["langfuse.observation.metadata.reason"]).toBe("history_fold");
    expect(attrs["langfuse.session.id"]).toBe("space:session");
  });

  test("maps output and token usage to Langfuse attributes", () => {
    const attrs = buildModelGenerationAttributes({
      phase: "main",
      model: "deepseek-reasoner",
      output: {
        content: "done",
        reasoningContent: "thinking",
        toolCalls: [],
      },
      usage: {
        promptTokens: 10,
        completionTokens: 5,
        totalTokens: 15,
        promptCacheHitTokens: 7,
        promptCacheMissTokens: 3,
      },
    });

    expect(JSON.parse(String(attrs["langfuse.observation.output"]))).toEqual({
      content: "done",
      reasoning_content: "thinking",
      reasoningContent: "thinking",
      thinking: "thinking",
      toolCalls: [],
    });
    expect(attrs["langfuse.observation.metadata.hasThinking"]).toBe(true);
    expect(attrs["langfuse.observation.metadata.thinkingChars"]).toBe(8);
    expect(JSON.parse(String(attrs["langfuse.observation.usage_details"]))).toEqual({
      prompt: 10,
      completion: 5,
      total: 15,
      prompt_cache_hit: 7,
      prompt_cache_miss: 3,
    });
    expect(attrs["gen_ai.usage.input_tokens"]).toBe(10);
    expect(attrs["gen_ai.usage.output_tokens"]).toBe(5);
  });
});
