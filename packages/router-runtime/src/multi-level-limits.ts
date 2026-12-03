import type { MultiLevelRouterConnectionDefinition } from './multi-level-types.js'

export const MAX_PENDING_LEGACY_ROUTES = 32

/** The parts of a managed connection that decide which addresses exist. */
export interface MultiLevelAddressRange {
  readonly definition: MultiLevelRouterConnectionDefinition
  readonly effectiveSourceCount: number | null
  readonly effectiveDestinationCount: number | null
}

/**
 * The highest source address in use: what the router loaded, else the setting. A blank setting
 * on a router that has not connected yet allows any address, because its size is not known.
 */
export function sourceMaximum(range: MultiLevelAddressRange): number {
  return range.effectiveSourceCount ?? range.definition.sourceLimit ?? 65_536
}

export function destinationMaximum(range: MultiLevelAddressRange): number {
  return range.effectiveDestinationCount ?? range.definition.destinationLimit ?? 65_536
}
