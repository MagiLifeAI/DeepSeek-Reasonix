import {
  type Attributes,
  type Context,
  type Span,
  SpanStatusCode,
  trace,
} from "@opentelemetry/api";
import { pricingFor } from "../telemetry/stats.js";
import { buildLangfuseObservationMetadata } from "./langfuse.js";

export type ModelRequestPhase = "main" | "semantic_fold" | "forced_summary";

export type ModelRequestMetadata = Record<string, string | number | boolean | undefined>;

export type ModelGenerationUsage = {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  promptCacheHitTokens?: number;
  promptCacheMissTokens?: number;
};

export type ModelGenerationAttributesInput = {
  phase: ModelRequestPhase;
  model: string;
  payload?: unknown;
  output?: unknown;
  usage?: ModelGenerationUsage | null;
  metadata?: ModelRequestMetadata;
  context?: Context;
};

export type ModelGenerationObservation = {
  end: (args?: {
    output?: unknown;
    usage?: ModelGenerationUsage | null;
    metadata?: ModelRequestMetadata;
  }) => void;
  fail: (error: unknown, args?: { output?: unknown; metadata?: ModelRequestMetadata }) => void;
  span: Span;
};

const REASONIX_TRACER_NAME = "reasonix";

export function startModelGenerationObservation(
  args: ModelGenerationAttributesInput,
): ModelGenerationObservation {
  const span = trace.getTracer(REASONIX_TRACER_NAME).startSpan(
    `reasonix.generation.${args.phase}`,
    {
      attributes: buildModelGenerationAttributes(args),
    },
    args.context,
  );

  return {
    span,
    end: (endArgs = {}) => {
      span.setAttributes(
        buildModelGenerationAttributes({
          phase: args.phase,
          model: args.model,
          output: endArgs.output,
          usage: endArgs.usage,
          metadata: endArgs.metadata,
        }),
      );
      span.end();
    },
    fail: (error, failArgs = {}) => {
      const message = error instanceof Error ? error.message : String(error);
      span.setStatus({ code: SpanStatusCode.ERROR, message });
      span.setAttributes({
        ...buildModelGenerationAttributes({
          phase: args.phase,
          model: args.model,
          output: failArgs.output ?? { error: message },
          metadata: failArgs.metadata,
        }),
        "langfuse.observation.level": "ERROR",
        "langfuse.observation.status_message": message,
      });
      span.end();
    },
  };
}

export function buildModelGenerationAttributes(args: ModelGenerationAttributesInput): Attributes {
  const attrs: Attributes = {
    "gen_ai.system": "deepseek",
    "gen_ai.operation.name": "chat",
    "gen_ai.request.model": args.model,
    "langfuse.observation.type": "generation",
    "langfuse.observation.model.name": args.model,
  };
  const metadata: ModelRequestMetadata = { ...args.metadata, phase: args.phase };

  const input = jsonAttribute(args.payload);
  if (input !== undefined) {
    attrs["langfuse.observation.input"] = input;
    attrs["gen_ai.prompt"] = input;
  }

  const normalizedOutput = normalizeGenerationOutput(args.output);
  const thinking = generationThinkingText(normalizedOutput);
  const output = jsonAttribute(normalizedOutput);
  if (output !== undefined) {
    attrs["langfuse.observation.output"] = output;
    attrs["gen_ai.completion"] = output;
  }
  if (thinking) {
    metadata.hasThinking = true;
    metadata.thinkingChars = thinking.length;
  }

  const usage = usageDetails(args.usage);
  if (usage) {
    attrs["langfuse.observation.usage_details"] = JSON.stringify(usage);
    if (typeof usage.prompt === "number") attrs["gen_ai.usage.input_tokens"] = usage.prompt;
    if (typeof usage.completion === "number")
      attrs["gen_ai.usage.output_tokens"] = usage.completion;
    attrs["reasonix.usage.prompt_cache_hit_tokens"] = usage.prompt_cache_hit;
    attrs["reasonix.usage.prompt_cache_miss_tokens"] = usage.prompt_cache_miss;
    attrs["reasonix.usage.prompt_cache_hit_ratio"] = usage.prompt_cache_hit_ratio;
    metadata.promptCacheHitRatio = usage.prompt_cache_hit_ratio;
  }
  const cost = costDetails(args.model, args.usage);
  if (cost) {
    attrs["langfuse.observation.cost_details"] = JSON.stringify(cost);
  }

  const metadataJson = buildLangfuseObservationMetadata(metadata);
  if (metadataJson !== undefined) {
    attrs["langfuse.observation.metadata"] = metadataJson;
  }
  if (args.metadata?.sessionId) {
    attrs["session.id"] = String(args.metadata.sessionId);
  }
  if (args.metadata?.userId) {
    attrs["user.id"] = String(args.metadata.userId);
  }
  if (args.metadata?.traceName) {
    attrs["langfuse.trace.name"] = String(args.metadata.traceName);
  }
  if (args.metadata?.sessionName) {
    attrs["langfuse.session.id"] = String(args.metadata.sessionName);
  }

  return attrs;
}

function costDetails(model: string, usage: ModelGenerationUsage | null | undefined) {
  if (!usage) return null;
  const pricing = pricingFor(model);
  if (!pricing) return null;
  const input =
    ((usage.promptCacheHitTokens ?? 0) * pricing.inputCacheHit +
      (usage.promptCacheMissTokens ?? 0) * pricing.inputCacheMiss) /
    1_000_000;
  const output = ((usage.completionTokens ?? 0) * pricing.output) / 1_000_000;
  const total = input + output;
  if (total <= 0) return null;
  return {
    input: roundCost(input),
    output: roundCost(output),
    total: roundCost(total),
  };
}

function roundCost(value: number): number {
  return Math.round(value * 1e12) / 1e12;
}

function usageDetails(usage: ModelGenerationUsage | null | undefined) {
  if (!usage) return null;
  const promptCacheHit = usage.promptCacheHitTokens ?? 0;
  const promptCacheMiss = usage.promptCacheMissTokens ?? 0;
  const promptCacheTotal = promptCacheHit + promptCacheMiss;
  return {
    prompt: usage.promptTokens ?? 0,
    completion: usage.completionTokens ?? 0,
    total: usage.totalTokens ?? 0,
    prompt_cache_hit: promptCacheHit,
    prompt_cache_miss: promptCacheMiss,
    prompt_cache_hit_ratio:
      promptCacheTotal > 0 ? roundRatio(promptCacheHit / promptCacheTotal) : 0,
  };
}

function roundRatio(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function jsonAttribute(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  try {
    return JSON.stringify(value);
  } catch {
    return JSON.stringify(String(value));
  }
}

function normalizeGenerationOutput(output: unknown): unknown {
  if (!isRecord(output)) return output;

  const thinking = generationThinkingText(output);
  if (!thinking) return output;

  return {
    ...output,
    reasoning_content: thinking,
    reasoningContent: thinking,
    thinking,
  };
}

function generationThinkingText(output: unknown): string | undefined {
  if (!isRecord(output)) return undefined;

  const thinking =
    firstString(output.reasoningContent) ??
    firstString(output.reasoning_content) ??
    firstString(output.thinking);

  return thinking && thinking.length > 0 ? thinking : undefined;
}

function firstString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
