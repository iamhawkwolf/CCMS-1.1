import { describe, expect, it } from "vitest";
import { checkImage, detectImage, imageKey, LOGO_MAX_BYTES } from "./image";

const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 1, 2]);
const jpg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 2]);
const webp = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50, 0x56]);
const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

describe("detectImage", () => {
  it("identifies PNG, JPEG and WebP by their first bytes", () => {
    expect(detectImage(png)).toBe("png");
    expect(detectImage(jpg)).toBe("jpeg");
    expect(detectImage(webp)).toBe("webp");
  });
  it("refuses SVG, a RIFF file that is not WebP, and tiny files", () => {
    expect(detectImage(svg)).toBeNull();
    expect(detectImage(Uint8Array.from([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45, 0]))).toBeNull();
    expect(detectImage(Uint8Array.from([0x89, 0x50]))).toBeNull();
  });
});

describe("checkImage", () => {
  it("accepts a valid image under the limit", () => expect(checkImage(png, LOGO_MAX_BYTES, "logo")).toEqual({ ok: true, kind: "png" }));
  it("rejects empty, oversize and wrong-type files with a plain message", () => {
    expect(checkImage(new Uint8Array(), 100, "logo")).toMatchObject({ ok: false });
    expect(checkImage(new Uint8Array(2000), 1000, "logo")).toMatchObject({ ok: false, error: expect.stringContaining("over") });
    expect(checkImage(svg, LOGO_MAX_BYTES, "logo")).toMatchObject({ ok: false, error: expect.stringContaining("PNG, JPEG or WebP") });
  });
});

describe("imageKey", () => {
  it("builds a key the storage layer accepts", () => {
    const k = imageKey("logos", "ckabc123", "jpeg", "n0nce");
    expect(k).toBe("logos/ckabc123/n0nce.jpg");
    expect(/^[\w./-]+$/.test(k) && !k.includes("..")).toBe(true);
  });
});
