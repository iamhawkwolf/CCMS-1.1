import { LoadingMark } from "@/components/loading-mark";

// Shown at once while any page that has no loading screen of its own is being prepared.
export default function Loading() {
  return <div style={{ minHeight: "70vh", display: "grid", placeItems: "center" }}><LoadingMark /></div>;
}
