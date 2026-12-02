/** Address of a consultancy's logo, or null. The ?v part changes whenever the logo does, so caches never show an old one. */
export function logoSrc(c: { id: string; logoKey: string | null; logoUpdatedAt: Date | null }): string | null {
  return c.logoKey ? `/api/logo/${c.id}?v=${c.logoUpdatedAt?.getTime() ?? 0}` : null;
}

/** A colour that is safe to put in a style attribute: exactly #rrggbb, else null. */
export function safeBrandColor(v: string | null | undefined): string | null {
  return v && /^#[0-9a-fA-F]{6}$/.test(v) ? v : null;
}
