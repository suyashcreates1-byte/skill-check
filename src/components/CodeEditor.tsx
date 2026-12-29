import { useRef, type ClipboardEvent, type KeyboardEvent, type UIEvent } from 'react';

interface CodeEditorProps {
  value: string;
  onChange: (nextValue: string) => void;
  onPasteChars: (charCount: number) => void;
  disabled?: boolean;
  ariaLabel?: string;
}

export function CodeEditor({
  value,
  onChange,
  onPasteChars,
  disabled = false,
  ariaLabel = 'JavaScript code editor',
}: CodeEditorProps) {
  const gutterRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const lineCount = Math.max(12, value.split('\n').length);

  const handleScroll = (e: UIEvent<HTMLTextAreaElement>) => {
    if (gutterRef.current) {
      gutterRef.current.scrollTop = e.currentTarget.scrollTop;
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;

      if (e.shiftKey) {
        // Outdent current line by up to 2 spaces
        const lineStart = value.lastIndexOf('\n', start - 1) + 1;
        if (value.slice(lineStart, lineStart + 2) === '  ') {
          const updated = value.slice(0, lineStart) + value.slice(lineStart + 2);
          onChange(updated);
          requestAnimationFrame(() => {
            if (textareaRef.current) {
              textareaRef.current.selectionStart = Math.max(lineStart, start - 2);
              textareaRef.current.selectionEnd = Math.max(lineStart, end - 2);
            }
          });
        }
        return;
      }

      const updated = value.slice(0, start) + '  ' + value.slice(end);
      onChange(updated);
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.selectionStart = start + 2;
          textareaRef.current.selectionEnd = start + 2;
        }
      });
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const pastedText = e.clipboardData?.getData('text') || '';
    if (pastedText.length > 0) {
      onPasteChars(pastedText.length);
    }
  };

  return (
    <div className="border border-[#D6D1C7] bg-[#FAF8F3] rounded-[3px] flex overflow-hidden">
      {/* Line numbers gutter */}
      <div
        ref={gutterRef}
        aria-hidden="true"
        className="w-12 shrink-0 py-4 pr-3 pl-2 text-right font-mono text-[12px] leading-[1.65] text-[#5C5852]/70 bg-[#F2EFE8] border-r border-[#D6D1C7] select-none overflow-hidden tabular-nums"
      >
        {Array.from({ length: lineCount }, (_, i) => (
          <div key={i + 1}>{i + 1}</div>
        ))}
      </div>

      {/* Monospace textarea */}
      <textarea
        ref={textareaRef}
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onScroll={handleScroll}
        disabled={disabled}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        rows={Math.max(13, Math.min(24, lineCount + 1))}
        className="flex-1 w-full py-4 px-4 font-mono text-[13px] leading-[1.65] text-[#181817] bg-[#FAF8F3] resize-y focus:outline-none focus:bg-[#FDFCF9] disabled:opacity-60 whitespace-pre overflow-x-auto"
      />
    </div>
  );
}
