import { describe, expect, it } from 'vitest';
import { getTemplateRenderer } from '../registry.js';
import { SHELL_COPY } from '../layout.js';
import { renderFeedbackReply } from './feedback-reply.js';

const VARS = {
  senderName: 'Hugh',
  reply: 'Thanks, found it.\nFixed tonight.',
  message: 'The map button does nothing.',
  // Nov 9 in UTC, still Nov 8 in Denver.
  messageSentAt: new Date('2026-11-09T04:14:00Z'),
};

describe('feedback_reply', () => {
  it('is registered', () => {
    expect(getTemplateRenderer('feedback_reply')).toBe(renderFeedbackReply);
  });

  it('says who replied, the reply, and what they wrote on the Denver day', () => {
    const { subject, html, text } = renderFeedbackReply(VARS);
    expect(subject).toBe('Hugh replied to your feedback');
    expect(html).toContain('Thanks, found it.<br>Fixed tonight.');
    expect(text).toContain('Thanks, found it.\nFixed tonight.');
    const quote = 'You wrote on Nov 8: “The map button does nothing.”';
    expect(html).toContain(quote);
    expect(text).toContain(quote);
  });

  it('says in both parts that replies are not read, and offers no unsubscribe', () => {
    const { html, text } = renderFeedbackReply(VARS);
    expect(html).toContain(SHELL_COPY.replyNote);
    expect(text).toContain(SHELL_COPY.replyNote);
    expect(html).not.toContain('Turn off');
  });

  it('signs as Concert Crawl with no first name', () => {
    expect(renderFeedbackReply({ ...VARS, senderName: null }).subject).toBe(
      'Concert Crawl replied to your feedback',
    );
  });

  it('escapes what both people typed', () => {
    const { html } = renderFeedbackReply({
      ...VARS,
      senderName: '<b>Hugh</b>',
      reply: '<script>one</script>',
      message: '<img src=x>',
    });
    expect(html).not.toContain('<script>one');
    expect(html).not.toContain('<img src=x>');
    expect(html).not.toContain('<b>Hugh</b>');
    expect(html).toContain('&lt;script&gt;one');
  });

  it('cuts a long reply for the preheader and keeps it whole in the body', () => {
    const reply = 'word '.repeat(200).trim();
    const { preheader, text } = renderFeedbackReply({ ...VARS, reply });
    expect(preheader.length).toBeLessThanOrEqual(110);
    expect(preheader.endsWith('…')).toBe(true);
    expect(text).toContain(reply);
  });
});
