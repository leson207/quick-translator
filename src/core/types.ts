// The shapes that pass between a provider, the translator and the UI.

export interface TextRequest {
  text: string;
  from: string;
  to: string;
}

export interface DictionaryEntry {
  pos: string;
  terms: string[];
}

export interface Translation {
  text: string;
  reading: string; // pronunciation of the translation
  sourceReading: string;
  source: string; // detected language, '' when unknown
  entries: DictionaryEntry[];
}

export interface CardTranslation extends Translation {
  to: string;
  truncated: boolean;
}

export interface BatchRequest {
  texts: string[]; // each a single line
  from: string;
  to: string;
}

export interface Batch {
  translations: string[];
  detected: string[]; // one language per text
}

export interface FetchOptions {
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  timeoutMs?: number;
}

export type Provider<Input, Output> = (input: Input, options?: FetchOptions) => Promise<Output>;
