import { Logo } from "@/components/topnav";

/** The consultancy's own logo when it has uploaded one, otherwise the product mark. Plain <img>: the file is already sized by the owner. */
export function BrandMark({ src, name, size = 40 }: { src: string | null; name: string; size?: number }) {
  if (!src) return <Logo size={size} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={`${name} logo`} style={{ height: size, maxWidth: size * 4, width: "auto", objectFit: "contain" }} />;
}
