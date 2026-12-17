import React from 'react';

interface MarkdownViewProps {
  content: string;
}

/**
 * Lightweight, zero-dependency Markdown renderer styled for crisp editorial readability.
 * Supports headings, bullet/ordered lists, blockquotes, inline bold/italic/code, and paragraphs.
 */
export function MarkdownView({ content }: MarkdownViewProps) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let listBuffer: string[] = [];
  let listType: 'ul' | 'ol' | null = null;

  const flushList = (keyBase: number) => {
    if (!listBuffer.length || !listType) return;
    const Tag = listType;
    blocks.push(
      <Tag key={`list-${keyBase}`} className={listType === 'ul' ? 'md-ul' : 'md-ol'}>
        {listBuffer.map((item, idx) => (
          <li key={idx}>{renderInline(item)}</li>
        ))}
      </Tag>
    );
    listBuffer = [];
    listType = null;
  };

  lines.forEach((rawLine, index) => {
    const line = rawLine.trim();

    if (!line) {
      flushList(index);
      return;
    }

    if (line.startsWith('### ')) {
      flushList(index);
      blocks.push(
        <h3 key={index} className="md-h3">
          {renderInline(line.slice(4))}
        </h3>
      );
      return;
    }
    if (line.startsWith('## ')) {
      flushList(index);
      blocks.push(
        <h2 key={index} className="md-h2">
          {renderInline(line.slice(3))}
        </h2>
      );
      return;
    }
    if (line.startsWith('# ')) {
      flushList(index);
      blocks.push(
        <h2 key={index} className="md-h2">
          {renderInline(line.slice(2))}
        </h2>
      );
      return;
    }

    if (line.startsWith('> ')) {
      flushList(index);
      blocks.push(
        <blockquote key={index} className="md-quote">
          {renderInline(line.slice(2))}
        </blockquote>
      );
      return;
    }

    const ulMatch = line.match(/^[-*•]\s+(.*)$/);
    if (ulMatch) {
      if (listType && listType !== 'ul') flushList(index);
      listType = 'ul';
      listBuffer.push(ulMatch[1]);
      return;
    }

    const olMatch = line.match(/^\d+[.)、]\s+(.*)$/);
    if (olMatch) {
      if (listType && listType !== 'ol') flushList(index);
      listType = 'ol';
      listBuffer.push(olMatch[1]);
      return;
    }

    flushList(index);
    blocks.push(
      <p key={index} className="md-p">
        {renderInline(line)}
      </p>
    );
  });

  flushList(lines.length + 1);

  return <div className="md-body">{blocks}</div>;
}

function renderInline(text: string): React.ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return <strong key={i}>{tok.slice(2, -2)}</strong>;
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code key={i} className="md-code">
          {tok.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
}
