import { afterEach, describe, expect, it, vi } from 'vitest';

import { LEGAL_LINE, SHELL_COPY } from '../layout.js';
import { getTemplateRenderer } from '../registry.js';
import {
  INVITE_COPY,
  inviteAcceptUrl,
  inviteExpiryLabel,
  renderInviteCode,
} from './invite-code.js';

const SAMPLE = {
  code: 'BETA-7KQ2-M9XD',
  email: 'sam@example.com',
  expiresAt: new Date('2026-12-01T19:00:00Z'),
  venueCount: 21,
};

describe('invite_code template', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('is registered', () => {
    expect(getTemplateRenderer('invite_code')).toBe(renderInviteCode);
  });

  it('prints the expiry in Denver time, or No expiry', () => {
    // 05:30 UTC on Dec 2 is still Dec 1 in Denver.
    expect(inviteExpiryLabel(new Date('2026-12-02T05:30:00Z'))).toBe(
      INVITE_COPY.stubExpires('Dec 1'),
    );
    expect(inviteExpiryLabel(null)).toBe(INVITE_COPY.stubNoExpiry);
    const { html, text } = renderInviteCode({ ...SAMPLE, expiresAt: null });
    expect(html).toContain(INVITE_COPY.stubNoExpiry);
    expect(text).toContain(INVITE_COPY.stubNoExpiry);
  });

  it('links the button to the invite screen with the code filled in', () => {
    vi.stubEnv('ALLOWED_ORIGIN', 'https://concertcrawl.app');
    expect(inviteAcceptUrl('A B&C')).toBe(
      'https://concertcrawl.app/auth/code?code=A%20B%26C',
    );
    const { html } = renderInviteCode(SAMPLE);
    expect(html).toContain(
      'href="https://concertcrawl.app/auth/code?code=BETA-7KQ2-M9XD"',
    );
    expect(html).toContain('concertcrawl.app/auth/code</span>');
  });

  it('lets a long custom code wrap inside the ticket instead of overflowing', () => {
    const { html } = renderInviteCode({
      ...SAMPLE,
      code: 'ABCDEFGHIJKLMNOPQRST',
    });
    const codeDiv = html.match(
      /<div style="([^"]*)"[^>]*cc-code[^>]*>ABCDEFGHIJKLMNOPQRST</,
    );
    expect(codeDiv?.[1]).toContain('word-break:break-all');
    expect(codeDiv?.[1]).not.toContain('white-space:nowrap');
  });

  it('prints the live venue count it is given', () => {
    const { html, text } = renderInviteCode({ ...SAMPLE, venueCount: 24 });
    expect(html).toContain(INVITE_COPY.body(24).split('.')[0]);
    expect(text).toContain(INVITE_COPY.body(24));
    expect(text).not.toContain(INVITE_COPY.body(21));
  });

  it('escapes the code and the address', () => {
    const { html } = renderInviteCode({
      ...SAMPLE,
      code: '<b>X</b>',
      email: 'a"<i>@example.com',
    });
    expect(html).not.toContain('<b>X</b>');
    expect(html).not.toContain('<i>');
    expect(html).toContain('&lt;b&gt;X&lt;/b&gt;');
  });

  it('has no em-dash in either rendering', () => {
    const { subject, preheader, html, text } = renderInviteCode(SAMPLE);
    for (const part of [subject, preheader, html, text]) {
      expect(part).not.toContain('—');
      expect(part).not.toContain('&mdash;');
    }
  });

  it('lays the plain text out like the reference', () => {
    vi.stubEnv('ALLOWED_ORIGIN', 'https://concertcrawl.app');
    const { text } = renderInviteCode(SAMPLE);
    const rule = '-'.repeat(40);
    expect(text).toBe(
      [
        'CONCERT CRAWL',
        '',
        INVITE_COPY.subject,
        '',
        INVITE_COPY.body(21),
        '',
        `${INVITE_COPY.textCodeLabel}: BETA-7KQ2-M9XD`,
        INVITE_COPY.stubExpires('Dec 1'),
        '',
        `${INVITE_COPY.cta}:`,
        'https://concertcrawl.app/auth/code?code=BETA-7KQ2-M9XD',
        '',
        INVITE_COPY.textFallback('https://concertcrawl.app/auth/code'),
        '',
        `${INVITE_COPY.nextTitle}:`,
        ...INVITE_COPY.next.map((label, index) => `${index + 1}. ${label}`),
        '',
        rule,
        SHELL_COPY.inviteFooter('sam@example.com'),
        LEGAL_LINE,
      ].join('\n'),
    );
  });

  it('carries the ticket, perforation and step colors into dark mode', () => {
    const { html } = renderInviteCode(SAMPLE);
    for (const cls of ['cc-ticket', 'cc-perf', 'cc-step']) {
      expect(html).toContain(`.${cls}{`);
    }
    expect(html).toContain('.cc-code{font-size:24px!important}');
  });
});
