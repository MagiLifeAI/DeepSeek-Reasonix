export class DeferredToolCallError extends Error {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly toolArgs: string;
  readonly payload: unknown;

  constructor(input: {
    toolArgs: string;
    toolCallId: string;
    toolName: string;
    payload?: unknown;
  }) {
    super(`deferred tool call: ${input.toolName} (${input.toolCallId})`);
    this.name = "DeferredToolCallError";
    this.toolCallId = input.toolCallId;
    this.toolName = input.toolName;
    this.toolArgs = input.toolArgs;
    this.payload = input.payload;
  }
}

export function isDeferredToolCallError(value: unknown): value is DeferredToolCallError {
  return value instanceof DeferredToolCallError;
}
