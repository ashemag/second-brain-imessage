# Contributing to Second Brain iMessage

Thank you for your interest in contributing! This document provides guidelines and information for contributors.

## Code of Conduct

Please read and follow our [Code of Conduct](CODE_OF_CONDUCT.md).

## Getting Started

### Prerequisites

- Node.js 18+
- macOS (required for the Electron app)
- A Supabase project
- OpenAI API key
- (Optional) Slack workspace for testing the agent

### Development Setup

1. **Fork and clone the repository**

   ```bash
   git clone https://github.com/YOUR_USERNAME/second-brain-imessage.git
   cd second-brain-imessage
   ```

2. **Install dependencies**

   ```bash
   npm install
   ```

3. **Set up environment variables**

   ```bash
   # API app
   cp apps/api/env.example apps/api/.env.local

   # Electron app
   cp apps/electron/env.example apps/electron/.env
   ```

   Fill in your credentials in each `.env` file.

4. **Set up Supabase**

   Run the migration in `supabase/schema.sql` against your Supabase project.

5. **Run the apps**

   ```bash
   # API (Next.js)
   npm run dev:api

   # Electron (requires Full Disk Access on macOS)
   npm run dev:electron
   ```

## Development Workflow

### Branch Naming

- `feature/description` – New features
- `fix/description` – Bug fixes
- `docs/description` – Documentation updates
- `refactor/description` – Code refactoring

### Commit Messages

We follow [Conventional Commits](https://www.conventionalcommits.org/):

```
feat: add semantic search for group chats
fix: handle empty message text gracefully
docs: update setup instructions for Slack
refactor: extract embedding logic to shared module
```

### Code Style

- We use **Prettier** for formatting and **ESLint** for linting
- Run `npm run lint` before committing
- Run `npm run format` to auto-format code

### Testing

```bash
# Run all tests
npm test

# Run tests in watch mode (api only)
npm run test --workspace=@second-brain/api -- --watch
```

## Pull Request Process

1. **Create a feature branch** from `main`
2. **Make your changes** with clear, atomic commits
3. **Write/update tests** for new functionality
4. **Run the full check suite**:
   ```bash
   npm run lint
   npm run typecheck
   npm test
   ```
5. **Open a Pull Request** with:
   - Clear description of changes
   - Link to any related issues
   - Screenshots for UI changes

### PR Review

- All PRs require at least one review
- CI must pass before merging
- Keep PRs focused and reasonably sized

## Project Structure

```
second-brain-imessage/
├── apps/
│   ├── api/          # Next.js API (Slack agent)
│   │   ├── app/      # Next.js App Router
│   │   ├── lib/      # Core logic (agent, search, embeddings)
│   │   └── tests/    # Vitest tests
│   │
│   └── electron/     # Electron desktop app (macOS)
│       ├── src/      # TypeScript source
│       └── renderer/ # UI
│
├── supabase/         # Database migrations
└── package.json      # Monorepo root
```

## Reporting Bugs

Open an issue with:

- Clear title and description
- Steps to reproduce
- Expected vs actual behavior
- macOS version, Node version
- Relevant logs or screenshots

## Feature Requests

Open an issue with:

- Clear description of the feature
- Use case / motivation
- Proposed implementation (optional)

## Security

Please report security vulnerabilities privately. See [SECURITY.md](SECURITY.md).

## Questions?

Open a discussion or issue—we're happy to help!

