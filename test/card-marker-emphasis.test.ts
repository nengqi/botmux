import MarkdownIt from 'markdown-it';
import { describe, expect, it } from 'vitest';
import { markGroupContextCardPurpose, projectGroupContextCard } from '../src/im/lark/group-context-card.js';
import { buildCanonicalFinalReplyCard, buildReplyCardFooter } from '../src/im/lark/md-card.js';
import { extractCardContent } from '../src/im/lark/message-parser.js';
import { REPLY_CARD_FOOTER_ELEMENT_ID } from '../src/im/lark/reply-card-footer-signature.js';

const md = new MarkdownIt({ html: true });
/** What is left as literal text once emphasis, links and code are rendered. */
const visibleText = (content: string) => md.render(content).replace(/<[^>]*>/g, '').replace(/\u2063/g, '').trim();
const MARKER = /\u2063{12,17}/;

/** Every Markdown string of a card: blocks, footer and table cells. */
function markdownOf(raw: string): string[] {
  return JSON.parse(raw).body.elements.flatMap((element: any) => element.tag === 'table'
    ? element.rows.flatMap((row: Record<string, string>) => Object.values(row))
    : typeof element.content === 'string' ? [element.content] : []);
}

function expectStableMarker(marked: string): void {
  // Saved cards are stamped again on every rewrite, possibly with another purpose.
  expect(markGroupContextCardPurpose(marked, 'message')).toBe(marked);
  expect(markGroupContextCardPurpose(markGroupContextCardPurpose(marked, 'runtime'), 'message')).toBe(marked);
}

describe('invisible card markers leave emphasis intact', () => {
  it.each([
    ['**先说结论。**', '先说结论。'],
    ['第一段\n\n**最后一段（完）**', '第一段\n最后一段（完）'],
    ['**跑 `check`**', '跑 check'],
    ['**[文档](https://example.com)**', '文档'],
    ['*斜体。*', '斜体。'],
    ['~~旧说法。~~', '旧说法。'],
    ['_italic_', 'italic'],
    ['# **标题。**\n正文', '标题。'],
  ])('keeps %j rendered in an answer without a footer', (markdown, text) => {
    const marked = markGroupContextCardPurpose(buildCanonicalFinalReplyCard({ markdown, brand: '' }), 'message');
    const carrier = markdownOf(marked).find(content => MARKER.test(content))!;
    expect(visibleText(carrier)).toBe(text);
    const projected = projectGroupContextCard(marked);
    expect(projected?.kind === 'conversation' && extractCardContent(projected.content)).toBe(markdown);
    expectStableMarker(marked);
  });

  it('keeps a bold last table cell rendered', () => {
    const marked = markGroupContextCardPurpose(
      buildCanonicalFinalReplyCard({ markdown: '|项|结果|\n|-|-|\n|一|**通过。**|', brand: '' }), 'message');
    const carrier = markdownOf(marked).find(content => MARKER.test(content))!;
    expect(visibleText(carrier)).toBe('通过。');
    expectStableMarker(marked);
  });

  it.each(['**[Team](https://example.com)**', '_Team_', '[Team](https://example.com) **（测试）**'])(
    'keeps a custom footer brand rendered: %s', brand => {
      const marked = markGroupContextCardPurpose(buildCanonicalFinalReplyCard({ markdown: '正文', brand }), 'message');
      const footer = markdownOf(marked).at(-1)!;
      expect(footer).toMatch(MARKER);
      expect(visibleText(footer)).toBe(visibleText(brand));
      expectStableMarker(marked);
    });

  it.each([
    ['**[Team](https://example.com)**', 'Team'],
    ['_Team_', 'Team'],
  ])('repairs a pre-fix serialized footer with a leading signature touching %s on rewrite', (brand, visible) => {
    const card = JSON.parse(buildCanonicalFinalReplyCard({ markdown: '正文', brand }) as string);
    const footer = card.body.elements.find((element: any) => element.element_id === REPLY_CARD_FOOTER_ELEMENT_ID);
    // Shape written by the pre-fix stamper: the signature run sits at content
    // start with no gap, and the purpose carrier follows the closing delimiter.
    footer.content = `<font color='grey'>${'\u2063'.repeat(4)}${brand}${'\u2063'.repeat(13)}</font>`;
    const oldCard = JSON.stringify(card);

    const rewritten = markGroupContextCardPurpose(oldCard, 'message');
    const rewrittenFooter = markdownOf(rewritten).at(-1)!;
    expect(rewrittenFooter).toContain(`${'\u2063'.repeat(4)} `);
    expect(visibleText(rewrittenFooter)).toBe(visible);
    expectStableMarker(rewritten);
    expect(markGroupContextCardPurpose(markGroupContextCardPurpose(oldCard, 'runtime'), 'message')).toBe(rewritten);
  });

  it('keeps a single-segment footer template that ends in bold punctuation rendered', () => {
    const footer = buildReplyCardFooter({ brand: '', executionDurationMs: 5_000,
      presentation: { footerPreferences: { replyFooterTemplate: '{duration} **（内部）**' } } })!;
    expect(footer.content).toContain('\u2063');
    expect(visibleText(footer.content)).not.toContain('*');
    expect(visibleText(footer.content)).toContain('（内部）');
  });

  it('adds no space when the marker does not touch a delimiter that needs one', () => {
    for (const markdown of ['**结论**', '**结论**：正文', '普通正文。', '[文档](https://example.com)']) {
      const marked = markGroupContextCardPurpose(buildCanonicalFinalReplyCard({ markdown, brand: '' }), 'message');
      expect(markdownOf(marked)).toEqual([`${markdown}${'\u2063'.repeat(13)}`]);
    }
  });
});
