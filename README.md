# Second Brain iMessage

[![CI](https://github.com/YOUR_USERNAME/second-brain-imessage/actions/workflows/ci.yml/badge.svg)](https://github.com/YOUR_USERNAME/second-brain-imessage/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

> 🎵 *vibecoded*

A privacy-first system that syncs your iMessages to your own Supabase database and lets you search them using natural language via a Slack agent.

> **Your data stays yours.** Messages are stored in YOUR Supabase project—no third-party access.

## Features

- 🔄 **Real-time sync** — Electron app syncs messages every 30 seconds
- 🔍 **Semantic search** — Find messages by meaning, not just keywords
- 🤖 **Slack agent** — Ask natural language questions about your conversations
- 👤 **Contact matching** — Automatically links messages to contacts
- 🔒 **Privacy-first** — All data stored in your own Supabase instance

## Architecture

```
┌─────────────────────┐     ┌─────────────────────┐     ┌─────────────────────┐
│   Electron App      │────▶│     Supabase        │◀────│   Next.js API       │
│  (macOS Desktop)    │     │  (PostgreSQL +      │     │  (Slack Agent)      │
│                     │     │   pgvector)         │     │                     │
│  • Read iMessages   │     │  • contacts table   │     │  • Slack webhooks   │
│  • Read Contacts    │     │  • messages table   │     │  • Semantic search  │
│  • Sync every 30s   │     │  • embeddings       │     │  • Natural language │
└─────────────────────┘     └─────────────────────┘     └─────────────────────┘
```

## Quick Start

### Prerequisites

- Node.js 18+
- macOS (required for the Electron app)
- [Supabase](https://supabase.com) project
- [OpenAI](https://platform.openai.com) API key
- [Anthropic](https://console.anthropic.com) API key
- Slack workspace with a bot (for the agent)

### 1. Clone and Install

```bash
git clone https://github.com/YOUR_USERNAME/second-brain-imessage.git
cd second-brain-imessage
npm install
```

### 2. Set Up Supabase

1. Create a new [Supabase project](https://app.supabase.com)
2. Run the schema migration:
   ```bash
   # In the Supabase SQL editor, run:
   # supabase/schema.sql
   ```
3. Enable the `pgvector` extension (done automatically by the migration)
4. Create a storage bucket named `contact-photos` (optional, for contact photos)

### 3. Configure Environment

```bash
# API app
cp apps/api/env.example apps/api/.env.local

# Electron app
cp apps/electron/env.example apps/electron/.env
```

Fill in your credentials in each file.

### 4. Create Slack App

1. Go to [api.slack.com/apps](https://api.slack.com/apps) and create a new app
2. Add OAuth scopes: `app_mentions:read`, `chat:write`, `im:history`, `im:read`, `im:write`
3. Enable Events and subscribe to: `app_mention`, `message.im`
4. Set the Request URL to: `https://your-domain.com/api/slack`
5. Install the app to your workspace

### 5. Run the Apps

```bash
# Start the Electron app (macOS only)
npm run dev:electron

# Start the API server
npm run dev:api
```

On first run, macOS will prompt for **Full Disk Access** and **Contacts** permissions.

## Usage

Once set up, ask the Slack agent questions like:

- "What did I last chat about with Ashley?"
- "Find messages about the dinner party"
- "Search for messages mentioning the project deadline"
- "What did Sarah say about Friday?"

## Project Structure

```
second-brain-imessage/
├── apps/
│   ├── api/                    # Next.js API (Slack agent)
│   │   ├── app/api/slack/      # Slack webhook endpoint
│   │   ├── lib/                # Agent, search, embeddings
│   │   └── tests/              # Vitest tests
│   │
│   └── electron/               # Electron desktop app
│       ├── src/                # TypeScript source
│       └── renderer/           # UI
│
├── supabase/                   # Database migrations
└── package.json                # Monorepo root
```

## Development

```bash
# Install dependencies
npm install

# Run linter
npm run lint

# Run type checker
npm run typecheck

# Run tests
npm test

# Format code
npm run format
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for development guidelines.

## Security

- All data is stored in YOUR Supabase project
- API keys are never committed (see `.gitignore`)
- Slack requests are verified with signing secrets
- Row Level Security (RLS) policies included

For security concerns, see [SECURITY.md](SECURITY.md).

## Troubleshooting

### "iMessage database not found"

Grant **Full Disk Access** to the Electron app in System Preferences → Security & Privacy → Privacy.

### "Contacts database not available"

Grant **Contacts** access to the Electron app. This is optional—messages will still sync.

### Rate limits

OpenAI has rate limits on embeddings. The app batches requests to avoid this, but large message histories may require upgrading your OpenAI tier.

### Slack not responding

- Verify the webhook URL is correct
- Check that the signing secret matches
- Ensure the bot has required permissions and is in the channel

## License

[MIT](LICENSE) © Second Brain iMessage Contributors

---

**Privacy Note:** This project reads your personal iMessages and contacts. The data is only sent to YOUR Supabase project. Review the code before running if you have concerns.
