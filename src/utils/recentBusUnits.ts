const RECENT_BUS_UNITS_KEY = 'abliner_recent_bus_units';
const MAX_RECENT_BUS_UNITS = 10;

export const DEFAULT_RECENT_BUS_UNITS: string[] = ['Bus L2021', 'Shop Use'];

function dedupeCaseInsensitive(items: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of items) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

/**
 * Returns recently used Stock OUT Bus Units / Notes from localStorage,
 * seeded with default examples if none are saved yet.
 */
export function getRecentBusUnits(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_BUS_UNITS_KEY);
    if (!raw) {
      return [...DEFAULT_RECENT_BUS_UNITS];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [...DEFAULT_RECENT_BUS_UNITS];
    }
    const cleaned = dedupeCaseInsensitive(
      parsed.filter((item): item is string => typeof item === 'string')
    );
    return cleaned.length > 0 ? cleaned.slice(0, MAX_RECENT_BUS_UNITS) : [...DEFAULT_RECENT_BUS_UNITS];
  } catch {
    return [...DEFAULT_RECENT_BUS_UNITS];
  }
}

/**
 * Saves a newly used Bus Unit / Note to the top of the recent list in localStorage.
 */
export function saveRecentBusUnit(note: string): string[] {
  const trimmed = note.trim();
  const current = getRecentBusUnits();
  if (!trimmed) return current;

  const updated = dedupeCaseInsensitive([trimmed, ...current]).slice(0, MAX_RECENT_BUS_UNITS);
  try {
    localStorage.setItem(RECENT_BUS_UNITS_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors
  }
  return updated;
}
