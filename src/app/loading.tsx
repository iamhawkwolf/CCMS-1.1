import { LoadingScreen } from "@/components/loading";

// Shown at once while any page that has no loading screen of its own is being prepared.
export default function Loading() {
  return <LoadingScreen tall />;
}
