import { decryptVercelAccessToken } from "@/lib/security/vercelOAuth";
import { checkLiveLink, LIVE_LINK_REASON, projectCode } from "@/lib/liveLink";
import { LEAD_POINT_VERIFICATION_REASON } from "./eligibility";

export interface CompletionVerificationResult {
  verified: boolean;
  reason: string;
}

function getHttpsHost(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;

  try {
    const raw = value.trim();
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port
    ) {
      return null;
    }
    return url.hostname.toLowerCase();
  } catch {
    return null;
  }
}

function getDeploymentTimestamp(deployment: Record<string, unknown>): number | null {
  const rawTimestamp = deployment.createdAt ?? deployment.created;
  if (typeof rawTimestamp === "number" && Number.isFinite(rawTimestamp)) {
    return rawTimestamp;
  }
  if (typeof rawTimestamp === "string" && rawTimestamp.trim()) {
    const numericTimestamp = Number(rawTimestamp);
    if (Number.isFinite(numericTimestamp)) return numericTimestamp;
    const parsedTimestamp = Date.parse(rawTimestamp);
    if (Number.isFinite(parsedTimestamp)) return parsedTimestamp;
  }
  return null;
}

/**
 * Verify a production deployment through the student's server-stored Vercel
 * OAuth token. Journey phase fields and validation checkboxes are client-editable
 * and therefore are not evidence of completion by themselves.
 */
export async function verifyProductCompletion(
  phases: unknown,
  startedAt: Date | null,
  fetcher: typeof fetch = fetch
): Promise<CompletionVerificationResult> {
  if (!(startedAt instanceof Date) || !Number.isFinite(startedAt.getTime())) {
    return { verified: false, reason: "journey_start_time_missing" };
  }
  if (!phases || typeof phases !== "object") {
    return { verified: false, reason: "deployment_not_verified" };
  }

  const phaseData = phases as Record<string, unknown>;
  const deploy = phaseData.deploy;
  const validate = phaseData.validate;
  const deployData =
    deploy && typeof deploy === "object" ? (deploy as Record<string, unknown>) : {};
  const validateData =
    validate && typeof validate === "object" ? (validate as Record<string, unknown>) : {};
  const deploymentHost =
    getHttpsHost(validateData.liveUrl) || getHttpsHost(deployData.liveUrl);
  if (!deploymentHost) {
    return { verified: false, reason: "deployment_url_missing_or_invalid" };
  }

  const storedToken = deployData.vercelAccessToken;
  if (typeof storedToken !== "string" || !storedToken) {
    return { verified: false, reason: "vercel_account_not_connected" };
  }

  const { token } = decryptVercelAccessToken(storedToken);
  const deploymentsUrl = new URL("https://api.vercel.com/v7/deployments");
  deploymentsUrl.searchParams.set("limit", "100");
  deploymentsUrl.searchParams.set("state", "READY");
  deploymentsUrl.searchParams.set("target", "production");
  deploymentsUrl.searchParams.set("since", String(startedAt.getTime()));

  const response = await fetcher(deploymentsUrl, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`Vercel deployment verification failed (HTTP ${response.status}).`);
  }

  const body = await response.json();
  const deployments: Record<string, unknown>[] =
    body && typeof body === "object" && Array.isArray(body.deployments)
      ? (body.deployments as unknown[]).filter(
          (deployment: unknown): deployment is Record<string, unknown> =>
            Boolean(deployment) &&
            typeof deployment === "object" &&
            !Array.isArray(deployment)
        )
      : [];
  const deploymentExists = deployments.some((deployment) => {
    const createdAt = getDeploymentTimestamp(deployment);
    return (
      deployment.target === "production" &&
      (deployment.state === "READY" || deployment.readyState === "READY") &&
      createdAt !== null &&
      createdAt >= startedAt.getTime() &&
      getHttpsHost(deployment.url) === deploymentHost
    );
  });

  return deploymentExists
    ? { verified: true, reason: LEAD_POINT_VERIFICATION_REASON }
    : { verified: false, reason: "vercel_production_deployment_not_found" };
}

/**
 * A product counts once we have proof that its live site belongs to the student:
 * either Vercel confirms the deployment, or the site serves the project's code.
 */
export async function confirmProduct(
  journey: { userId: string; problemId: string; phases?: unknown },
  startedAt: Date | null
): Promise<CompletionVerificationResult> {
  const deploy = (journey.phases as { deploy?: Record<string, unknown> } | undefined)?.deploy;
  if (deploy?.vercelAccessToken) {
    const viaVercel = await verifyProductCompletion(journey.phases, startedAt).catch((error) => {
      console.error("[Completion] Vercel could not confirm the product:", error);
      return null;
    });
    if (viaVercel?.verified) return viaVercel;
  }
  const check = await checkLiveLink(deploy?.liveUrl, projectCode(journey.userId, journey.problemId));
  if (check.owned) return { verified: true, reason: LIVE_LINK_REASON };
  return { verified: false, reason: check.opens ? "project_code_not_found" : "live_link_not_open" };
}
