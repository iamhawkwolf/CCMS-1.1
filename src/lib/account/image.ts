// Logo and signature uploads (T2.2, T2.6). The file type comes from the first bytes, never from the name or the
// browser-reported type. SVG is refused on purpose: it can carry script and is served from our own origin.
export type ImageKind = "png" | "jpeg" | "webp";

export const LOGO_MAX_BYTES = 1024 * 1024;
export const SIGNATURE_MAX_BYTES = 512 * 1024;

export const IMAGE_MIME: Record<ImageKind, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" };

export function detectImage(buf: Uint8Array): ImageKind | null {
  const at = (i: number, ...bytes: number[]) => bytes.every((b, k) => buf[i + k] === b);
  if (buf.length < 12) return null;
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "png";
  if (at(0, 0xff, 0xd8, 0xff)) return "jpeg";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "webp"; // RIFF....WEBP
  return null;
}

export type ImageCheck = { ok: true; kind: ImageKind } | { ok: false; error: string };

export function checkImage(buf: Uint8Array, maxBytes: number, what: string): ImageCheck {
  if (buf.length === 0) return { ok: false, error: `Choose a ${what} file` };
  if (buf.length > maxBytes) return { ok: false, error: `The ${what} is over ${Math.round(maxBytes / 1024)} KB. Use a smaller image.` };
  const kind = detectImage(buf);
  if (!kind) return { ok: false, error: `The ${what} must be a PNG, JPEG or WebP image` };
  return { ok: true, kind };
}

/** Storage keys hold the owner id and a random part, so a replaced image never serves from a stale cache. */
export const imageKey = (folder: "logos" | "signatures", ownerId: string, kind: ImageKind, nonce: string): string => `${folder}/${ownerId}/${nonce}.${kind === "jpeg" ? "jpg" : kind}`;
