import type { Metadata } from "next";
import { requireCan } from "@/lib/auth/context";
import { Card, ErrorLine, PageHeader } from "@/components/ui";
import { createCandidate } from "../actions";
import { CandidateFields } from "../fields";

export const metadata: Metadata = { title: "Add candidate" };

export default async function NewCandidate({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireCan("candidates.manage");
  const { error } = await searchParams;
  return (
    <>
      <PageHeader eyebrow="Candidates" title="Add a candidate" back="/app/candidates" />
      {error && <ErrorLine>{error}</ErrorLine>}
      <form action={createCandidate} className="max-w-3xl">
        <Card className="grid gap-4 sm:grid-cols-2">
          <p className="dim text-sm sm:col-span-2">For someone you have met or been sent, before there is a requisition for them. If their phone or email is already in the pool you are taken to that record. Record their consent on the next page.</p>
          <CandidateFields withTags />
          <div className="sm:col-span-2"><button className="btn btn-primary" type="submit">Add to the pool</button></div>
        </Card>
      </form>
    </>
  );
}
