Here's a README draft. Fill in the bracketed parts with your own results before you publish, and delete any section you can't back up.

---

# Repo Atlas

Repo Atlas turns any public GitHub repository into a plain-English guide, with every claim checked against the actual code.

Paste a repository link, and Repo Atlas produces a guide covering what the project does, how to run it, its architecture, and where a beginner should start reading. Every claim links to the exact file and lines it came from. Claims and diagram arrows that can't be verified are removed, and the app reports how many.

## Features

- **Plain-English guide:** a summary, setup steps, and key concepts explained for beginners.
- **Checked citations:** each claim cites a file and line range. The app removes claims whose citations don't support them.
- **Architecture, module, and flow diagrams:** arrows are checked against the code, and unverifiable arrows are removed.
- **Explain this line:** click a line of code for a verified plain-English explanation.
- **Learning path with checkpoints:** each reading step ends with questions that unlock the next step.
- **Accuracy tab:** shows recall, precision, and removal counts for each test repository.

## How it works

1. You enter a public GitHub repository link.
2. The server fetches the repository's files at a specific commit, using the GitHub API.
3. It ranks files by importance and reads a selected set within a token budget.
4. Gemini writes the guide in a fixed JSON format, with a citation for each claim.
5. The server checks each citation against the fetched files, and removes any claim that fails.
6. Diagram arrows are checked the same way.
7. The guide is shown with its commit reference, so every citation points to exact code.

API keys stay on the server. The browser never receives the Gemini key or any GitHub token.

## Accuracy

I tested Repo Atlas on [10] public repositories, each with a list of expected facts I wrote myself.

| Metric | Result |
|---|---|
| Recall (expected facts found) | [X%] |
| Precision (claims that were correct) | [X%] |
| Claims removed by the citation check | [X of Y] |
| Diagram arrows verified | [X of Y] |

Full results and the test set are in the Accuracy tab.

## Limitations

- Works only on public repositories.
- Reads and explains code without running it, so it can't confirm that a project works.
- Covers only the files it reads. Large projects may be partly described.
- Can't see behavior from configuration, databases, or external services that isn't visible in the code.
- Architecture arrows show verified connections, not every possible one.

## Running it locally

```bash
git clone https://github.com/khushidarak/Repo-Atlas.git
cd Repo-Atlas
npm install
cp .env.example .env   # add your GEMINI_API_KEY and optional GITHUB_TOKEN
npm run dev
```

Use a read-only GitHub token with "Contents: Read-only" permission.

## What I'd build next

- Private repository support, with explicit consent and user accounts.
- Search across the analyzed files.
- "What if I change this?" impact analysis.
- A public accuracy page that anyone can rerun.

## Built with

Gemini API, React, TypeScript, Vite, and the GitHub REST API.

---

Before you publish, check that the install commands match your actual `package.json` scripts, and that `.env.example` contains only placeholder values.
