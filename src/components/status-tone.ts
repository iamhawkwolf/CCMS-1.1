import type { Tone } from "@/components/ui";
import type { EmpStatus } from "@/lib/hr/employee";

export const STATUS_TONE: Record<EmpStatus, Tone> = { ONBOARDING: "blue", ACTIVE: "green", ON_NOTICE: "red", EXITED: "dim" };
