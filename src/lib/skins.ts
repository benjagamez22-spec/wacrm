export const SKIN_IDS = ["default", "dr_spider"] as const;

export type SkinId = (typeof SKIN_IDS)[number];

export const DEFAULT_SKIN: SkinId = "default";

export function isSkinId(value: unknown): value is SkinId {
  return (
    typeof value === "string" &&
    (SKIN_IDS as ReadonlyArray<string>).includes(value)
  );
}

export function normalizeSkin(value: unknown): SkinId {
  return isSkinId(value) ? value : DEFAULT_SKIN;
}
