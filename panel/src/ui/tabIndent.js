// Tab / Shift+Tab indent inside config and code textareas instead of moving focus.
// Escape then Tab leaves the field, so keyboard users are never trapped.

export function takesTab(e) {
  const el = e.target;
  return (
    e.key === 'Tab' &&
    !e.ctrlKey && !e.metaKey && !e.altKey &&
    !e.isComposing && !e.nativeEvent?.isComposing &&
    el instanceof HTMLTextAreaElement &&
    'tabIndent' in el.dataset &&
    !el.readOnly && !el.disabled &&
    !('tabEscape' in el.dataset)
  );
}

function replace(el, from, to, text) {
  el.setSelectionRange(from, to);
  // execCommand keeps the native undo stack; setRangeText is the fallback.
  if (!document.execCommand('insertText', false, text)) {
    el.setRangeText(text, from, to, 'end');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

export function indentKeyDown(e) {
  const el = e.currentTarget;
  if (e.key === 'Escape') {
    el.dataset.tabEscape = '';
    return;
  }
  if (e.key !== 'Tab') {
    delete el.dataset.tabEscape;
    return;
  }
  if (!takesTab(e)) {
    delete el.dataset.tabEscape;
    return;
  }
  e.preventDefault();
  const { value, selectionStart: start, selectionEnd: end } = el;
  // Follow the file: tabs if it already indents with tabs, else two spaces (YAML forbids tabs).
  const unit = /^\t/m.test(value) ? '\t' : '  ';
  const multiline = value.slice(start, end).includes('\n');
  if (!e.shiftKey && !multiline) {
    replace(el, start, end, unit);
    return;
  }
  const lineStart = value.lastIndexOf('\n', start - 1) + 1;
  const blockEnd = end > start && value[end - 1] === '\n' ? end - 1 : end;
  const lineEnd = value.indexOf('\n', blockEnd) === -1 ? value.length : value.indexOf('\n', blockEnd);
  const lines = value.slice(lineStart, lineEnd).split('\n');
  const outdent = new RegExp('^(\\t| {1,' + (unit === '\t' ? 4 : 2) + '})');
  let firstShift = 0;
  const next = lines.map((line, i) => {
    if (e.shiftKey) {
      const cut = line.match(outdent)?.[0].length || 0;
      if (i === 0) firstShift = -cut;
      return line.slice(cut);
    }
    if (!line) return line;
    if (i === 0) firstShift = unit.length;
    return unit + line;
  });
  const text = next.join('\n');
  if (text === lines.join('\n')) return;
  replace(el, lineStart, lineEnd, text);
  if (start === end) {
    const caret = Math.max(lineStart, start + firstShift);
    el.setSelectionRange(caret, caret);
  } else {
    el.setSelectionRange(start === lineStart ? lineStart : Math.max(lineStart, start + firstShift), end + text.length - (lineEnd - lineStart));
  }
}
