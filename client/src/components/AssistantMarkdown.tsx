import type { ReactNode } from "react";

/**
 * Lightweight, safe markdown for assistant chat messages.
 *
 * Replaces `streamdown` (which bundled shiki + mermaid + katex — a ~13 MB
 * route chunk) behind /ai-assistant. A shopping assistant emits prose,
 * lists, links and the occasional table/code block; it does not need
 * syntax highlighting, diagrams or math typesetting, so those render as
 * honest plain fallbacks (fenced code as <pre>, mermaid/math source shown
 * verbatim) instead of being silently dropped.
 *
 * Safety: never uses dangerouslySetInnerHTML — every string goes through
 * React text rendering, so raw HTML in a message is shown, not executed.
 * Links/images only render for http(s), mailto, or same-site relative URLs;
 * anything else (javascript:, data:, …) degrades to plain text.
 *
 * Supported: headings, paragraphs, bold/italic/strikethrough, inline code,
 * links, images, unordered/ordered lists, blockquotes, horizontal rules,
 * fenced code blocks, and GFM pipe tables. Unterminated inline markup
 * (mid-stream) renders as literal text until it closes.
 */

const SAFE_URL = /^(https?:\/\/|mailto:|\/(?!\/)|#)/i;

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  // One pass, alternation ordered so code spans and links win over emphasis.
  const pattern =
    /(`[^`\n]+`)|(!\[[^\]\n]*\]\([^)\s]+(?:\s+"[^"]*")?\))|(\[[^\]\n]+\]\([^)\s]+(?:\s+"[^"]*")?\))|(\*\*[^*\n]+\*\*|__[^_\n]+__)|(~~[^~\n]+~~)|(\*[^*\n]+\*|(?<![\w])_[^_\n]+_(?![\w]))/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let i = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const token = match[0];
    const key = `${keyPrefix}-${i++}`;
    if (match[1]) {
      nodes.push(
        <code
          key={key}
          className="rounded bg-background/60 px-1 py-0.5 font-mono text-[0.85em]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (match[2] || match[3]) {
      const link = /^(!?)\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)$/.exec(token);
      const label = link?.[2] ?? token;
      const url = link?.[3] ?? "";
      if (!SAFE_URL.test(url)) {
        nodes.push(label);
      } else if (match[2]) {
        nodes.push(
          <img
            key={key}
            src={url}
            alt={label}
            className="max-w-full rounded"
            loading="lazy"
          />
        );
      } else {
        const external = /^https?:\/\//i.test(url);
        nodes.push(
          <a
            key={key}
            href={url}
            className="font-medium underline underline-offset-2"
            {...(external
              ? { target: "_blank", rel: "noopener noreferrer" }
              : {})}
          >
            {renderInline(label, key)}
          </a>
        );
      }
    } else if (match[4]) {
      nodes.push(
        <strong key={key}>{renderInline(token.slice(2, -2), key)}</strong>
      );
    } else if (match[5]) {
      nodes.push(<del key={key}>{renderInline(token.slice(2, -2), key)}</del>);
    } else if (match[6]) {
      nodes.push(<em key={key}>{renderInline(token.slice(1, -1), key)}</em>);
    }
    last = match.index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map(cell => cell.trim());
}

const isTableSeparator = (line: string) =>
  /^\s*\|?[\s:|-]+\|?\s*$/.test(line) &&
  line.includes("-") &&
  line.includes("|");

export function AssistantMarkdown({ children }: { children: string }) {
  const lines = (children ?? "").replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let blockKey = 0;
  const nextKey = () => `b${blockKey++}`;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code (incl. mermaid/math fences: shown verbatim, not rendered).
    const fence = /^\s*```(\S*)\s*$/.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i]))
        body.push(lines[i++]);
      i++; // closing fence (or EOF mid-stream)
      blocks.push(
        <pre
          key={nextKey()}
          className="my-2 overflow-x-auto rounded bg-background/60 p-2 font-mono text-xs"
          data-language={fence[1] || undefined}
        >
          <code>{body.join("\n")}</code>
        </pre>
      );
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = Math.min(heading[1].length + 2, 6); // chat bubble: start at h3
      const Tag = `h${level}` as "h3" | "h4" | "h5" | "h6";
      blocks.push(
        <Tag key={nextKey()} className="mt-2 mb-1 font-semibold first:mt-0">
          {renderInline(heading[2], nextKey())}
        </Tag>
      );
      i++;
      continue;
    }

    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      blocks.push(
        <hr key={nextKey()} className="my-2 border-current opacity-30" />
      );
      i++;
      continue;
    }

    // GFM pipe table: header row + separator row + body rows.
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const header = splitTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        rows.push(splitTableRow(lines[i++]));
      }
      const key = nextKey();
      blocks.push(
        <div key={key} className="my-2 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr>
                {header.map((cell, c) => (
                  <th
                    key={c}
                    className="border-b border-current/30 px-2 py-1 font-semibold"
                  >
                    {renderInline(cell, `${key}-h${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, r) => (
                <tr key={r}>
                  {header.map((_, c) => (
                    <td
                      key={c}
                      className="border-b border-current/10 px-2 py-1"
                    >
                      {renderInline(row[c] ?? "", `${key}-${r}-${c}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quote.push(lines[i++].replace(/^\s*>\s?/, ""));
      }
      const key = nextKey();
      blocks.push(
        <blockquote
          key={key}
          className="my-2 border-l-2 border-current/40 pl-3 italic"
        >
          {renderInline(quote.join(" "), key)}
        </blockquote>
      );
      continue;
    }

    const unordered = /^\s*[-*•]\s+(.*)$/;
    const ordered = /^\s*\d+[.)]\s+(.*)$/;
    if (unordered.test(line) || ordered.test(line)) {
      const isOrdered = ordered.test(line) && !unordered.test(line);
      const itemPattern = isOrdered ? ordered : unordered;
      const items: string[] = [];
      while (i < lines.length) {
        const item = itemPattern.exec(lines[i]);
        if (item) {
          items.push(item[1]);
          i++;
        } else if (/^\s{2,}\S/.test(lines[i]) && items.length) {
          // Indented continuation / nested item: flatten into the parent item.
          items[items.length - 1] +=
            ` ${lines[i].trim().replace(/^[-*•]\s+/, "")}`;
          i++;
        } else break;
      }
      const key = nextKey();
      const ListTag = isOrdered ? "ol" : "ul";
      blocks.push(
        <ListTag
          key={key}
          className={`my-1 space-y-1 pl-5 ${isOrdered ? "list-decimal" : "list-disc"}`}
        >
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, `${key}-${idx}`)}</li>
          ))}
        </ListTag>
      );
      continue;
    }

    // Paragraph: consume until a blank line or the start of another block.
    const para: string[] = [line.trim()];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\s*```/.test(lines[i]) &&
      !/^#{1,6}\s+/.test(lines[i]) &&
      !/^\s*[-*•]\s+/.test(lines[i]) &&
      !/^\s*\d+[.)]\s+/.test(lines[i]) &&
      !/^\s*>\s?/.test(lines[i]) &&
      !(
        lines[i].includes("|") &&
        i + 1 < lines.length &&
        isTableSeparator(lines[i + 1])
      )
    ) {
      para.push(lines[i].trim());
      i++;
    }
    const key = nextKey();
    blocks.push(
      <p key={key} className="my-1 text-sm first:mt-0 last:mb-0">
        {para.flatMap((part, idx) =>
          idx === 0
            ? renderInline(part, `${key}-${idx}`)
            : [
                <br key={`${key}-br${idx}`} />,
                ...renderInline(part, `${key}-${idx}`),
              ]
        )}
      </p>
    );
  }

  return <div className="text-sm break-words">{blocks}</div>;
}
