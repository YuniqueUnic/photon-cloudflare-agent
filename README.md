# Cloudflare Agent for Photon

An assistant people text on iMessage, WhatsApp Business, Telegram and SMS, running entirely on Cloudflare Workers. [Photon](https://photon.codes) carries the messages; [Think](https://github.com/cloudflare/agents/tree/main/packages/think), Cloudflare's agent framework, runs the agent in Durable Objects; Workers AI runs the model. There is no server to keep up and no model API key to buy.

## What it does

- **Remembers each conversation.** Every Photon Space gets its own agent with its own SQLite database, so the history and the facts it noted about one person never reach another conversation. When a conversation grows long, the agent replaces its older part with a summary, so a reply never sends more than a bounded amount of history to the model.
- **Texts like a person.** A reply goes out once, complete, after a typing indicator. Several quick messages in a row get one answer.
- **Stays quiet in group chats** until someone mentions it by name (`@assistant`).
- **Answers people only.** The Worker checks Photon's signature on every delivery and drops messages from other agents, so two bots can't answer each other forever. With `PHOTON_ALLOWED_USERS` set, it answers only those handles.

## How it works

```text
Photon ──signed webhook──▶ Worker fetch ──▶ PhotonAgent (root Durable Object)
                           verify, filter      │ one sub-agent per Space
                                               ▼
                                          Workers AI ──reply──▶ Photon API
```

| File | Role |
| --- | --- |
| `src/index.ts` | The Worker. Serves `POST /messengers/photon/webhook` and nothing else. |
| `src/screen.ts` | Verifies the Standard Webhooks signature and decides whether a delivery reaches the agent. |
| `src/agent.ts` | The Think agent: model, name, instructions, memory. Start here to change its behaviour. |
| `src/messenger.ts` | Connects Think to Photon through [`@photon-ai/chat-adapter`](https://github.com/photon-hq/chat-adapter). |
| `src/config.ts` | Reads the Photon settings from the Worker's environment. |

## Run it yourself

You need a Cloudflare account, Node.js 22.19 or newer and a Photon project with a channel connected. Run every command in this repository's directory.

1. Install the dependencies from the lockfile.

   ```sh
   npm ci
   ```

2. Sign in to Cloudflare. This opens a browser page for the account owner to approve.

   ```sh
   npx wrangler login
   ```

3. Name the Worker: set `name` in `wrangler.jsonc`, and use a different name for each Photon project. Deploying under a name that already exists on the Cloudflare account replaces that Worker, and step 6 then overwrites its secrets.

4. Deploy the Worker. Wrangler prints its address, such as `https://<name>.example.workers.dev`. Until step 6 the Worker answers `503`.

   ```sh
   npx wrangler deploy
   ```

5. Create `.env` from `.env.example` and fill it in.

   | Variable | Value |
   | --- | --- |
   | `PHOTON_PROJECT_ID` | The project's ID, `pho_prj_...`. |
   | `PHOTON_API_KEY` | A project API key with `project:read` and `project:write`. |
   | `PHOTON_WEBHOOK_SECRET` | The `whsec_...` signing secret of a webhook destination that delivers `message.received` (API version `2026-07-01`) to `<Worker address>/messengers/photon/webhook`. |
   | `PHOTON_ALLOWED_USERS` | Optional. The handles the agent answers, separated by commas: phone numbers in E.164 form or email addresses. Delete the line to answer everyone. |
   | `WORKERS_AI_MODEL` | Optional. Defaults to [`@cf/openai/gpt-oss-120b`](https://developers.cloudflare.com/workers-ai/models/gpt-oss-120b/). Choose a Workers AI model with function calling and a context window well above 50,000 tokens. |

   Photon's dashboard and the [Photon CLI](https://photon.codes/docs/beta/cli/installation) both create the key and the destination; [Webhook](https://photon.codes/docs/beta/message-delivery/webhook) describes the destination.

6. Upload `.env` to the Worker as secrets.

   ```sh
   npx wrangler secret bulk .env
   ```

7. Check the Worker, then text the project's line.

   ```sh
   curl -i -X POST "<Worker address>/messengers/photon/webhook"
   ```

   `401` means the secrets are loaded and unsigned requests are refused. `503` means a secret is missing.

## Make it yours

Everything about the agent's behaviour is at the top of `src/agent.ts`.

- `DEFAULT_MODEL`: the model used when `WORKERS_AI_MODEL` is empty.
- `MENTION_NAME`: the handle people mention in group chats.
- `SYSTEM_PROMPT`: Piper's name, greeting and instructions.
- `COMPACT_AFTER_TOKENS` and `KEEP_RECENT_TOKENS`: how much history a reply sends. Once a conversation's estimated size passes the first, its older part becomes a summary and the most recent messages, up to the second, stay word for word. Keep both well below the model's context window. The estimate is rough, about four characters to a token, and runs low for Chinese, Japanese and Korean text.

To give the agent tools, override `getTools()` on `PhotonAgent`; Think's [tools guide](https://github.com/cloudflare/agents/blob/main/docs/think/tools.md) shows how. Deploy again with `npx wrangler deploy`.

## Develop

```sh
npm run dev   # http://127.0.0.1:8787, reads .env
npm test      # runs the Worker locally with a stand-in model and Photon API
npm run typecheck
```

Photon delivers webhooks to public HTTPS addresses only, so a local Worker receives real messages through a tunnel or not at all. `npm run dev` still calls Workers AI on your Cloudflare account; `npm test` calls nothing outside your machine.

## Costs

The Worker, its Durable Objects and Workers AI are billed to your Cloudflare account. SQLite-backed Durable Objects are available on the Workers Free plan; see [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) and [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/). Photon bills the messages.

## License

[Apache-2.0](./LICENSE)
