// feedback_reply: an admin's one reply to a fan's feedback (admin redesign
// board 07/fan-the-email). The reply as written, what the fan wrote under it,
// and a footer saying where to write next, since replies to it aren't read.

import { edgeRow, footerRows, headerRow, heading, row } from '../atoms.js';
import {
  THEME,
  declStyle,
  escapeHtml,
  renderEmailShell,
  renderTextShell,
  type ShellFooter,
} from '../layout.js';
import { EMAIL_FONT } from '../palette.js';
import type { EmailTemplateVars, TemplateRenderer } from '../types.js';
import { feedbackReplyTitle } from '../../lib/definitions/feedback-reply-copy.js';
import { sanitizeInlineText } from './format.js';

export const FEEDBACK_REPLY_COPY = {
  eyebrow: 'Feedback',
  youWrote: (day: string, message: string): string =>
    `You wrote on ${day}: “${message}”`,
} as const;

const PREHEADER_MAX = 110;

const dayLabel = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'America/Denver',
});

// Typed text keeps its line breaks: `white-space:pre-line` is not reliable in
// Outlook, so each one becomes a <br>.
const withBreaks = (text: string): string =>
  escapeHtml(text).replace(/\r\n?|\n/g, '<br>');

const preheaderOf = (reply: string): string => {
  const line = Array.from(sanitizeInlineText(reply));
  return line.length > PREHEADER_MAX
    ? `${line
        .slice(0, PREHEADER_MAX - 1)
        .join('')
        .trimEnd()}…`
    : line.join('');
};

const FOOTER: ShellFooter = { kind: 'reply' };

export const renderFeedbackReply: TemplateRenderer<
  EmailTemplateVars['feedback_reply']
> = ({ senderName, reply, message, messageSentAt }) => {
  const subject = feedbackReplyTitle(senderName);
  const preheader = preheaderOf(reply);
  const quote = FEEDBACK_REPLY_COPY.youWrote(
    dayLabel.format(messageSentAt),
    message.trim(),
  );

  const bodyRows = [
    edgeRow(),
    headerRow(FEEDBACK_REPLY_COPY.eyebrow),
    row(
      '26px 36px 0 36px',
      `${heading(escapeHtml(subject))}<p style="margin:14px 0 0;font-family:${EMAIL_FONT};font-size:16px;line-height:1.55;word-break:break-word;${declStyle(THEME.fg.light)}" class="${THEME.fg.cls}">${withBreaks(reply)}</p>`,
    ),
    row(
      '20px 36px 28px 36px',
      // The bar is its own cell: Outlook drops a left border on a paragraph.
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;"><tr><td width="3" style="width:3px;font-size:0;line-height:0;${declStyle(THEME.ruleFill.light)}" class="${THEME.ruleFill.cls}">&nbsp;</td><td style="padding:4px 0 4px 14px;font-family:${EMAIL_FONT};font-size:14px;line-height:1.55;word-break:break-word;${declStyle(THEME.muted.light)}" class="${THEME.muted.cls}">${withBreaks(quote)}</td></tr></table>`,
    ),
    footerRows(FOOTER),
  ].join('\n');

  return {
    subject,
    preheader,
    html: renderEmailShell({ title: subject, preheader, bodyRows }),
    text: renderTextShell({
      body: [`CONCERT CRAWL: ${subject}`, '', reply, '', quote].join('\n'),
      footer: FOOTER,
    }),
  };
};
