# Repo Atlas

Repo Atlas turns any public GitHub repository into a plain-English guide for beginners. Every claim in the guide points to the file and line numbers it came from, so you can check it against the real code.

**Live demo:** https://repo-atlas-2.onrender.com/
*(The free server sleeps when unused, so the first load can take a minute.)*

## Why it exists

Reading an unfamiliar codebase is hard. Documentation is often outdated or missing. Repo Atlas reads the code itself and explains it, and it removes any explanation it can't back up with a real line of code.

## Features

- **Plain-English guide:** a summary, setup steps, and key concepts written for beginners.
- **Cited claims:** each claim links to a file and line range. Claims whose citations don't check out are removed, and the app reports how many were removed.
- **Diagrams:** architecture, module, and flow diagrams. Arrows that can't be matched to code are removed.
- **Explain this line:** click any line of code to get an explanation that quotes the line.
- **Learning path:** reading steps with checkpoint questions. Each question must be answered before the next step unlocks.
- **Accuracy tab:** shows recall, precision, and removal counts on a small test set of public repositories.

## How it works

1. You paste a public GitHub repository link.
2. The server fetches the repository's files at one specific commit through the GitHub API.
3. It ranks the files by importance and reads a selected set within a size limit (files over 65 KB are skipped).
4. Google's Gemini model writes the guide in a fixed format, with a citation for each claim.
5. The server checks every citation against the fetched files and removes any claim that fails.
6. Diagram arrows go through the same check.
7. The guide shows the commit it was based on, so every citation points to exact code.

Your Gemini key and GitHub token stay on the server. The browser never receives them.

## Requirements

- [Bun](https://bun.sh/) (the project includes `bun.lock`)
- A Gemini API key from [Google AI Studio](https://aistudio.google.com/)
- Optional: a GitHub token with **read-only** "Contents" permission, to raise GitHub's rate limit

## Running it locally

```bash
git clone https://github.com/khushidarak/Repo-Atlas.git
cd Repo-Atlas
bun install                
cp .env.example .env
```

Open `.env` and set:

```bash
GEMINI_API_KEY=your-gemini-key
GITHUB_TOKEN=your-github-token   # optional
```

Then start the app:

```bash
bun run dev               \
```

Open http://localhost:3000 in your browser.

## Environment variables

| Name | Required | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | Yes | Lets the server call Gemini to write guides. |
| `GITHUB_TOKEN` | No | Raises the GitHub API rate limit for public repos. Use a read-only token. |

Never commit your `.env` file. It is already listed in `.gitignore`.

## Deploying

The app runs as one Node server. In production it serves the built files from `dist/`.

1. Build the frontend: `bun run build`
2. Start the server with `NODE_ENV=production` and the environment variables above set.

On Render, set the build command to `bun install && bun run build` and the start command to the production start command. Add `GEMINI_API_KEY` (and optionally `GITHUB_TOKEN`) in the Render dashboard, not in a file.

## Accuracy

The Accuracy tab compares generated guides against a small set of facts written by hand for each test repository. The test set is small, so treat the numbers as an early measure, not a general result. Expanding the test set is on the roadmap.

## Limitations

- Works only on **public** repositories.
- Reads code without running it, so it cannot confirm that a project actually works.
- Reads only the files it selects within its size budget. Large projects may be only partly described.
- Cannot see behavior that comes from configuration, databases, or external services unless the code shows it.
- Diagram arrows show connections the app could verify, not every possible connection.
- Free-tier Gemini and GitHub limits can cause requests to fail on busy days.

## Roadmap

- Private repository support, with explicit consent.
- Search across the analyzed files.
- "What if I change this?" impact analysis.
- Larger accuracy test set.

## Tests

No automated tests yet. Type checking runs with `bun run lint`.

## Built with

Gemini API, React, TypeScript, Vite, Express, and the GitHub REST API.

## License

⚠️ Add a license here (for example MIT), or remove this section.
