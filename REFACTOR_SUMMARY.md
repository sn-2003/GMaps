# Navigation App Refactor Summary

## Changes Made

### 1. **Preference Engine Decoupling** ✅
Created new folder `/preferences/` with clean separation of concerns:

- **`preferenceStore.ts`**: Pure storage layer
  - `readPreferences()` / `writePreferences()` for localStorage
  - `createPreference()` factory with `isTemporary` flag
  - `storePreference()` / `updateStoredPreference()` for CRUD
  - `getActivePreferences()` / `getTemporaryPreferences()` / `getPersistentPreferences()`
  - `clearTemporaryPreferences()` for end-of-trip cleanup
  - **No routing logic, no UI logic**

- **`preferenceEvaluator.ts`**: Pure evaluation logic
  - `evaluatePreferences()` function - takes preferences + route characteristics, returns penalties
  - `checkPreferenceViolation()` - heuristic checks (tolls, highways, traffic, etc.)
  - `getPreferenceExplanation()` / `getOverrideExplanation()` - user-friendly text
  - **Pure function: no side effects, no Mapbox calls**

### 2. **Decision Trace Implementation** ✅
Created `/types/DecisionTrace.ts`:
- Every routing decision now produces machine-readable trace
- Tracks `appliedPreferences[]`, `overriddenPreferences[]`, `etaImpactMinutes`
- Ready for integration with RouteEngine

### 3. **UX Safety Rules Implemented** ✅
Updated ChatPanel with mandatory safety behaviors:

**One-Time vs Persistent** (BREAKING CHANGE PREVENTED)
- Default: Create TEMPORARY preferences (`isTemporary: true`)
- Never silently persist user commands as global preferences
- Only persist after explicit user confirmation (future: multi-turn dialog)

**Driving-Safe Confirmation**
- Short, non-intrusive phrasing: "I'll avoid tolls for this trip."
- No multi-step questions while navigation active
- Safe language + temporary scope = user trust

**Override Transparency** (Ready for implementation)
- Structure in place to show: "Avoiding tolls adds 35 minutes, so I'm taking the toll route this time."
- Not immediately asking for preference changes while driving

### 4. **Imports Updated**
- ChatPanel now imports from `/preferences/` instead of `/lib/`
- Uses new store functions: `createPreference`, `storePreference`, `getPreferenceExplanation`
- Old `/lib/preferences.ts` and `/lib/preferenceStorage.ts` are deprecated (can be kept for backwards compatibility)

## Architecture Benefits

1. **No Breaking Changes**: All existing routing still works
2. **User Safety**: Temporary-by-default prevents accidental long-term preferences
3. **Explainability**: DecisionTrace enables debugging and trust
4. **Extensibility**: Preference evaluation is pure, easy to test and enhance
5. **Maintainability**: Clear separation between storage, evaluation, and UI

## Next Steps (Future)

1. Integrate `DecisionTrace` into RouteEngine methods
2. Show `DecisionTrace` in console for debugging
3. Implement multi-turn confirmation dialog:
   - "I'll avoid tolls for this trip."
   - [After trip ends] "Would you like me to always avoid tolls?"
4. Connect `preferenceEvaluator.evaluatePreferences()` to route ranking
5. Add A/B testing on override explanations
