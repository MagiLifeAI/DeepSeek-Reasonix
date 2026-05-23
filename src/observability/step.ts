import {
  type Attributes,
  type Context,
  type Span,
  SpanStatusCode,
  context as otelContext,
  trace,
} from "@opentelemetry/api";
import { buildLangfuseObservationMetadata } from "./langfuse.js";

export type StepObservationInput = {
  context?: Context;
  iteration: number;
  metadata?: Record<string, string | number | boolean | undefined>;
  turn: number;
};

export type StepObservation = {
  context: Context;
  end: (args?: { output?: unknown }) => void;
  fail: (error: unknown, args?: { output?: unknown }) => void;
  span: Span;
};

const REASONIX_TRACER_NAME = "reasonix";

export function startStepObservation(input: StepObservationInput): StepObservation {
  const span = trace.getTracer(REASONIX_TRACER_NAME).startSpan(
    stepObservationName(input),
    {
      attributes: buildStepAttributes(input),
    },
    input.context,
  );
  const context = trace.setSpan(input.context ?? otelContext.active(), span);

  return {
    context,
    span,
    end: (args = {}) => {
      span.setAttributes(buildStepAttributes({ ...input, output: args.output }));
      span.setStatus({ code: SpanStatusCode.OK });
      span.end();
    },
    fail: (error, args = {}) => {
      const message = error instanceof Error ? error.message : String(error);
      span.recordException(error as Error);
      span.setStatus({ code: SpanStatusCode.ERROR, message });
      span.setAttributes({
        ...buildStepAttributes({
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

export function stepObservationName(
  input: Pick<StepObservationInput, "turn" | "iteration">,
): string {
  return `reasonix.step.${input.turn}.${input.iteration}`;
}

export function buildStepAttributes(
  input: StepObservationInput & { output?: unknown },
): Attributes {
  const attrs: Attributes = {
    "langfuse.observation.type": "span",
    "reasonix.iteration": input.iteration,
    "reasonix.turn": input.turn,
  };
  const metadataJson = buildLangfuseObservationMetadata({
    ...input.metadata,
    iteration: input.iteration,
    turn: input.turn,
  });
  if (metadataJson !== undefined) {
    attrs["langfuse.observation.metadata"] = metadataJson;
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
