/**
 * Export the complete Repo Atlas field guide to a clean Markdown document,
 * including Mermaid diagram blocks, verified citations, quiz, and glossary.
 */

import type { AnalysisResult } from '../types';
import { getAccurateLayerLabel, normalizeComponentLayer } from './architectureLayers';

function citeText(filePath: string, lineStart: number, lineEnd: number): string {
  const range = lineStart === lineEnd ? `line ${lineStart}` : `lines ${lineStart}–${lineEnd}`;
  return `\`${filePath}: ${range}\``;
}

export function buildGuideMarkdown(analysis: AnalysisResult): string {
  const { repo, guide, diagrams, diagramAudit, glossary, quiz, budget, citationAudit, explanationLevel } = analysis;
  const lines: string[] = [];

  lines.push(`# Repo Atlas Guide: ${repo.owner}/${repo.repo}`);
  lines.push('');
  lines.push(`- **Owner / Repository:** \`${repo.owner}\` / \`${repo.repo}\``);
  lines.push(`- **Repository URL:** ${repo.htmlUrl}`);
  lines.push(`- **Branch / Commit:** \`${repo.defaultBranch}\` (${repo.latestCommitSha ? repo.latestCommitSha.slice(0, 7) : 'latest'})`);
  lines.push(`- **Explanation Level:** ${explanationLevel === 'beginner' ? 'Beginner' : 'Experienced'}`);
  lines.push(`- **Files Read:** ${budget.readCount} of ${budget.totalTreeEntries} (~${budget.tokensUsed.toLocaleString()} tokens)`);
  lines.push(`- **Time Taken:** ${(analysis.durationMs / 1000).toFixed(1)}s`);
  lines.push(`- **Citation Check:** ${citationAudit.verifiedCount} verified, ${citationAudit.removedCount} removed`);
  lines.push(`- **Diagram Check:** ${diagramAudit.verifiedCount} arrows verified, ${diagramAudit.removedCount} removed`);
  lines.push('');

  // 01. At a glance
  lines.push('## 1. At a glance');
  lines.push('');
  lines.push(guide.summary.what_it_does);
  lines.push('');
  lines.push(`**Who it is for:** ${guide.summary.who_its_for}`);
  lines.push('');
  lines.push(`**Main language(s):** ${guide.summary.main_languages.join(', ') || repo.primaryLanguage || 'Not specified'}`);
  lines.push('');
  if (guide.summary.citations.length > 0) {
    lines.push('**Citations:**');
    for (const c of guide.summary.citations) {
      lines.push(`- ${c.claim} (${citeText(c.file_path, c.line_start, c.line_end)})`);
    }
    lines.push('');
  }

  // 02. How to run it
  lines.push('## 2. How to run it');
  lines.push('');
  if (guide.setup_steps.note) {
    lines.push(`> ${guide.setup_steps.note}`);
    lines.push('');
  }
  if (guide.setup_steps.steps.length === 0) {
    lines.push('Exact setup commands were not found in the files read.');
    lines.push('');
  } else {
    guide.setup_steps.steps.forEach((step, idx) => {
      lines.push(`${idx + 1}. ${step.instruction} (${citeText(step.file_path, step.line_start, step.line_end)})`);
      if (step.command) {
        lines.push('   ```bash');
        lines.push(`   ${step.command}`);
        lines.push('   ```');
      }
    });
    lines.push('');
  }

  // 03. Diagrams
  lines.push('## 3. Diagrams');
  lines.push('');
  if (analysis.architecture && analysis.architecture.components.length > 0) {
    const arch = analysis.architecture;
    lines.push(`### ${arch.title} (Architecture — components)`);
    lines.push('');
    lines.push(arch.description);
    lines.push('');
    lines.push('**Components:**');
    for (const comp of arch.components) {
      const normalizedLayer = normalizeComponentLayer(comp);
      const layerLabel = getAccurateLayerLabel(normalizedLayer, [comp]) || 'Processing';
      lines.push(
        `- **${comp.name}** (${layerLabel}, ${comp.fileCount} ${comp.fileCount === 1 ? 'file' : 'files'}): ${comp.description} — Files: ${comp.files.map((f) => `\`${f}\``).join(', ')}`
      );
    }
    lines.push('');
    lines.push('#### Overview');
    lines.push('```mermaid');
    lines.push(arch.mermaidOverview);
    lines.push('```');
    lines.push('');
    lines.push('#### Detailed');
    lines.push('```mermaid');
    lines.push(arch.mermaidDetailed);
    lines.push('```');
    lines.push('');
    if (arch.arrows.length > 0) {
      lines.push('**Verified component connections:**');
      for (const arrow of arch.arrows) {
        lines.push(
          `- **${arrow.fromName}** -> **${arrow.toName}** (${arrow.label}) — ${citeText(arrow.file_path, arrow.line_start, arrow.line_end)}`
        );
      }
      lines.push('');
    }
    if (arch.removedComponentCount > 0 || arch.removedArrowCount > 0) {
      lines.push(
        `*Architecture check removed ${arch.removedComponentCount} unverifiable component(s) and ${arch.removedArrowCount} unverifiable arrow(s).*`
      );
      lines.push('');
    }
  }

  if (diagrams.length === 0 && !analysis.architecture?.components.length) {
    lines.push('No verified diagrams were available for this repository.');
    lines.push('');
  } else {
    for (const d of diagrams) {
      lines.push(`### ${d.title} (${d.view} — ${d.area})`);
      lines.push('');
      lines.push(d.description);
      lines.push('');
      lines.push('#### Overview');
      lines.push('```mermaid');
      lines.push(d.mermaidOverview);
      lines.push('```');
      lines.push('');
      lines.push('#### Detailed');
      lines.push('```mermaid');
      lines.push(d.mermaidDetailed);
      lines.push('```');
      lines.push('');
      if (d.arrows.length > 0) {
        lines.push('**Verified arrow citations:**');
        for (const arrow of d.arrows) {
          lines.push(
            `- \`${arrow.from}\` -> \`${arrow.to}\` (${arrow.label}) — ${citeText(arrow.file_path, arrow.line_start, arrow.line_end)}`
          );
        }
        lines.push('');
      }
      if (d.removedCount > 0) {
        lines.push(`*Diagram check removed ${d.removedCount} unverifiable arrow(s) from this diagram.*`);
        lines.push('');
      }
    }
  }

  // 04. Project map
  lines.push('## 4. Project map');
  lines.push('');
  for (const node of guide.project_map) {
    const label = node.kind === 'folder' ? `${node.path}/` : node.path;
    lines.push(`- **\`${label}\`** — ${node.description} (${citeText(node.file_path, node.line_start, node.line_end)})`);
  }
  lines.push('');

  // 05. Key concepts
  lines.push('## 5. Key concepts');
  lines.push('');
  for (const concept of guide.key_concepts) {
    lines.push(`### ${concept.name}`);
    lines.push(`${concept.explanation} (${citeText(concept.file_path, concept.line_start, concept.line_end)})`);
    lines.push('');
  }

  // 06. Reading path
  lines.push('## 6. Reading path');
  lines.push('');
  for (const step of guide.reading_path) {
    lines.push(
      `${step.order}. **\`${step.file_path}\`** — ${step.reason} (${citeText(step.file_path, step.line_start, step.line_end)})`
    );
  }
  lines.push('');

  // Quiz
  if (quiz.length > 0) {
    lines.push('## 7. Quick comprehension quiz');
    lines.push('');
    quiz.forEach((q, idx) => {
      lines.push(`**Q${idx + 1}. ${q.question}**`);
      q.options.forEach((opt, oi) => {
        const letter = String.fromCharCode(65 + oi);
        lines.push(`- ${letter}. ${opt}`);
      });
      const answerLetter = String.fromCharCode(65 + q.correctIndex);
      lines.push(`- *Answer:* ${answerLetter} — ${q.explanation} (${citeText(q.file_path, q.line_start, q.line_end)})`);
      lines.push('');
    });
  }

  // Glossary
  if (glossary.length > 0) {
    lines.push('## 8. Glossary');
    lines.push('');
    for (const item of glossary) {
      lines.push(
        `- **${item.term}:** ${item.definition} (${citeText(item.file_path, item.line_start, item.line_end)})`
      );
    }
    lines.push('');
  }

  // All verified citations
  if (guide.citations.length > 0) {
    lines.push('## Appendix: Verified citations');
    lines.push('');
    for (const c of guide.citations) {
      lines.push(`- ${c.claim} — ${citeText(c.file_path, c.line_start, c.line_end)}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function downloadGuideAsMarkdown(analysis: AnalysisResult): void {
  const markdown = buildGuideMarkdown(analysis);
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const safeName = analysis.repo.fullName.replace(/[^a-zA-Z0-9._-]+/g, '-').toLowerCase();

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `repo-atlas-${safeName}.md`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
