import type { Plan } from "@prisma/client";
import { isFeatureOn } from "@/lib/features/server";

/** Is invoicing on for this client? The public invoice page honours the switch too. */
export const feature = (consultancyId: string, plan: Plan, clientId: string): Promise<boolean> => isFeatureOn("invoicing", consultancyId, plan, clientId);
