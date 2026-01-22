/**
 * Preference storage layer
 * Responsible ONLY for reading/writing preferences to localStorage
 * No routing logic, no UI logic
 */

export type Preference = {
  id: string
  rule: string // e.g., "avoid_tolls", "prefer_highways"
  strength: number // 0–1, determines weight
  confidence: number // 0–1, increases with confirmations
  context?: string[] // optional routing context
  overridable: boolean
  isTemporary: boolean // true = this-trip-only, false = persistent
  createdAt: number
  updatedAt: number
}

const STORAGE_KEY = 'nav_preferences'

/**
 * Read all preferences from localStorage
 */
export function readPreferences(): Preference[] {
  if (typeof window === 'undefined') return []

  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    return stored ? JSON.parse(stored) : []
  } catch (error) {
    console.error('[v0] Error reading preferences:', error)
    return []
  }
}

/**
 * Write preferences to localStorage
 */
export function writePreferences(prefs: Preference[]): void {
  if (typeof window === 'undefined') return

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
  } catch (error) {
    console.error('[v0] Error writing preferences:', error)
  }
}

/**
 * Create a new preference object
 */
export function createPreference(
  rule: string,
  isTemporary: boolean = true,
  context?: string[]
): Preference {
  return {
    id: `pref-${Date.now()}`,
    rule,
    strength: 0.5,
    confidence: 0.2, // starts low
    context,
    overridable: true,
    isTemporary,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }
}

/**
 * Add a new preference or update existing rule
 */
export function storePreference(pref: Preference): void {
  const prefs = readPreferences()
  const existingIndex = prefs.findIndex((p) => p.rule === pref.rule)

  if (existingIndex >= 0) {
    prefs[existingIndex] = pref
  } else {
    prefs.push(pref)
  }

  writePreferences(prefs)
}

/**
 * Update a specific preference by ID
 */
export function updateStoredPreference(
  id: string,
  updates: Partial<Preference>
): void {
  const prefs = readPreferences()
  const index = prefs.findIndex((p) => p.id === id)

  if (index >= 0) {
    prefs[index] = { ...prefs[index], ...updates, updatedAt: Date.now() }
    writePreferences(prefs)
  }
}

/**
 * Remove a preference by ID
 */
export function removeStoredPreference(id: string): void {
  const prefs = readPreferences().filter((p) => p.id !== id)
  writePreferences(prefs)
}

/**
 * Clear all preferences
 */
export function clearAllPreferences(): void {
  writePreferences([])
}

/**
 * Get only active preferences (confidence > 0)
 */
export function getActivePreferences(): Preference[] {
  return readPreferences().filter((p) => p.confidence > 0)
}

/**
 * Get only persistent (non-temporary) preferences
 */
export function getPersistentPreferences(): Preference[] {
  return readPreferences().filter((p) => !p.isTemporary && p.confidence > 0)
}

/**
 * Get only temporary (this-trip-only) preferences
 */
export function getTemporaryPreferences(): Preference[] {
  return readPreferences().filter((p) => p.isTemporary)
}

/**
 * Clear all temporary preferences (end of trip)
 */
export function clearTemporaryPreferences(): void {
  const prefs = readPreferences().filter((p) => !p.isTemporary)
  writePreferences(prefs)
}
