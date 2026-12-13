import { createHmac, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, expect, test } from "vitest";
import { createTestHarness } from "wrangler";

import { WEBHOOK_PATH } from "../src/config";

const SECRET = `whsec_${randomBytes(32).toString("base64")}`;
const PROJECT = "pho_prj_00000000000000000000000001";
const AGENT = "pho_usr_00000000000000000000000001";
const PERSON = "pho_usr_00000000000000000000000002";
const SUMMARY = "SUMMARY-WRITTEN-BY-THE-FAKE-MODEL";
const OVERFLOW_ERROR = {
  error: {
    message: "This model's maximum context length is 1048576 tokens. Please reduce the length of the messages.",
    type: "invalid_request_error",
    code: "context_length_exceeded",
  },
};

interface ModelRequest {
  stream: boolean;
  text: string;
}

const modelRequests: ModelRequest[] = [];
const sentTexts: string[] = [];
let failNextChatWithOverflow = false;
let modelServer: Server;
let photonServer: Server;
let worker: ReturnType<typeof createTestHarness>;
let root: string;
let sequence = 0;

async function readJson(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "null");
}

async function listen(server: Server) {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function startModel() {
  modelServer = createServer(async (request, response) => {
    const body = await readJson(request);
    const stream = body.stream === true;
    modelRequests.push({ stream, text: JSON.stringify(body.messages) });
    if (stream && failNextChatWithOverflow) {
      failNextChatWithOverflow = false;
      response.writeHead(400, { "content-type": "application/json" }).end(JSON.stringify(OVERFLOW_ERROR));
      return;
    }
    const usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 };
    if (!stream) {
      response.writeHead(200, { "content-type": "application/json" }).end(
        JSON.stringify({
          id: "cmpl-summary",
          object: "chat.completion",
          created: 1,
          model: "fake-model",
          choices: [{ index: 0, message: { role: "assistant", content: SUMMARY }, finish_reason: "stop" }],
          usage,
        }),
      );
      return;
    }
    const chunk = { id: "cmpl-reply", object: "chat.completion.chunk", created: 1, model: "fake-model" };
    const reply = `reply ${modelRequests.filter((entry) => entry.stream).length}`;
    response.writeHead(200, { "content-type": "text/event-stream" }).end(
      [
        { ...chunk, choices: [{ index: 0, delta: { role: "assistant", content: reply }, finish_reason: null }] },
        { ...chunk, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
        { ...chunk, choices: [], usage },
      ]
        .map((data) => `data: ${JSON.stringify(data)}\n\n`)
        .join("") + "data: [DONE]\n\n",
    );
  });
  return listen(modelServer);
}

function startPhoton() {
  photonServer = createServer(async (request, response) => {
    const body = await readJson(request);
    if (request.method !== "POST" || !/^\/v1\/projects\/[^/]+\/messages$/.test(request.url ?? "")) {
      response.writeHead(404, { "content-type": "application/problem+json" }).end(
        JSON.stringify({ type: "about:blank", code: "NOT_FOUND", title: "Not found", status: 404 }),
      );
      return;
    }
    if (body.content?.type === "text") sentTexts.push(body.content.text);
    const now = new Date().toISOString();
    response.writeHead(202, { "content-type": "application/json" }).end(
      JSON.stringify({
        id: `pho_msg_sent${String(sentTexts.length).padStart(22, "0")}`,
        projectId: PROJECT,
        platform: "imessage",
        status: "dispatched",
        content: body.content,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        metadata: {},
        timestamps: { dispatchedAt: now },
        sentBy: { id: body.senderId, handle: "+14155550123", kind: "agent", platform: "imessage", projectId: PROJECT, metadata: {}, details: {} },
        space: { id: body.spaceId, kind: "direct", platform: "imessage", projectId: PROJECT, participantIds: [body.senderId, PERSON], metadata: {}, details: {} },
      }),
    );
  });
  return listen(photonServer);
}

async function text(space: string, content: string) {
  sequence += 1;
  const id = `evt_${space}_${sequence}`;
  const now = new Date().toISOString();
  const body = JSON.stringify({
    id,
    type: "message.received",
    apiVersion: "2026-07-01",
    createdAt: now,
    data: {
      object: {
        id: `pho_msg_in_${space}_${sequence}`,
        projectId: PROJECT,
        platform: "imessage",
        status: "received",
        content: { type: "text", format: "plain", text: content },
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        metadata: {},
        timestamps: { receivedAt: now },
        sentBy: { id: PERSON, handle: "+14155550199", kind: "human", platform: "imessage", metadata: {} },
        receivedBy: { id: AGENT, handle: "+14155550123", kind: "agent", platform: "imessage", metadata: {} },
        space: { id: space, kind: "direct", platform: "imessage", participantIds: [AGENT, PERSON], metadata: {}, details: {} },
      },
    },
  });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const key = Buffer.from(SECRET.replace(/^whsec_/, ""), "base64");
  const signature = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64");
  const replies = sentTexts.length;
  const response = await worker.fetch(WEBHOOK_PATH, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "webhook-id": id,
      "webhook-timestamp": timestamp,
      "webhook-signature": `v1,${signature}`,
    },
    body,
  });
  expect(response.status).toBeLessThan(300);
  await response.arrayBuffer();
  await expect.poll(() => sentTexts.length, { timeout: 30_000, interval: 20 }).toBeGreaterThan(replies);
  return sentTexts.at(-1);
}

function longMessage(marker: string) {
  return `${marker} ${"lorem ipsum dolor sit amet ".repeat(350)}`;
}

function chatRequests() {
  return modelRequests.filter((request) => request.stream);
}

beforeAll(async () => {
  const [modelUrl, photonUrl] = await Promise.all([startModel(), startPhoton()]);
  const config = JSON.parse(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
  delete config.$schema;
  delete config.ai;
  root = mkdtempSync(join(tmpdir(), "photon-agent-test-"));
  worker = createTestHarness({
    root,
    workers: [
      {
        config: {
          ...config,
          main: fileURLToPath(new URL("./worker.ts", import.meta.url)),
          vars: {
            PHOTON_PROJECT_ID: PROJECT,
            PHOTON_API_KEY: "test-key",
            PHOTON_WEBHOOK_SECRET: SECRET,
            PHOTON_API_URL: photonUrl,
            PHOTON_ALLOWED_USERS: "",
            TEST_MODEL_URL: `${modelUrl}/v1`,
          },
        },
      },
    ],
  });
  await worker.listen();
});

afterAll(async () => {
  await worker?.close();
  if (root) rmSync(root, { recursive: true, force: true });
  modelServer?.closeAllConnections();
  photonServer?.closeAllConnections();
  await Promise.all([modelServer, photonServer].map((server) => new Promise((resolve) => server?.close(resolve) ?? resolve(null))));
});

test("a long conversation is compacted before it reaches the model", async () => {
  const space = "pho_spc_00000000000000000000000001";
  const turns = 30;
  for (let turn = 1; turn <= turns; turn += 1) {
    await text(space, longMessage(`marker-${String(turn).padStart(3, "0")}`));
  }

  const chats = chatRequests();
  const last = chats.at(-1)!;
  const carried = (request: ModelRequest) => new Set(request.text.match(/marker-\d{3}/g)).size;

  expect(modelRequests.some((request) => !request.stream)).toBe(true);
  expect(last.text).toContain(`marker-${String(turns).padStart(3, "0")}`);
  expect(last.text).toContain(SUMMARY);
  expect(last.text).not.toContain("marker-010");
  expect(Math.max(...chats.map(carried))).toBeLessThan(turns);
});

test("a turn the provider rejects as too long is compacted and answered", async () => {
  const space = "pho_spc_00000000000000000000000002";
  for (let turn = 1; turn <= 8; turn += 1) {
    await text(space, longMessage(`short-${turn}`));
  }
  const summaries = modelRequests.filter((request) => !request.stream).length;

  failNextChatWithOverflow = true;
  const reply = await text(space, "one more question");

  expect(reply).toMatch(/^reply \d+$/);
  expect(modelRequests.filter((request) => !request.stream).length).toBe(summaries + 1);
  expect(chatRequests().at(-1)!.text).toContain(SUMMARY);
});
