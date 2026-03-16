# voice-agent-caller

A conversational outbound voice agent built with **Express + TypeScript**, **Twilio Voice**, and **OpenAI** (Whisper STT → GPT-4o-mini → TTS). Calls are queued, dispatched, and fully transcribed; all state is persisted in a SQLite database via Prisma.

---

## Prerequisites

- **Node.js** 18+ and **npm** 9+
- A [Twilio](https://www.twilio.com/) account with a phone number
- An [OpenAI](https://platform.openai.com/) API key
- A publicly reachable URL (e.g. [ngrok](https://ngrok.com/)) when running locally

---

## Installation

```bash
# 1. Clone & enter the repo
git clone https://github.com/Saadkhangif/voice-agent-caller.git
cd voice-agent-caller

# 2. Install dependencies  (also auto-generates the Prisma client)
npm install

# 3. (Optional) copy the env template and fill in real credentials
cp .env.example .env
# Leave DRY_RUN=true to test locally without a Twilio or OpenAI account
```

---

## Running Locally

```bash
# Development mode with auto-reload
npm run dev

# Or: build once and run compiled output
npm run build
npm start
```

> **First-run note:** before the server begins accepting connections it
> checks whether the SQLite tables exist and, if not, automatically runs
> `prisma db push` — no manual database setup required.

> **DRY_RUN=true** (default in `.env.example`) skips real Twilio/OpenAI calls
> so you can test the queue and API logic without credentials.

---

## Environment Variables

| Variable | Description | Default |
|---|---|---|
| `PORT` | HTTP port | `3000` |
| `BASE_URL` | Public URL (e.g. ngrok) used to build Twilio callback URLs | — |
| `TWILIO_ACCOUNT_SID` | Twilio Account SID | — |
| `TWILIO_AUTH_TOKEN` | Twilio Auth Token (also used for webhook signature validation) | — |
| `TWILIO_FROM_NUMBER` | Caller ID for outbound calls | — |
| `OPENAI_API_KEY` | OpenAI API key | — |
| `ENABLE_AMD` | Enable Answering Machine Detection (`true`/`false`) | `false` |
| `VOICEMAIL_DROP_TEXT` | Text to say when voicemail is detected | `Hi, I missed you…` |
| `DRY_RUN` | Skip real API calls; simulate everything locally | `true` |
| `CALL_CONCURRENCY` | Max simultaneous outbound calls | `1` |
| `DATABASE_URL` | Prisma database URL (SQLite file path) | — |

---

## API Endpoints

### `POST /calls`

Enqueue one or more outbound calls.

**Request body:**
```json
{
  "phones": ["+15555550100", "+15555550101"],
  "metadata": { "campaignId": "abc" },
  "idempotencyKey": "optional-unique-key"
}
```

**Response `201`:** Array of created `CallJob` objects.

If `idempotencyKey` matches an existing job, returns that job with status `200` (no duplicate call created).

---

### `GET /calls`

List all call jobs ordered by creation date (newest first).

---

### `GET /calls/:id`

Get a single call job with all related records:
- `events` – Twilio status callback events
- `transcriptLines` – user and agent utterances
- `messages` – agent LLM messages
- `attempts` – call attempt records

---

### `POST /twilio/voice`

Twilio webhook called when a call is answered. Returns TwiML that opens a **Media Stream** WebSocket back to the server. Requests are validated using the Twilio signature when `TWILIO_AUTH_TOKEN` is set.

---

### `POST /twilio/status`

Twilio status callback. Stores a `CallEvent` for every status update and marks the `CallJob` as `completed` or `failed` on terminal statuses (`completed`, `failed`, `busy`, `no-answer`, `canceled`).

---

## WebSocket — `/twilio/stream`

Twilio streams μ-law 8 kHz audio to this WebSocket endpoint. The server:

1. **Decodes** μ-law → PCM audio chunks.
2. **Accumulates** chunks until a threshold is reached, then sends the PCM buffer to **OpenAI Whisper** for transcription.
3. **Sends** the transcript plus conversation history to **GPT-4o-mini** to generate a reply.
4. **Converts** the reply to speech via **OpenAI TTS** (alloy voice), encodes it back to μ-law, and streams it to Twilio.
5. **Persists** every utterance as a `TranscriptLine` and agent reply as an `AgentMessage` in the database.

---

## Architecture Overview

```
POST /calls
    │
    ▼
CallQueue (in-memory, configurable concurrency)
    │
    ├─ DRY_RUN=true → simulate & mark completed
    └─ DRY_RUN=false → Twilio REST: calls.create()
                              │
                   Twilio dials the number
                              │
              POST /twilio/voice  (TwiML response)
                              │
                   <Connect><Stream …/>
                              │
              WS /twilio/stream (μ-law audio)
                    │          │
              Whisper STT   GPT-4o-mini
                    │          │
                   TTS ◄───────┘
                    │
               μ-law back to Twilio
                              │
              POST /twilio/status (lifecycle events)
```

**Persistence (SQLite via Prisma):**

| Model | Purpose |
|---|---|
| `CallJob` | One record per requested call; tracks phone, status, Twilio SID |
| `CallAttempt` | Individual dial attempts for a job |
| `CallEvent` | Raw Twilio status webhook payloads |
| `TranscriptLine` | Per-turn transcript (user & assistant) |
| `AgentMessage` | LLM message log |

---

## Testing

```bash
npm test
```

Jest tests cover:
- **CallQueue** – DRY_RUN processing, job-not-found handling, failure on Twilio error
- **Twilio routes** – TwiML generation, status callback event storage, terminal status mapping, missing `CallSid` validation
