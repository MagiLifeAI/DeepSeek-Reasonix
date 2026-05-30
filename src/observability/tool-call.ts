import {
  type Attributes,
  type Context,
  type Span,
  SpanStatusCode,
  trace,
} from "@opentelemetry/api";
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
const TOOL_RESULT_ERROR_MESSAGE = "Tool returned ok:false";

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
      const semanticError = extractToolResultError(args.output);
      span.setAttributes(buildToolCallAttributes({ ...input, output: args.output }));
      span.setStatus(
        semanticError
          ? { code: SpanStatusCode.ERROR, message: semanticError.statusMessage }
          : { code: SpanStatusCode.OK },
      );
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
  const semanticError = extractToolResultError(input.output);
  const attrs: Attributes = {
    "langfuse.observation.type": "tool",
    "tool.name": input.toolName,
  };
  const metadataJson = buildLangfuseObservationMetadata({
    ...input.metadata,
    callId: input.callId,
    ...(semanticError
      ? {
          toolErrorCount: semanticError.errors.length,
          toolErrorCodes: uniqueDefined(semanticError.errors.map((error) => error.code)),
          toolErrorTargets: uniqueDefined(semanticError.errors.map((error) => error.target)),
          toolErrors: semanticError.errors,
        }
      : {}),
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
  if (semanticError) {
    attrs["langfuse.observation.level"] = "ERROR";
    attrs["langfuse.observation.status_message"] = semanticError.statusMessage;
  }
  return attrs;
}

type ToolResultDiagnostic = {
  code?: string;
  message?: string;
  target?: string;
};

type ToolResultError = {
  errors: ToolResultDiagnostic[];
  statusMessage: string;
};

export function extractToolResultError(output: unknown): ToolResultError | null {
  const value = parseToolResultOutput(output);
  if (!isRecord(value) || value.ok !== false) return null;

  const errors = readToolResultDiagnostics(value.errors);
  const fallbackMessage =
    readNonEmptyString(value.message) ??
    readNonEmptyString(value.error) ??
    TOOL_RESULT_ERROR_MESSAGE;

  return {
    errors,
    statusMessage: formatToolResultStatusMessage(errors[0], fallbackMessage),
  };
}

function parseToolResultOutput(output: unknown): unknown {
  if (typeof output !== "string") return output;
  const trimmed = output.trim();
  if (!trimmed.startsWith("{")) return output;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return output;
  }
}

function readToolResultDiagnostics(value: unknown): ToolResultDiagnostic[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => {
      if (!isRecord(entry)) return null;
      const diagnostic: ToolResultDiagnostic = {};
      const code = readNonEmptyString(entry.code);
      const message = readNonEmptyString(entry.message);
      const target = readNonEmptyString(entry.target);
      if (code) diagnostic.code = code;
      if (message) diagnostic.message = message;
      if (target) diagnostic.target = target;
      return diagnostic.code || diagnostic.message || diagnostic.target ? diagnostic : null;
    })
    .filter((entry): entry is ToolResultDiagnostic => entry !== null);
}

function formatToolResultStatusMessage(
  diagnostic: ToolResultDiagnostic | undefined,
  fallbackMessage: string,
) {
  if (!diagnostic) return fallbackMessage;

  const message = diagnostic.message ?? fallbackMessage;
  return diagnostic.code ? `[${diagnostic.code}] ${message}` : message;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readNonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function uniqueDefined(values: Array<string | undefined>) {
  return [...new Set(values.filter((value): value is string => value !== undefined))];
}

function jsonAttribute(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  try {
    return typeof value === "string" ? value : JSON.stringify(value);
  } catch {
    return JSON.stringify(String(value));
  }
}
