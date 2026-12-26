'use client';

import React from 'react';

function renderInline(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={key++} style={{ fontWeight: 700, color: '#0F172A' }}>
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={key++}
          style={{
            padding: '1px 5px',
            borderRadius: '5px',
            background: '#F1F5F9',
            border: '1px solid #E2E8F0',
            fontSize: '12px',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            color: '#0F172A',
          }}
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={key++} style={{ fontStyle: 'italic' }}>
          {token.slice(1, -1)}
        </em>
      );
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

export function MarkdownRenderer({
  content,
  isStreaming = false,
}: {
  content: string;
  isStreaming?: boolean;
}) {
  if (!content) return null;

  const lines = content.split(/\r?\n/);
  const elements: React.ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const line = rawLine.trim();

    if (!line) {
      i++;
      continue;
    }

    // Horizontal rule
    if (/^[-*_]{3,}$/.test(line)) {
      elements.push(
        <hr key={key++} style={{ border: 'none', borderTop: '1px solid #E2E8F0', margin: '10px 0' }} />
      );
      i++;
      continue;
    }

    // Headings
    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const fontSize = level === 1 ? '15px' : level === 2 ? '14px' : '13px';
      elements.push(
        <div
          key={key++}
          style={{
            fontSize,
            fontWeight: 800,
            color: '#0F172A',
            marginTop: elements.length > 0 ? '10px' : '0',
            marginBottom: '4px',
            letterSpacing: '-0.01em',
          }}
        >
          {renderInline(headingMatch[2])}
        </div>
      );
      i++;
      continue;
    }

    // Markdown table
    if (line.startsWith('|') && i + 1 < lines.length && lines[i + 1].trim().startsWith('|')) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        tableLines.push(lines[i].trim());
        i++;
      }
      const parseRow = (row: string) =>
        row
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());

      const headers = parseRow(tableLines[0]);
      const dataRows = tableLines
        .slice(1)
        .filter((r) => !/^\|?[\s:-]+\|/.test(r))
        .map(parseRow);

      elements.push(
        <div
          key={key++}
          style={{
            overflowX: 'auto',
            margin: '8px 0',
            borderRadius: '10px',
            border: '1px solid #E2E8F0',
          }}
        >
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
            <thead>
              <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
                {headers.map((h, idx) => (
                  <th
                    key={idx}
                    style={{
                      textAlign: 'left',
                      padding: '7px 10px',
                      fontWeight: 700,
                      color: '#475569',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {dataRows.map((row, rIdx) => (
                <tr key={rIdx} style={{ borderBottom: rIdx < dataRows.length - 1 ? '1px solid #F1F5F9' : 'none' }}>
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} style={{ padding: '7px 10px', color: '#0F172A' }}>
                      {renderInline(cell)}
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

    // Unordered list
    if (/^[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i++;
      }
      elements.push(
        <ul
          key={key++}
          style={{
            margin: '4px 0 8px 0',
            paddingLeft: '18px',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          {items.map((item, idx) => (
            <li key={idx} style={{ color: '#1E293B', lineHeight: 1.5 }}>
              {renderInline(item)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      elements.push(
        <ol
          key={key++}
          style={{
            margin: '4px 0 8px 0',
            paddingLeft: '20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          {items.map((item, idx) => (
            <li key={idx} style={{ color: '#1E293B', lineHeight: 1.5 }}>
              {renderInline(item)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Normal paragraph
    elements.push(
      <p key={key++} style={{ margin: '0 0 6px 0', color: '#1E293B', lineHeight: 1.58 }}>
        {renderInline(line)}
      </p>
    );
    i++;
  }

  return (
    <div style={{ fontSize: '13px', wordBreak: 'break-word' }}>
      {elements}
      {isStreaming && (
        <span
          style={{
            display: 'inline-block',
            width: '7px',
            height: '14px',
            marginLeft: '3px',
            verticalAlign: 'text-bottom',
            borderRadius: '2px',
            background: '#059669',
            animation: 'aiCursorBlink 0.9s infinite',
          }}
        />
      )}
    </div>
  );
}

