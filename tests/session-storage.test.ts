import { describe, expect, it, vi } from "vitest";
import { DeepSeekClient } from "../src/client.js";
import { CacheFirstLoop } from "../src/loop.js";
import { ImmutablePrefix } from "../src/memory/runtime.js";
import type { ChatMessage } from "../src/types.js";

describe("CacheFirstLoop session storage", () => {
  it("uses injected storage for persistence instead of the default JSONL store", async () => {
    const appended: ChatMessage[] = [];
    const storage = {
      appendMessage: vi.fn(async (_sessionName: string, message: ChatMessage) => {
        appended.push(message);
      }),
      rewriteMessages: vi.fn(async () => {}),
    };

    const loop = new CacheFirstLoop({
      client: new DeepSeekClient({ apiKey: "test", baseUrl: "https://example.invalid" }),
      initialSessionMessages: [{ role: "user", content: "历史问题" }],
      prefix: new ImmutablePrefix({ system: "测试系统提示" }),
      session: "session-1",
      sessionStorage: storage,
    });

    expect(loop.resumedMessageCount).toBe(1);

    await loop.appendAndPersist({ role: "user", content: "新问题" });

    expect(storage.appendMessage).toHaveBeenCalledWith("session-1", {
      role: "user",
      content: "新问题",
    });
    expect(appended).toEqual([{ role: "user", content: "新问题" }]);
  });
});
