import React from 'react';
import katex from 'katex';

interface MarkdownViewProps {
  content: string;
}

/**
 * Render LaTeX-grade editorial Markdown + KaTeX math formulas.
 * Supports display math ($$...$$, \[...\]), inline math ($...$, \(...\)),
 * fenced code blocks, academic callout quotes, headings, lists, and rules.
 */
export function MarkdownView({ content }: MarkdownViewProps) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];

  let listBuffer: string[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let i = 0;

  const flushList = (keyBase: number) => {
    if (!listBuffer.length || !listType) return;
    const Tag = listType;
    blocks.push(
      <Tag key={`list-${keyBase}`} className={listType === 'ul' ? 'latex-ul' : 'latex-ol'}>
        {listBuffer.map((item, idx) => (
          <li key={idx}>
            <InlineRichText text={item} />
          </li>
        ))}
      </Tag>
    );
    listBuffer = [];
    listType = null;
  };

  while (i < lines.length) {
    const rawLine = lines[i];
    const line = rawLine.trim();

    if (!line) {
      flushList(i);
      i += 1;
      continue;
    }

    // Fenced code block ```...```
    if (line.startsWith('```')) {
      flushList(i);
      const codeLines: string[] = [];
      const startIdx = i;
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1; // skip closing fence
      blocks.push(
        <pre key={`code-${startIdx}`} className="latex-pre">
          <code>{codeLines.join('\n')}</code>
        </pre>
      );
      continue;
    }

    // Display math block $$...$$ (single-line or multi-line)
    if (line.startsWith('$$')) {
      flushList(i);
      const startIdx = i;
      let tex = '';
      if (line.length > 4 && line.endsWith('$$')) {
        tex = line.slice(2, -2).trim();
        i += 1;
      } else {
        const mathLines: string[] = [line.slice(2)];
        i += 1;
        while (i < lines.length) {
          const cur = lines[i].trim();
          if (cur.endsWith('$$')) {
            mathLines.push(cur.slice(0, -2));
            i += 1;
            break;
          }
          mathLines.push(lines[i]);
          i += 1;
        }
        tex = mathLines.join('\n').trim();
      }
      blocks.push(<MathBlock key={`math-${startIdx}`} tex={tex} />);
      continue;
    }

    // Display math block \[...\]
    if (line.startsWith('\\[')) {
      flushList(i);
      const startIdx = i;
      let tex = '';
      if (line.endsWith('\\]') && line.length > 4) {
        tex = line.slice(2, -2).trim();
        i += 1;
      } else {
        const mathLines: string[] = [line.slice(2)];
        i += 1;
        while (i < lines.length) {
          const cur = lines[i].trim();
          if (cur.endsWith('\\]')) {
            mathLines.push(cur.slice(0, -2));
            i += 1;
            break;
          }
          mathLines.push(lines[i]);
          i += 1;
        }
        tex = mathLines.join('\n').trim();
      }
      blocks.push(<MathBlock key={`mathb-${startIdx}`} tex={tex} />);
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,})$/.test(line)) {
      flushList(i);
      blocks.push(<hr key={`hr-${i}`} className="latex-rule" />);
      i += 1;
      continue;
    }

    // Headings
    if (line.startsWith('### ')) {
      flushList(i);
      blocks.push(
        <h3 key={`h3-${i}`} className="latex-h3">
          <InlineRichText text={line.slice(4)} />
        </h3>
      );
      i += 1;
      continue;
    }
    if (line.startsWith('## ') || line.startsWith('# ')) {
      flushList(i);
      const text = line.startsWith('## ') ? line.slice(3) : line.slice(2);
      blocks.push(
        <h2 key={`h2-${i}`} className="latex-h2">
          <InlineRichText text={text} />
        </h2>
      );
      i += 1;
      continue;
    }

    // Blockquote / LaTeX remark box (merge consecutive > lines)
    if (line.startsWith('> ')) {
      flushList(i);
      const startIdx = i;
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('> ')) {
        quoteLines.push(lines[i].trim().slice(2));
        i += 1;
      }
      blocks.push(
        <blockquote key={`q-${startIdx}`} className="latex-callout">
          {quoteLines.map((ql, qIdx) => (
            <p key={qIdx} className="latex-callout-p">
              <InlineRichText text={ql} />
            </p>
          ))}
        </blockquote>
      );
      continue;
    }

    // Markdown task list items (- [ ] / - [x])
    const taskMatch = line.match(/^[-*]\s+\[([ xX])\]\s+(.*)$/);
    if (taskMatch) {
      flushList(i);
      const checked = taskMatch[1].toLowerCase() === 'x';
      blocks.push(
        <div key={`task-${i}`} className={`latex-task-row ${checked ? 'is-checked' : ''}`}>
          <span className="latex-task-box" aria-hidden="true">
            {checked ? '✓' : ''}
          </span>
          <span className="latex-task-text">
            <InlineRichText text={taskMatch[2]} />
          </span>
        </div>
      );
      i += 1;
      continue;
    }

    // Lists
    const ulMatch = line.match(/^[-*•]\s+(.*)$/);
    if (ulMatch) {
      if (listType && listType !== 'ul') flushList(i);
      listType = 'ul';
      listBuffer.push(ulMatch[1]);
      i += 1;
      continue;
    }

    const olMatch = line.match(/^\d+[.)、]\s+(.*)$/);
    if (olMatch) {
      if (listType && listType !== 'ol') flushList(i);
      listType = 'ol';
      listBuffer.push(olMatch[1]);
      i += 1;
      continue;
    }

    flushList(i);
    blocks.push(
      <p key={`p-${i}`} className="latex-p">
        <InlineRichText text={line} />
      </p>
    );
    i += 1;
  }

  flushList(lines.length + 1);

  return <article className="latex-article">{blocks}</article>;
}

function MathBlock({ tex }: { tex: string }) {
  const html = renderKatex(tex, true);
  return (
    <div
      className="latex-display-math"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

/**
 * Reusable inline rich text renderer supporting KaTeX ($...$ and \(...\)),
 * highlight markers (==...==), bold (**...**), and inline code (`...`).
 * Used across notes, flashcards, glossary cards, and checklists.
 */
export function InlineRichText({ text }: { text: string }) {
  // Tokenize inline math, highlight markers, bold, and inline code cleanly
  const pattern =
    /(\$\$[^$]+\$\$|\\\[[^\]]+\\\]|\\\([^)]+\\\)|\$(?!\s)([^$\n]+?)(?<!\s)\$|==[^=\n]+==|\*\*[^*]+\*\*|`[^`]+`)/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(
        <React.Fragment key={key++}>{text.slice(lastIndex, match.index)}</React.Fragment>
      );
    }

    const token = match[0];

    if (token.startsWith('$$') && token.endsWith('$$')) {
      const html = renderKatex(token.slice(2, -2).trim(), true);
      parts.push(
        <span
          key={key++}
          className="latex-inline-block-math"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    } else if (token.startsWith('\\[') && token.endsWith('\\]')) {
      const html = renderKatex(token.slice(2, -2).trim(), true);
      parts.push(
        <span
          key={key++}
          className="latex-inline-block-math"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    } else if (token.startsWith('\\(') && token.endsWith('\\)')) {
      const html = renderKatex(token.slice(2, -2).trim(), false);
      parts.push(
        <span
          key={key++}
          className="latex-inline-math"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    } else if (token.startsWith('$') && token.endsWith('$')) {
      const html = renderKatex(token.slice(1, -1).trim(), false);
      parts.push(
        <span
          key={key++}
          className="latex-inline-math"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    } else if (token.startsWith('==') && token.endsWith('==') && token.length > 4) {
      parts.push(
        <mark key={key++} className="note-highlight">
          <InlineRichText text={token.slice(2, -2)} />
        </mark>
      );
    } else if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      parts.push(
        <strong key={key++}>
          <InlineRichText text={token.slice(2, -2)} />
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      parts.push(
        <code key={key++} className="latex-code">
          {token.slice(1, -1)}
        </code>
      );
    } else {
      parts.push(<React.Fragment key={key++}>{token}</React.Fragment>);
    }

    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(<React.Fragment key={key++}>{text.slice(lastIndex)}</React.Fragment>);
  }

  return <>{parts}</>;
}

function renderKatex(tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex, {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
    });
  } catch {
    return escapeHtml(tex);
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
