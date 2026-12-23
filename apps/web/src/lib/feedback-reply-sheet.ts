import type { FeedbackReplyNoticeMetadata } from '@concert-crawl/types';
import {
  FEEDBACK_REPLY_CATEGORY,
  type ConsumerNotification,
} from './notifications';

/**
 * Opens the reply to a fan's feedback from its notice. The sheet is mounted
 * once, in the account menu's provider, because the desktop notice list lives
 * in a popover that closes under it; the notice asks and the provider listens
 * (the Missing a show? sheet's pattern).
 */
export interface FeedbackReply extends Pick<
  FeedbackReplyNoticeMetadata,
  'senderName'
> {
  body: string;
  repliedAt: string;
  /** What the fan wrote; null when the notice no longer says. */
  wrote: { message: string; sentAt: string } | null;
}

export const FEEDBACK_REPLY_EVENT = 'concertcrawl:feedback-reply';

const filled = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';

/**
 * The reply a notice carries, or null for any other notice. `metadata` is a
 * free-form column, so each part is checked: a reply always opens, and what it
 * can't name or quote is left out.
 */
export const feedbackReplyOf = (
  item: ConsumerNotification,
): FeedbackReply | null => {
  if (item.category !== FEEDBACK_REPLY_CATEGORY) return null;
  const { senderName, message, messageSentAt } = item.metadata ?? {};
  return {
    body: item.body,
    repliedAt: item.createdAt,
    senderName: filled(senderName) ? senderName : null,
    wrote:
      filled(message) &&
      filled(messageSentAt) &&
      !Number.isNaN(Date.parse(messageSentAt))
        ? { message, sentAt: messageSentAt }
        : null,
  };
};

let pending: FeedbackReply | null = null;

export const requestFeedbackReply = (reply: FeedbackReply): void => {
  pending = reply;
  window.dispatchEvent(new Event(FEEDBACK_REPLY_EVENT));
};

/** Returns the waiting request, once. */
export const takeFeedbackReplyRequest = (): FeedbackReply | null => {
  const request = pending;
  pending = null;
  return request;
};
