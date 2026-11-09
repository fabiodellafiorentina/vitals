// Context from the auth process, encrypted & stored with the MCP grant
// and provided to tools through getMcpAuthContext().
export type Props = {
	/** vitals user id, e.g. "fabio". */
	userId: string;
	/** Invite code used to connect; revoking or replacing it (users.invite_code) cuts access to MCP and page. */
	invite: string;
};

/** Codes are shown as xxxx-xxxx-xxxx: accept any case, spaces or dashes. */
export function normalizeCode(input: string): string {
	return input.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export type PlanType = "training" | "nutrition";
export const PLAN_TYPES = ["training", "nutrition"] as const;
export const PLAN_TYPE_LABEL: Record<PlanType, string> = { training: "Allenamento", nutrition: "Dieta" };
