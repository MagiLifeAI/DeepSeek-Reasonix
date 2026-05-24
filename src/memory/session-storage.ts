import type { ChatMessage } from "../types.js";
import {
  appendSessionMessage,
  loadSessionMeta,
  loadSessionMessages,
  rewriteSession,
  type SessionMeta,
} from "./session.js";

export interface SessionStorage {
  appendMessage(sessionName: string, message: ChatMessage): void | Promise<void>;
  rewriteMessages(sessionName: string, messages: ChatMessage[]): void | Promise<void>;
  loadMessages?(sessionName: string): ChatMessage[];
  loadMeta?(sessionName: string): SessionMeta;
}

export class FileSessionStorage implements SessionStorage {
  loadMessages(sessionName: string): ChatMessage[] {
    return loadSessionMessages(sessionName);
  }

  appendMessage(sessionName: string, message: ChatMessage): void {
    appendSessionMessage(sessionName, message);
  }

  rewriteMessages(sessionName: string, messages: ChatMessage[]): void {
    rewriteSession(sessionName, messages);
  }

  loadMeta(sessionName: string): SessionMeta {
    return loadSessionMeta(sessionName);
  }
}
