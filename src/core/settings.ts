// target: the language you read. alternate: where text already in it goes.
export interface Settings {
  target: string;
  alternate: string;
}

interface Reader {
  get(keys: string[]): Promise<Record<string, unknown>>;
}

interface Writer {
  set(items: Partial<Settings>): Promise<void>;
}

const DEFAULTS: Settings = { target: 'vi', alternate: 'en' };

const stored = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

export async function loadSettings(storage: Reader = chrome.storage.local): Promise<Settings> {
  const saved = await storage.get(['target', 'alternate', 'tl']);
  return {
    target: stored(saved['target']) ?? stored(saved['tl']) ?? DEFAULTS.target, // "tl" is the 1.x key
    alternate: stored(saved['alternate']) ?? DEFAULTS.alternate,
  };
}

// async, so that a dead extension context rejects instead of throwing.
export const saveSettings = async (patch: Partial<Settings>, storage: Writer = chrome.storage.local) =>
  storage.set(patch);

// Which setting a manual language choice should update, if any.
export function rememberChoice(settings: Settings, picked: string, detected: string): Partial<Settings> {
  if (picked === detected) return {};
  return detected === settings.target ? { alternate: picked } : { target: picked };
}
