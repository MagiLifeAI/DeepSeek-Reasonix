import { type Attributes, type Context, type Span, SpanStatusCode, trace } from "@opentelemetry/api";
import { buildLangfuseObservationMetadata } from "./langfuse.js";

export type ToolCallObservationInput = {
  args?: unknown;
  callId?: string;
  context?: Context;
  metadata?: Record<string, string | number | boolean | undefined>;
  toolName: string;
};

export type ToolCallObservation = {
  end: (args?: { output?: unknown }) => void;
  fail: (error: unknown, args?: { output?: unknown }) => void;
  span: Span;
};

const REASONIX_TRACER_NAME = "reasonix";

export function startToolCallObservation(input: ToolCallObservationInput): ToolCallObservation {
  const span = trace.getTracer(REASONIX_TRACER_NAME).startSpan(
    `reasonix.tool.${input.toolName || "unknown"}`,
    {
      attributes: buildToolCallAttributes(input),
    },
    input.context,
  );

  return {
    span,
    end: (args = {}) => {
      span.setAttributes(buildToolCallAttributes({ ...input, output: args.output }));
      span.setStatus({ code: SpanStatusCode.OK });
      span.end();
    },
    fail: (error, args = {}) => {
      const message = error instanceof Error ? error.message : String(error);
      span.recordException(error as Error);
      span.setStatus({ code: SpanStatusCode.ERROR, message });
      span.setAttributes({
        ...buildToolCallAttributes({
          ...input,
          output: args.output ?? { error: message },
        }),
        "langfuse.observation.level": "ERROR",
        "langfuse.observation.status_message": message,
      });
      span.end();
    },
  };
}

export function buildToolCallAttributes(
  input: ToolCallObservationInput & { output?: unknown },
): Attributes {
  const attrs: Attributes = {
    "langfuse.observation.type": "tool",
    "tool.name": input.toolName,
  };
  const metadataJson = buildLangfuseObservationMetadata({
    ...input.metadata,
    callId: input.callId,
    toolName: input.toolName,
  });
  if (metadataJson !== undefined) {
    attrs["langfuse.observation.metadata"] = metadataJson;
  }
  if (input.callId) {
    attrs["tool.call.id"] = input.callId;
  }
  const inputJson = jsonAttribute(input.args);
  if (inputJson !== undefined) {
    attrs["langfuse.observation.input"] = inputJson;
  }
  const outputJson = jsonAttribute(input.output);
  if (outputJson !== undefined) {
    attrs["langfuse.observation.output"] = outputJson;
  }
  return attrs;
}

function jsonAttribute(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  try {
    return typeof value === "string" ? value : JSON.stringify(value);
  } catch {
    return JSON.stringify(String(value));
  }
}
