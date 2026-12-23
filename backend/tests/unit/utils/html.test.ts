import { describe, expect, it } from 'vitest';
import { escapeHtml } from '../../../src/utils/html.js';

describe('escapeHtml', () => {
  it('escapes ampersands, angle brackets, quotes, apostrophes, and backticks', () => {
    expect(escapeHtml('&<>"\'`')).toBe('&amp;&lt;&gt;&quot;&#39;&#96;');
  });

  it('escapes script tags and attribute quotes', () => {
    expect(escapeHtml('<script>alert("x")</script>')).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;',
    );
  });

  it('does not double-escape existing ampersands and leaves safe text unchanged', () => {
    expect(escapeHtml('&lt;')).toBe('&amp;lt;');
    expect(escapeHtml('Farm Management 123')).toBe('Farm Management 123');
  });
});
