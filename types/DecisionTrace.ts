/**
 * Machine-readable explanation of routing decisions
 * Every route modification must produce a DecisionTrace
 */
export type DecisionTrace = {
  /** List of preference rules that were applied to this route */
  appliedPreferences: string[]

  /** Preferences that were overridden and why */
  overriddenPreferences: Array<{
    rule: string
    reason: string // e.g., "toll_unavoidable", "eta_too_high", "user_rejected"
  }>

  /** Total ETA impact from applying preferences (in minutes) */
  etaImpactMinutes: number

  /** Timestamp of the decision */
  timestamp: number

  /** Optional: detailed breakdown for debugging */
  debug?: {
    baseETAMinutes: number
    adjustedETAMinutes: number
    penaltyScores: Record<string, number>
  }
}
