// Words for the one reply an admin sends to a fan's feedback. The notice's
// title, the email's subject and its heading are the same line on purpose.

const SENDER_FALLBACK = 'Concert Crawl';

/** "Hugh replied to your feedback", or signed by Concert Crawl with no name. */
export const feedbackReplyTitle = (senderName: string | null): string =>
  `${senderName ?? SENDER_FALLBACK} replied to your feedback`;
