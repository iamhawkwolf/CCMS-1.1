"use client";
import { useState } from "react";
import { Field } from "@/components/ui";

export interface PickerClient { id: string; name: string }
export interface PickerOwner { id: string; name: string }

/**
 * Client and recruiter side by side: the recruiter list follows the chosen client, because only people
 * assigned to that client may own its requisitions (the server checks this again).
 */
export function ClientOwnerPicker({ clients, ownersByClient, defaultClientId, defaultOwnerId }: { clients: PickerClient[]; ownersByClient: Record<string, PickerOwner[]>; defaultClientId?: string; defaultOwnerId?: string }) {
  const first = clients.find((c) => c.id === defaultClientId)?.id ?? clients[0]?.id ?? "";
  const [clientId, setClientId] = useState(first);
  const owners = ownersByClient[clientId] ?? [];
  const [ownerId, setOwnerId] = useState(owners.some((o) => o.id === defaultOwnerId) ? defaultOwnerId! : "");
  return (
    <>
      <Field label="Client">
        <select
          className="input"
          name="clientId"
          required
          value={clientId}
          onChange={(e) => {
            const next = e.target.value;
            setClientId(next);
            if (!(ownersByClient[next] ?? []).some((o) => o.id === ownerId)) setOwnerId(defaultOwnerId && (ownersByClient[next] ?? []).some((o) => o.id === defaultOwnerId) ? defaultOwnerId : "");
          }}
        >
          {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </Field>
      <Field label="Recruiter" hint={owners.length === 0 ? "Nobody is assigned to this client yet. Assign a consultant on the client page first." : "Only people assigned to this client are listed."}>
        <select className="input" name="ownerId" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
          <option value="">Not assigned yet</option>
          {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </Field>
    </>
  );
}
