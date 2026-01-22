/**
 * Preference evaluation engine
 * Responsible ONLY for evaluating preferences against routes
 * Returns penalties and explanations
 * No routing logic, no UI logic, no Mapbox calls
 */

import { Preference } from './preferenceStore'

export type PreferenceEvaluationResult = {
  /** Sum of all applied preference penalties (0-1 range typically) */
  penaltyScore: number

  /** List of preference rules that were applied */
  applied: string[]

  /** Preferences that were overridden and why */
  overridden: Array<{
    rule: string
    reason: string
  }>

  /** Breakdown for debugging */
  breakdown: Map<string, { penalty: number; explanation: string }>
}

/**
 * Evaluate a candidate route against preferences
 * Returns penalties and explanations
 *
 * PURE FUNCTION: takes preferences and route characteristics, returns evaluation
 * Does NOT modify preferences or state
 */
export function evaluatePreferences(
  preferences: Preference[],
  routeCharacteristics: {
    baseETAMinutes: number
    likelyTolled: boolean
    mainlyHighway: boolean
    hasTraffic: boolean
    isShortestPath: boolean
    destinationHasPaidParking: boolean
  }
): PreferenceEvaluationResult {
  const applied: string[] = []
  const overridden: Array<{ rule: string; reason: string }> = []
  const breakdown = new Map<string, { penalty: number; explanation: string }>()

  let totalPenalty = 0

  for (const pref of preferences) {
    if (pref.confidence <= 0) continue

    const { violation, penalty } = checkPreferenceViolation(
      pref,
      routeCharacteristics
    )

    if (violation) {
      const etaIncrease = Math.round(routeCharacteristics.baseETAMinutes * penalty)

      // Check if override is justified (>30% increase)
      const percentIncrease = penalty
      if (percentIncrease > 0.3) {
        overridden.push({
          rule: pref.rule,
          reason: 'eta_too_high', // 30%+ ETA increase
        })
        breakdown.set(pref.rule, {
          penalty: penalty,
          explanation: `Overridden: would add ${etaIncrease}min (>${Math.round(percentIncrease * 100)}%)`,
        })
      } else {
        // Apply the penalty
        applied.push(pref.rule)
        totalPenalty += penalty * pref.strength * pref.confidence
        breakdown.set(pref.rule, {
          penalty: penalty,
          explanation: `Applied: adds ${etaIncrease}min (${Math.round(percentIncrease * 100)}%)`,
        })
      }
    }
  }

  return {
    penaltyScore: totalPenalty,
    applied,
    overridden,
    breakdown,
  }
}

/**
 * Check if a preference is violated by the route
 * Returns: { violation: boolean, penalty: 0-1 range }
 */
function checkPreferenceViolation(
  pref: Preference,
  route: {
    baseETAMinutes: number
    likelyTolled: boolean
    mainlyHighway: boolean
    hasTraffic: boolean
    isShortestPath: boolean
    destinationHasPaidParking: boolean
  }
): { violation: boolean; penalty: number } {
  switch (pref.rule) {
    case 'avoid_tolls':
      return {
        violation: route.likelyTolled,
        penalty: 0.15, // 15% ETA increase typical
      }

    case 'prefer_highways':
      return {
        violation: !route.mainlyHighway,
        penalty: 0.2, // 20% ETA increase typical
      }

    case 'avoid_traffic':
      return {
        violation: route.hasTraffic,
        penalty: 0.25, // 25% ETA increase typical
      }

    case 'prefer_scenic':
      return {
        violation: route.isShortestPath,
        penalty: 0.3, // 30% ETA increase typical
      }

    case 'avoid_parking_fees':
      return {
        violation: route.destinationHasPaidParking,
        penalty: 0.1, // 10% ETA increase (minor impact)
      }

    default:
      return { violation: false, penalty: 0 }
  }
}

/**
 * Get user-friendly explanation of a preference
 */
export function getPreferenceExplanation(rule: string): string {
  const explanations: Record<string, string> = {
    avoid_tolls: 'avoid tolls',
    prefer_highways: 'prefer highways',
    avoid_traffic: 'avoid traffic',
    prefer_scenic: 'take scenic routes',
    avoid_parking_fees: 'avoid paid parking',
  }
  return explanations[rule] || rule
}

/**
 * Get override explanation
 */
export function getOverrideExplanation(
  rule: string,
  reason: string,
  etaIncreasedByMinutes: number
): string {
  if (reason === 'eta_too_high') {
    return `Avoiding ${getPreferenceExplanation(rule)} adds ${etaIncreasedByMinutes} minutes, so I'm skipping that preference this time.`
  }
  return `I'm overriding the preference to ${getPreferenceExplanation(rule)} due to ${reason}.`
}
