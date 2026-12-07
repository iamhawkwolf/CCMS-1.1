"use client";

// Shown when a page fails while it is running. The visitor sees no technical detail; the reference lets support find it in the logs.
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto my-16 max-w-md p-4">
      <div className="glass p-8 text-center" role="alert">
        <p className="eyebrow">Something went wrong</p>
        <h1 className="h-display mt-1">That did not work</h1>
        <p className="dim mt-3 text-sm">Nothing you entered has been lost on our side. Try again; if it keeps happening, tell your administrator{error.digest ? ` and quote reference ${error.digest}` : ""}.</p>
        <p className="mt-5"><button className="btn btn-primary" type="button" onClick={() => reset()}>Try again</button></p>
      </div>
    </main>
  );
}
