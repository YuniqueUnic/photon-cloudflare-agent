import { verifyWebhook, WebhookVerificationError } from "@photon-ai/api";

import { normalizeHandle, type PhotonConfig } from "./config";

export type Screening = "forward" | "ignore" | "unauthorized" | "malformed";

interface InboundEvent {
  type?: unknown;
  data?: {
    object?: {
      status?: unknown;
      sentBy?: { kind?: unknown; handle?: unknown; id?: unknown };
      receivedBy?: { kind?: unknown; id?: unknown };
    };
  };
}

export function screenWebhook(
  body: Uint8Array,
  headers: Headers,
  config: Pick<PhotonConfig, "webhookSecret" | "allowedUsers">,
): Screening {
  try {
    verifyWebhook(body, headers, { secret: config.webhookSecret });
  } catch (error) {
    if (error instanceof WebhookVerificationError) return "unauthorized";
    throw error;
  }

  let event: InboundEvent | null;
  try {
    event = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return "malformed";
  }
  if (typeof event !== "object" || event === null) return "malformed";
  if (event.type !== "message.received") return "ignore";

  const message = event.data?.object;
  const sender = message?.sentBy;
  const agent = message?.receivedBy;
  if (message?.status !== "received") return "ignore";
  if (sender?.kind !== "human" || agent?.kind !== "agent" || sender.id === agent.id) return "ignore";
  if (config.allowedUsers.size > 0) {
    const handle = typeof sender.handle === "string" ? normalizeHandle(sender.handle) : "";
    if (!config.allowedUsers.has(handle)) return "ignore";
  }
  return "forward";
}
