import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto my-16 max-w-md p-4">
      <div className="glass p-8 text-center">
        <p className="eyebrow">404</p>
        <h1 className="h-display mt-1">We could not find that page</h1>
        <p className="dim mt-3 text-sm">The link may be old, or the page may belong to someone else. Check the address, or go back.</p>
        <p className="mt-5"><Link className="btn btn-primary" href="/">Go to the start</Link></p>
      </div>
    </main>
  );
}
