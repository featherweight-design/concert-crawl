import { createClerkClient, type User } from '@clerk/backend';
import { eq } from 'drizzle-orm';
import { db, feedback, notifications } from '@concert-crawl/db';
import type { UserNotificationCategory } from '@concert-crawl/push';
import {
  FEEDBACK_REPLY_EMAILS,
  type AdminFeedbackStatus,
  type FeedbackReplyNoticeMetadata,
  type FeedbackReplyRefusal,
} from '@concert-crawl/types';
import { isClerkNotFound } from './clerk-errors.js';
import { feedbackReplyTitle } from './definitions/feedback-reply-copy.js';
import {
  sendTransactionalEmail,
  type TransactionalSendOutcome,
} from './email.js';

const CATEGORY: UserNotificationCategory = 'feedback.reply';

/** The reply's key in `email_send_log`, so a send happens once per item. */
export const feedbackReplyDedupeKey = (feedbackId: string): string =>
  `feedback:${feedbackId}:reply`;

/** Clerk's user, or null once the account is gone. Any other failure throws. */
const clerkUserOf = async (userId: string): Promise<User | null> => {
  const clerkClient = createClerkClient({
    secretKey: process.env['CLERK_SECRET_KEY'] ?? '',
  });
  try {
    return await clerkClient.users.getUser(userId);
  } catch (err: unknown) {
    if (isClerkNotFound(err)) return null;
    throw err;
  }
};

export type FeedbackReplyOutcome =
  | { kind: 'not_found' }
  | { kind: 'refused'; reason: FeedbackReplyRefusal }
  | {
      kind: 'sent';
      /** Null while reply emails are off. */
      email: TransactionalSendOutcome | null;
      /** The status move, when Also mark this done made one. */
      resolvedFrom: AdminFeedbackStatus | null;
    };

/**
 * Send the one reply a feedback item can have: stored on the row, delivered as
 * a What you missed notice, and as one email too while
 * `FEEDBACK_REPLY_EMAILS` is on.
 *
 * The row and the notice commit together, so a failure before that point sent
 * nothing and the admin can try again. Any email goes after the commit and is
 * best effort: a mail provider's bad minute must not undo a reply the fan can
 * already read in the app, and the item says when it did not go out.
 *
 * Everything that can refuse (a second reply, a reporter who left, one with no
 * address) is checked before anything is written, and the first two again under
 * the row lock.
 */
export const sendFeedbackReply = async (input: {
  feedbackId: string;
  body: string;
  markDone: boolean;
  actorId: string;
  isDone: (status: AdminFeedbackStatus) => boolean;
}): Promise<FeedbackReplyOutcome> => {
  const { feedbackId, body, markDone, actorId, isDone } = input;

  const [before] = await db
    .select({ userId: feedback.userId, repliedAt: feedback.repliedAt })
    .from(feedback)
    .where(eq(feedback.id, feedbackId));
  if (!before) return { kind: 'not_found' };
  if (before.repliedAt) return { kind: 'refused', reason: 'already_replied' };
  if (before.userId === null)
    return { kind: 'refused', reason: 'reporter_left' };

  const [reporter, sender] = await Promise.all([
    clerkUserOf(before.userId),
    clerkUserOf(actorId),
  ]);
  if (!reporter) return { kind: 'refused', reason: 'reporter_left' };
  if (FEEDBACK_REPLY_EMAILS && reporter.emailAddresses.length === 0)
    return { kind: 'refused', reason: 'no_email' };
  const senderName = sender?.firstName?.trim() || null;

  const written = await db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        userId: feedback.userId,
        status: feedback.status,
        message: feedback.message,
        createdAt: feedback.createdAt,
        repliedAt: feedback.repliedAt,
      })
      .from(feedback)
      .where(eq(feedback.id, feedbackId))
      .for('update');
    if (!row) return { kind: 'not_found' as const };
    if (row.repliedAt)
      return { kind: 'refused' as const, reason: 'already_replied' as const };
    if (row.userId === null)
      return { kind: 'refused' as const, reason: 'reporter_left' as const };

    const now = new Date();
    const resolves = markDone && !isDone(row.status);
    await tx
      .update(feedback)
      .set({
        replyBody: body,
        repliedAt: now,
        repliedBy: actorId,
        ...(resolves && {
          status: 'resolved' as const,
          resolvedBy: actorId,
          resolvedAt: now,
        }),
      })
      .where(eq(feedback.id, feedbackId));

    const metadata: FeedbackReplyNoticeMetadata = {
      feedbackId,
      senderName,
      message: row.message,
      messageSentAt: row.createdAt.toISOString(),
    };
    await tx
      .insert(notifications)
      .values({
        dedupeKey: feedbackReplyDedupeKey(feedbackId),
        userId: row.userId,
        type: 'user_notification',
        category: CATEGORY,
        title: feedbackReplyTitle(senderName),
        body,
        // Nothing to open: the row itself opens the reply.
        actionUrl: null,
        metadata: JSON.stringify(metadata),
      })
      .onConflictDoNothing({ target: notifications.dedupeKey });

    return {
      kind: 'written' as const,
      userId: row.userId,
      message: row.message,
      createdAt: row.createdAt,
      resolvedFrom: resolves ? row.status : null,
    };
  });
  if (written.kind !== 'written') return written;
  const { resolvedFrom } = written;
  if (!FEEDBACK_REPLY_EMAILS)
    return { kind: 'sent', email: null, resolvedFrom };

  const email = await sendTransactionalEmail({
    templateKey: 'feedback_reply',
    userId: written.userId,
    dedupeKey: feedbackReplyDedupeKey(feedbackId),
    vars: {
      senderName,
      reply: body,
      message: written.message,
      messageSentAt: written.createdAt,
    },
  });
  return { kind: 'sent', email, resolvedFrom };
};
