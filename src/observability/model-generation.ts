import { type Attributes, type Span, SpanStatusCode, trace } from "@opentelemetry/api";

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
  const span = trace.getTracer(REASONIX_TRACER_NAME).startSpan(`reasonix.${args.phase}`, {
    attributes: buildModelGenerationAttributes(args),
  });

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
    "langfuse.observation.metadata.phase": args.phase,
  };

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
    attrs["langfuse.observation.metadata.hasThinking"] = true;
    attrs["langfuse.observation.metadata.thinkingChars"] = thinking.length;
  }

  const usage = usageDetails(args.usage);
  if (usage) {
    attrs["langfuse.observation.usage_details"] = JSON.stringify(usage);
    if (typeof usage.prompt === "number") attrs["gen_ai.usage.input_tokens"] = usage.prompt;
    if (typeof usage.completion === "number")
      attrs["gen_ai.usage.output_tokens"] = usage.completion;
  }

  for (const [key, value] of Object.entries(args.metadata ?? {})) {
    if (value !== undefined) {
      attrs[`langfuse.observation.metadata.${key}`] = value;
    }
  }
  if (args.metadata?.sessionName) {
    attrs["langfuse.session.id"] = String(args.metadata.sessionName);
  }

  return attrs;
}

function usageDetails(usage: ModelGenerationUsage | null | undefined) {
  if (!usage) return null;
  return {
    prompt: usage.promptTokens ?? 0,
    completion: usage.completionTokens ?? 0,
    total: usage.totalTokens ?? 0,
    prompt_cache_hit: usage.promptCacheHitTokens ?? 0,
    prompt_cache_miss: usage.promptCacheMissTokens ?? 0,
  };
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
