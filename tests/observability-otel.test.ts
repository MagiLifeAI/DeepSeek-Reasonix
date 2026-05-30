import { describe, expect, test } from "vitest";
import { buildModelGenerationAttributes } from "../src/observability/model-generation.js";
import { buildStepAttributes, stepObservationName } from "../src/observability/step.js";
import { buildToolCallAttributes } from "../src/observability/tool-call.js";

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
    expect(observationMetadata(attrs)).toMatchObject({
      phase: "semantic_fold",
      reason: "history_fold",
    });
    expect(attrs["langfuse.session.id"]).toBe("space:session");
  });

  test("maps host trace metadata to standard Langfuse trace attributes", () => {
    const attrs = buildModelGenerationAttributes({
      phase: "main",
      model: "deepseek-chat",
      metadata: {
        sessionId: "session-1",
        userId: "user-1",
        traceName: "magi-agent.chat",
        spaceId: "space-1",
        docId: "doc-1",
        runId: "run-1",
      },
    });

    expect(attrs["session.id"]).toBe("session-1");
    expect(attrs["user.id"]).toBe("user-1");
    expect(attrs["langfuse.trace.name"]).toBe("magi-agent.chat");
    expect(observationMetadata(attrs)).toMatchObject({
      docId: "doc-1",
      runId: "run-1",
      spaceId: "space-1",
    });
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
    expect(observationMetadata(attrs)).toMatchObject({
      hasThinking: true,
      promptCacheHitRatio: 0.7,
      thinkingChars: 8,
    });
    expect(JSON.parse(String(attrs["langfuse.observation.usage_details"]))).toEqual({
      prompt: 10,
      completion: 5,
      total: 15,
      prompt_cache_hit: 7,
      prompt_cache_miss: 3,
      prompt_cache_hit_ratio: 0.7,
    });
    expect(attrs["gen_ai.usage.input_tokens"]).toBe(10);
    expect(attrs["gen_ai.usage.output_tokens"]).toBe(5);
    expect(attrs["reasonix.usage.prompt_cache_hit_tokens"]).toBe(7);
    expect(attrs["reasonix.usage.prompt_cache_miss_tokens"]).toBe(3);
    expect(attrs["reasonix.usage.prompt_cache_hit_ratio"]).toBe(0.7);
    expect(JSON.parse(String(attrs["langfuse.observation.cost_details"]))).toEqual({
      input: 0.0000004396,
      output: 0.0000014,
      total: 0.0000018396,
    });
  });

  test("maps tool call details to Langfuse tool observation attributes", () => {
    const attrs = buildToolCallAttributes({
      args: { path: "docs/courseware.html" },
      callId: "call-1",
      metadata: {
        operation: "chat",
        runId: "run-1",
        sessionId: "session-1",
        spaceId: "space-1",
        turn: 2,
      },
      output: "file content",
      toolName: "read_file",
    });

    expect(attrs["langfuse.observation.type"]).toBe("tool");
    expect(observationMetadata(attrs)).toMatchObject({
      callId: "call-1",
      toolName: "read_file",
    });
    expect(JSON.parse(String(attrs["langfuse.observation.input"]))).toEqual({
      path: "docs/courseware.html",
    });
    expect(attrs["langfuse.observation.output"]).toBe("file content");
    expect(observationMetadata(attrs)).toMatchObject({ runId: "run-1" });
    expect(attrs["tool.name"]).toBe("read_file");
    expect(attrs["tool.call.id"]).toBe("call-1");
  });

  test("marks ok:false tool results as Langfuse errors with structured diagnostics", () => {
    const attrs = buildToolCallAttributes({
      callId: "call-2",
      metadata: {
        operation: "chat",
        runId: "run-2",
        sessionId: "session-2",
      },
      output: JSON.stringify({
        ok: false,
        errors: [
          {
            code: "unit_student_markdown_id_mismatch",
            target: "unit_student.md",
            message: "unit_student.md 里的 docId 和当前会话 docId 不一致。",
          },
          {
            code: "mideo_compile_failed",
            target: "mideos/lesson.tsx",
            message: "metadata 类型不匹配。",
          },
        ],
      }),
      toolName: "publish_unit_student",
    });

    expect(attrs["langfuse.observation.level"]).toBe("ERROR");
    expect(attrs["langfuse.observation.status_message"]).toBe(
      "[unit_student_markdown_id_mismatch] unit_student.md 里的 docId 和当前会话 docId 不一致。",
    );
    expect(observationMetadata(attrs)).toMatchObject({
      toolErrorCount: 2,
      toolErrors: [
        {
          code: "unit_student_markdown_id_mismatch",
          target: "unit_student.md",
          message: "unit_student.md 里的 docId 和当前会话 docId 不一致。",
        },
        {
          code: "mideo_compile_failed",
          target: "mideos/lesson.tsx",
          message: "metadata 类型不匹配。",
        },
      ],
    });
  });

  test("maps loop step details to Langfuse span observation attributes", () => {
    expect(stepObservationName({ iteration: 1, turn: 2 })).toBe("reasonix.step.2.1");

    const attrs = buildStepAttributes({
      iteration: 1,
      metadata: {
        operation: "chat",
        runId: "run-1",
        sessionId: "session-1",
        turn: 2,
      },
      output: { completed: false },
      turn: 2,
    });

    expect(attrs["langfuse.observation.type"]).toBe("span");
    expect(observationMetadata(attrs)).toMatchObject({
      iteration: 1,
      runId: "run-1",
      turn: 2,
    });
    expect(attrs["reasonix.turn"]).toBe(2);
    expect(attrs["reasonix.iteration"]).toBe(1);
    expect(JSON.parse(String(attrs["langfuse.observation.output"]))).toEqual({
      completed: false,
    });
  });
});

function observationMetadata(attrs: Record<string, unknown>): Record<string, unknown> {
  const metadata = attrs["langfuse.observation.metadata"];
  expect(typeof metadata).toBe("string");
  return JSON.parse(String(metadata));
}
