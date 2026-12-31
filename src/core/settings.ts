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
  const target = stored(saved['target']) ?? stored(saved['tl']) ?? DEFAULTS.target; // "tl" is the 1.x key
  const alternate = stored(saved['alternate']) ?? DEFAULTS.alternate;
  if (alternate !== target) return { target, alternate };
  // Older versions could save the same language twice, which leaves no second language.
  return { target, alternate: target === DEFAULTS.alternate ? DEFAULTS.target : DEFAULTS.alternate };
}

// async, so that a dead extension context rejects instead of throwing.
export const saveSettings = async (patch: Partial<Settings>, storage: Writer = chrome.storage.local) =>
  storage.set(patch);

// Which settings a manual language choice should update, if any. Picking the
// second language as the target swaps the two, so they always differ.
export function rememberChoice(settings: Settings, picked: string, detected: string): Partial<Settings> {
  if (picked === detected) return {};
  if (detected === settings.target) return { alternate: picked };
  return picked === settings.alternate ? { target: picked, alternate: settings.target } : { target: picked };
}
