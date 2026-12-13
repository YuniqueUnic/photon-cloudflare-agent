import { chatSdkMessenger, type MessengerDefinition } from "@cloudflare/think/messengers";
import { createPhotonAdapter } from "@photon-ai/chat-adapter";

import { MESSENGER_ID, type PhotonConfig } from "./config";

export function photonMessenger(config: PhotonConfig, options: { userName: string }): MessengerDefinition {
  return chatSdkMessenger({
    adapter: createPhotonAdapter({
      projectId: config.projectId,
      apiKey: config.apiKey,
      webhookSecret: config.webhookSecret,
      baseUrl: config.baseUrl,
      userName: options.userName,
    }),
    provider: MESSENGER_ID,
    userName: options.userName,
    verifyWebhook: false,
    capabilities: {
      canEditMessages: false,
      canStream: false,
      supportsActions: false,
      supportsAttachments: true,
    },
  });
}
