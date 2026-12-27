/** Ways a finished product can be confirmed. Anything else never counts. */
export const LEAD_POINT_VERIFICATION_REASON = "vercel_production_deployment_confirmed";
export const CONFIRMED_REASONS: string[] = [LEAD_POINT_VERIFICATION_REASON, "live_link_confirmed"];

/** Selects finished products for the leaderboard: all roles reviewed, or a confirmed link. */
export const COUNTED_FILTER = {
  status: "completed",
  $or: [{ rolesDone: true }, { verified: true, verificationReason: { $in: CONFIRMED_REASONS } }],
};

export function isConfirmed(completion: Record<string, unknown> | null | undefined): boolean {
  return (
    completion?.verified === true &&
    completion.status === "completed" &&
    CONFIRMED_REASONS.includes(String(completion.verificationReason))
  );
}
