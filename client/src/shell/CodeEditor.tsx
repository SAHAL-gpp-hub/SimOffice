import React, { useMemo, useRef } from 'react';

interface CodeEditorProps {
  id?: string;
  value: string;
  language: 'js' | 'json' | 'text';
  disabled?: boolean;
  ariaLabel?: string;
  onChange: (nextValue: string) => void;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const JS_TOKEN_RE =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b(?:const|let|var|function|return|if|else|for|while|class|constructor|new|this|require|module|exports|async|await|try|catch|throw|true|false|null|undefined|typeof|switch|case|break|continue|import|from|export|default)\b|\b\d+(?:\.\d+)?\b)/g;

const JSON_TOKEN_RE =
  /("(?:\\.|[^"\\])*"(?=\s*:)|"(?:\\.|[^"\\])*"|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?)/g;

function highlightCode(source: string, language: 'js' | 'json' | 'text'): string {
  if (language === 'text') return escapeHtml(source);

  const re = language === 'json' ? JSON_TOKEN_RE : JS_TOKEN_RE;
  let result = '';
  let lastIndex = 0;

  for (const match of source.matchAll(re)) {
    const idx = match.index ?? 0;
    const token = match[0];
    if (idx > lastIndex) {
      result += escapeHtml(source.slice(lastIndex, idx));
    }

    let cls = 'tok-default';
    if (language === 'json') {
      if (token.startsWith('"')) {
        const rest = source.slice(idx + token.length);
        cls = /^\s*:/.test(rest) ? 'tok-key' : 'tok-string';
      } else if (/^(true|false|null)$/.test(token)) {
        cls = 'tok-bool';
      } else {
        cls = 'tok-number';
      }
    } else if (token.startsWith('//') || token.startsWith('/*')) {
      cls = 'tok-comment';
    } else if (token.startsWith('"') || token.startsWith("'") || token.startsWith('`')) {
      cls = 'tok-string';
    } else if (/^(true|false|null|undefined)$/.test(token)) {
      cls = 'tok-bool';
    } else if (/^\d/.test(token)) {
      cls = 'tok-number';
    } else {
      cls = 'tok-keyword';
    }

    result += `<span class="${cls}">${escapeHtml(token)}</span>`;
    lastIndex = idx + token.length;
  }

  if (lastIndex < source.length) {
    result += escapeHtml(source.slice(lastIndex));
  }
  // Trailing newline ensures the final blank line renders identically to textarea
  return source.endsWith('\n') ? `${result}\n` : result;
}

export function CodeEditor({
  id,
  value,
  language,
  disabled,
  ariaLabel,
  onChange,
}: CodeEditorProps) {
  const gutterRef = useRef<HTMLDivElement>(null);
  const highlightRef = useRef<HTMLPreElement>(null);

  const lineCount = useMemo(() => Math.max(1, value.split('\n').length), [value]);
  const highlightedHtml = useMemo(() => highlightCode(value, language), [value, language]);

  const handleScroll = (e: React.UIEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    if (gutterRef.current) gutterRef.current.scrollTop = el.scrollTop;
    if (highlightRef.current) {
      highlightRef.current.scrollTop = el.scrollTop;
      highlightRef.current.scrollLeft = el.scrollLeft;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const next = `${value.slice(0, start)}  ${value.slice(end)}`;
      onChange(next);
      requestAnimationFrame(() => {
        target.selectionStart = target.selectionEnd = start + 2;
      });
    }
  };

  return (
    <div className="ws-code-shell">
      <div ref={gutterRef} className="ws-code-gutter" aria-hidden="true">
        {Array.from({ length: lineCount }, (_, i) => (
          <div key={i + 1} className="ws-code-gutter__line">
            {i + 1}
          </div>
        ))}
      </div>
      <div className="ws-code-surface">
        <pre
          ref={highlightRef}
          className="ws-code-highlight"
          aria-hidden="true"
          dangerouslySetInnerHTML={{ __html: highlightedHtml }}
        />
        <textarea
          id={id}
          className="ws-editor ws-editor--overlay"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onScroll={handleScroll}
          onKeyDown={handleKeyDown}
          disabled={disabled}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          aria-label={ariaLabel}
        />
      </div>
    </div>
  );
}
