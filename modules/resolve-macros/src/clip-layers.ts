export const clipLayers = ["IDT", "ADJ"] as const;
export type ClipLayer = (typeof clipLayers)[number];
export const layerChoice = (layer: ClipLayer) => "clip-layer:" + layer;
export const boundLayer = (id: string) => clipLayers.find(layer => layerChoice(layer) === id);
export type LayerView = {
  graph: string;
  active: ClipLayer | null;
  available: ClipLayer[];
  message: string;
  /** Every layer of the clip's node stack by name, in order, when the Color page shows them. */
  names?: string[];
};
export const unknownLayer = (message: string): LayerView => ({ graph: "", active: null, available: [], message });
export function readLayerView(value: unknown): LayerView {
  const v = value as Partial<LayerView> | null;
  if (!v || typeof v.graph !== "string" || !Array.isArray(v.available))
    throw new Error("Resolve did not return its node graph selector.");
  if (!v.graph) return unknownLayer(v.message || "Resolve’s Color page is unavailable.");
  const available = clipLayers.filter(layer => v.available!.includes(layer));
  const active = available.find(layer => v.graph === "Clip - " + layer) ?? null;
  if (v.active !== active) throw new Error("Resolve’s clip layer indicators disagree.");
  const names = (v as { layers?: unknown; names?: unknown }).layers ?? v.names;
  return { graph: v.graph, active, available, message: "", names: Array.isArray(names) ? names.filter((n): n is string => typeof n === "string") : [] };
}
