import React from 'react';
import katex from 'katex';

interface MathTextProps {
  text: string;
  className?: string;
}

function renderLatex(tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex, {
      displayMode,
      throwOnError: false,
      strict: false,
    });
  } catch {
    return tex;
  }
}

function renderInlineFormatting(segment: string, keyPrefix: string): React.ReactNode[] {
  // Split by $$...$$ or $...$ first
  const mathParts = segment.split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g);
  const nodes: React.ReactNode[] = [];

  mathParts.forEach((part, idx) => {
    if (!part) return;
    if (part.startsWith('$$') && part.endsWith('$$')) {
      const tex = part.slice(2, -2).trim();
      nodes.push(
        <span
          key={`${keyPrefix}-dm-${idx}`}
          className="my-2 block overflow-x-auto py-1 text-[#F8FAFC]"
          dangerouslySetInnerHTML={{ __html: renderLatex(tex, true) }}
        />
      );
      return;
    }
    if (part.startsWith('$') && part.endsWith('$')) {
      const tex = part.slice(1, -1).trim();
      nodes.push(
        <span
          key={`${keyPrefix}-im-${idx}`}
          className="inline-block align-middle text-[#F8FAFC]"
          dangerouslySetInnerHTML={{ __html: renderLatex(tex, false) }}
        />
      );
      return;
    }

    // Handle underlined clauses (__text__) and bold (**text**), ignoring blank underscores (_____)
    const styledParts = part.split(
      /((?<!_)__(?!_)[^_\n]+?(?<!_)__(?!_)|\*\*[^*\n]+?\*\*)/g
    );
    styledParts.forEach((sp, sIdx) => {
      if (!sp) return;
      if (sp.startsWith('__') && sp.endsWith('__') && sp.length > 4 && !/^_+$/.test(sp)) {
        nodes.push(
          <span
            key={`${keyPrefix}-u-${idx}-${sIdx}`}
            className="underline decoration-[#FCEE09] decoration-2 underline-offset-4 text-white"
          >
            {sp.slice(2, -2)}
          </span>
        );
      } else if (sp.startsWith('**') && sp.endsWith('**') && sp.length > 4 && !/^\*+$/.test(sp)) {
        nodes.push(
          <strong key={`${keyPrefix}-b-${idx}-${sIdx}`} className="font-semibold text-white">
            {sp.slice(2, -2)}
          </strong>
        );
      } else {
        nodes.push(<React.Fragment key={`${keyPrefix}-t-${idx}-${sIdx}`}>{sp}</React.Fragment>);
      }
    });
  });

  return nodes;
}

function isTableBlock(block: string): boolean {
  const lines = block.trim().split('\n');
  return lines.length >= 2 && lines[0].trim().startsWith('|') && lines[1].includes('---');
}

function renderMarkdownTable(block: string, key: string): React.ReactNode {
  const lines = block
    .trim()
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('|'));

  if (lines.length < 2) return <p key={key}>{block}</p>;

  const parseRow = (row: string) =>
    row
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());

  const headers = parseRow(lines[0]);
  const rows = lines.slice(2).map(parseRow);

  return (
    <div key={key} className="my-3 overflow-x-auto border border-[#00F0FF]/30 bg-[#080910]">
      <table className="w-full border-collapse text-left text-xs sm:text-sm">
        <thead>
          <tr className="border-b border-[#00F0FF]/30 bg-[#131520]">
            {headers.map((h, i) => (
              <th key={i} className="px-3 py-2 font-mono font-semibold text-[#00F0FF]">
                {renderInlineFormatting(h, `${key}-th-${i}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, rIdx) => (
            <tr key={rIdx} className="border-b border-white/10 last:border-b-0">
              {r.map((cell, cIdx) => (
                <td key={cIdx} className="px-3 py-2 text-[#E2E8F0]">
                  {renderInlineFormatting(cell, `${key}-td-${rIdx}-${cIdx}`)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function MathText({ text, className = '' }: MathTextProps) {
  if (!text) return null;
  const blocks = text.split(/\n\n+/);

  return (
    <div className={`space-y-2.5 leading-relaxed ${className}`}>
      {blocks.map((block, bIdx) => {
        if (isTableBlock(block)) {
          return renderMarkdownTable(block, `blk-${bIdx}`);
        }
        // Preserve single line breaks cleanly (e.g. bulleted notes)
        const lines = block.split('\n');
        return (
          <p key={`blk-${bIdx}`} className="whitespace-pre-wrap">
            {lines.map((ln, lIdx) => (
              <React.Fragment key={`ln-${bIdx}-${lIdx}`}>
                {renderInlineFormatting(ln, `b${bIdx}-l${lIdx}`)}
                {lIdx < lines.length - 1 && <br />}
              </React.Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}
