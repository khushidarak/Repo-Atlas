# Repo Atlas

https://repo-atlas-2.onrender.com/

Repo Atlas turns a public GitHub repository into a plain-English guide for beginners. Each claim in the guide cites the file and lines it came from, so readers can check it against the code.

## Features

- **Plain-English guide:** a summary, setup steps, and key concepts written for beginners.
- **Cited claims:** each claim points to a file and line range. Claims whose citations don't support them are removed, and the app reports how many.
- **Diagrams:** architecture, module, and flow diagrams. Arrows that can't be matched to code are removed.
- **Explain this line:** click a line of code for an explanation that quotes the line.
- **Learning path:** reading steps with checkpoint questions that unlock the next step.
- **Accuracy tab:** recall, precision, and removal counts for a test set of public repositories.

## How it works

1. You enter a public GitHub repository link.
2. The server fetches the repository's files at a specific commit through the GitHub API.
3. It ranks the files by importance and reads a selected set within a size budget.
4. Gemini writes the guide in a fixed JSON format, with a citation for each claim.
5. The server checks each citation against the fetched files and removes any claim that fails.
6. Diagram arrows go through the same check.
7. The guide shows its commit reference, so every citation points to exact code.

The Gemini key and GitHub token stay on the server. The browser never receives them.

## Accuracy

The Accuracy tab compares the guides against a small set of facts I wrote by hand for each test repository. The set is small, so treat the numbers as an early measure, not a general result.

## Limitations

- Works only on public repositories.
- Reads code without running it, so it can't confirm that a project works.
- Covers only the files it reads. Large projects may be partly described.
- Can't see behavior that comes from configuration, databases, or external services unless the code shows it.
- Diagram arrows show connections the app could verify, not every possible connection.

## Running it locally

```bash
git clone https://github.com/khushidarak/Repo-Atlas.git
cd Repo-Atlas
[install command from package.json]
cp .env.example .env
# add GEMINI_API_KEY, and optionally a read-only GITHUB_TOKEN
[start command from package.json]
```

Use a GitHub token with "Contents: Read-only" permission only.

## Next steps

- Private repository support, with explicit consent.
- Search across the analyzed files.
- "What if I change this?" impact analysis.

## Built with

Gemini API, React, TypeScript, Vite, and the GitHub REST API.

---

Before you publish, fill in the two bracketed commands from your `package.json`, and confirm that `.env.example` contains only placeholder values.

