export const MESSENGER_ID = "photon";
export const WEBHOOK_PATH = `/messengers/${MESSENGER_ID}/webhook`;

export interface PhotonConfig {
  projectId: string;
  apiKey: string;
  webhookSecret: string;
  baseUrl?: string;
  allowedUsers: ReadonlySet<string>;
}

export type PhotonEnv = Pick<
  Env,
  "PHOTON_PROJECT_ID" | "PHOTON_API_KEY" | "PHOTON_WEBHOOK_SECRET" | "PHOTON_API_URL" | "PHOTON_ALLOWED_USERS"
>;

export function readPhotonConfig(env: PhotonEnv): PhotonConfig | undefined {
  const projectId = env.PHOTON_PROJECT_ID?.trim();
  const apiKey = env.PHOTON_API_KEY?.trim();
  const webhookSecret = env.PHOTON_WEBHOOK_SECRET?.trim();
  if (!(projectId && apiKey && webhookSecret)) return undefined;
  return {
    projectId,
    apiKey,
    webhookSecret,
    baseUrl: env.PHOTON_API_URL?.trim() || undefined,
    allowedUsers: parseAllowedUsers(env.PHOTON_ALLOWED_USERS),
  };
}

export function parseAllowedUsers(value: string | undefined): ReadonlySet<string> {
  return new Set((value ?? "").split(",").map(normalizeHandle).filter(Boolean));
}

export function normalizeHandle(handle: string): string {
  const value = handle.trim().toLowerCase();
  return /^[\d\s().+-]+$/.test(value) ? value.replace(/[^\d+]/g, "") : value;
}
