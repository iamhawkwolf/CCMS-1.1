import type { Ctx } from "@/lib/auth/context";
import { isFeatureOn } from "@/lib/features/server";
import type { FeatureKey } from "@/lib/features/registry";

/** Is this HR module on for the account (or for one client, when given)? Pages show a plain notice when it is not. */
export const moduleOn = (ctx: Ctx, key: FeatureKey, clientId?: string | null): Promise<boolean> => isFeatureOn(key, ctx.consultancyId, ctx.plan, clientId);
