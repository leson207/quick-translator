// Every message to the background, and what comes back. Both sides use these
// types, so a changed field fails the build instead of failing on a page.
import type { Batch, CardTranslation } from './types.js';

export interface Requests {
  translate: {
    request: { text: string; from: string; to: string; alternate: string | null };
    response: { result: CardTranslation };
  };
  'translate-batch': { request: { texts: string[]; to: string }; response: { result: Batch } };
  'translate-page': { request: Record<never, never>; response: { ok: boolean } };
  'page-state': { request: Record<never, never>; response: { shown: boolean } };
}

export type MessageType = keyof Requests;
export type Message = { [T in MessageType]: { type: T } & Requests[T]['request'] }[MessageType];
export type Reply<T extends MessageType> = Requests[T]['response'] | { error: string };

// What the popup is opened with when there is no card on the page.
export interface Handoff {
  text: string;
  hint: string;
}

// async, so that a dead extension context rejects instead of throwing.
export async function ask<T extends MessageType>(type: T, request: Requests[T]['request']): Promise<Reply<T> | undefined> {
  return chrome.runtime.sendMessage({ type, ...request });
}
