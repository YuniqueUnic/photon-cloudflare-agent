import { ThinkMessengerStateAgent } from "@cloudflare/think/messengers";
import { getAgentByName } from "agents";

import { PhotonAgent } from "./agent";
import { readPhotonConfig, WEBHOOK_PATH } from "./config";
import { screenWebhook } from "./screen";

export { PhotonAgent, ThinkMessengerStateAgent };

const ROOT_AGENT = "default";

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== WEBHOOK_PATH) {
      return new Response("Not found", { status: 404 });
    }
    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405, headers: { allow: "POST" } });
    }

    const config = readPhotonConfig(env);
    if (!config) {
      return new Response("Photon secrets are not configured on this Worker", { status: 503 });
    }

    const body = new Uint8Array(await request.arrayBuffer());
    switch (screenWebhook(body, request.headers, config)) {
      case "unauthorized":
        return new Response("Invalid webhook signature", { status: 401 });
      case "malformed":
        return new Response("Invalid JSON body", { status: 400 });
      case "ignore":
        return new Response(null, { status: 204 });
      case "forward": {
        const agent = await getAgentByName(env.PhotonAgent, ROOT_AGENT);
        return agent.fetch(new Request(request.url, { method: "POST", headers: request.headers, body }));
      }
    }
  },
} satisfies ExportedHandler<Env>;
