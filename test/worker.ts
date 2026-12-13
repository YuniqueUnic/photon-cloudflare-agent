import { createOpenAI } from "@ai-sdk/openai";

import { PhotonAgent as TemplateAgent } from "../src/agent";

export { ThinkMessengerStateAgent } from "@cloudflare/think/messengers";
export { default } from "../src/index";

export class PhotonAgent extends TemplateAgent {
  override getModel() {
    const { TEST_MODEL_URL } = this.env as Env & { TEST_MODEL_URL: string };
    return createOpenAI({ baseURL: TEST_MODEL_URL, apiKey: "test" }).chat("fake-model");
  }
}
