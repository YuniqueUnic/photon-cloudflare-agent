import { createHmac, randomBytes } from "node:crypto";

import { describe, expect, test } from "vitest";

import { parseAllowedUsers, readPhotonConfig } from "../src/config";
import { screenWebhook } from "../src/screen";

const secret = `whsec_${randomBytes(32).toString("base64")}`;
const encoder = new TextEncoder();

function sign(event: object, signingSecret = secret) {
  const id = "evt_1";
  const timestamp = String(Math.floor(Date.now() / 1000));
  const payload = JSON.stringify(event);
  const key = Buffer.from(signingSecret.replace(/^whsec_/, ""), "base64");
  const signature = createHmac("sha256", key).update(`${id}.${timestamp}.${payload}`).digest("base64");
  return {
    body: encoder.encode(payload),
    headers: new Headers({
      "webhook-id": id,
      "webhook-timestamp": timestamp,
      "webhook-signature": `v1,${signature}`,
    }),
  };
}

function received(overrides: { senderKind?: string; handle?: string; senderId?: string; status?: string } = {}) {
  return {
    id: "evt_1",
    type: "message.received",
    data: {
      object: {
        id: "pho_msg_1",
        status: overrides.status ?? "received",
        content: { type: "text", format: "plain", text: "hi" },
        sentBy: {
          id: overrides.senderId ?? "pho_usr_person",
          kind: overrides.senderKind ?? "human",
          handle: overrides.handle ?? "+14155550199",
        },
        receivedBy: { id: "pho_usr_agent", kind: "agent" },
      },
    },
  };
}

function screen(event: object, allowed = "", signingSecret = secret) {
  const { body, headers } = sign(event, signingSecret);
  return screenWebhook(body, headers, { webhookSecret: secret, allowedUsers: parseAllowedUsers(allowed) });
}

describe("screenWebhook", () => {
  test("rejects a delivery without signature headers", () => {
    const body = encoder.encode(JSON.stringify(received()));
    expect(screenWebhook(body, new Headers(), { webhookSecret: secret, allowedUsers: new Set() })).toBe(
      "unauthorized",
    );
  });

  test("rejects a delivery signed with another secret", () => {
    expect(screen(received(), "", `whsec_${randomBytes(32).toString("base64")}`)).toBe("unauthorized");
  });

  test("rejects a body changed after signing", () => {
    const { headers } = sign(received());
    const tampered = encoder.encode(JSON.stringify(received({ handle: "+14155550100" })));
    expect(screenWebhook(tampered, headers, { webhookSecret: secret, allowedUsers: new Set() })).toBe("unauthorized");
  });

  test("acknowledges webhook.ping without forwarding it", () => {
    expect(screen({ id: "evt_1", type: "webhook.ping", data: {} })).toBe("ignore");
  });

  test("reports a signed body that is not JSON", () => {
    const id = "evt_1";
    const timestamp = String(Math.floor(Date.now() / 1000));
    const payload = "not json";
    const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
    const signature = createHmac("sha256", key).update(`${id}.${timestamp}.${payload}`).digest("base64");
    const headers = new Headers({
      "webhook-id": id,
      "webhook-timestamp": timestamp,
      "webhook-signature": `v1,${signature}`,
    });
    expect(screenWebhook(encoder.encode(payload), headers, { webhookSecret: secret, allowedUsers: new Set() })).toBe(
      "malformed",
    );
  });

  test("forwards a message from a person", () => {
    expect(screen(received())).toBe("forward");
  });

  test("ignores a message from another agent", () => {
    expect(screen(received({ senderKind: "agent" }))).toBe("ignore");
  });

  test("ignores the agent's own message", () => {
    expect(screen(received({ senderId: "pho_usr_agent" }))).toBe("ignore");
  });

  test("ignores a message that is not inbound", () => {
    expect(screen(received({ status: "delivered" }))).toBe("ignore");
  });

  test("forwards an allowed sender whatever the handle's formatting", () => {
    expect(screen(received({ handle: "+14155550199" }), "+1 (415) 555-0199, Someone@Example.com")).toBe("forward");
    expect(screen(received({ handle: "someone@example.com" }), "+1 (415) 555-0199, Someone@Example.com")).toBe(
      "forward",
    );
  });

  test("ignores a sender who is not on the allowlist", () => {
    expect(screen(received({ handle: "+14155550100" }), "+14155550199")).toBe("ignore");
  });
});

describe("readPhotonConfig", () => {
  const complete = { PHOTON_PROJECT_ID: "pho_prj_1", PHOTON_API_KEY: "key", PHOTON_WEBHOOK_SECRET: secret };

  test("is undefined until all three secrets are set", () => {
    expect(readPhotonConfig({})).toBeUndefined();
    expect(readPhotonConfig({ ...complete, PHOTON_WEBHOOK_SECRET: " " })).toBeUndefined();
  });

  test("answers everyone when the allowlist is empty", () => {
    expect(readPhotonConfig(complete)?.allowedUsers.size).toBe(0);
  });
});
