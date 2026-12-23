// apps/api/src/emails/registry.ts
//
// Typed template registry (eng infra spec Part 2 §4.2). Only templates with a
// sender in the code are registered (the digest, the feedback reply, which
// `FEEDBACK_REPLY_EMAILS` holds off, and the invite, which sends outside the
// per-user log); the billing and lifecycle set was retired
// 2026-11-10 with the go-free ruling. The send pipeline treats an unregistered
// key as log-and-skip WITHOUT consuming the dedupe key.

import { renderFeedbackReply } from './templates/feedback-reply.js';
import { renderInviteCode } from './templates/invite-code.js';
import { renderSpotifyDigest } from './templates/spotify-digest.js';
import type {
  EmailTemplateVars,
  RegisteredEmailTemplateKey,
  TemplateRenderer,
} from './types.js';

const templateRegistry: {
  [K in RegisteredEmailTemplateKey]?: TemplateRenderer<EmailTemplateVars[K]>;
} = {
  feedback_reply: renderFeedbackReply,
  invite_code: renderInviteCode,
  spotify_digest: renderSpotifyDigest,
};

export const getTemplateRenderer = <K extends RegisteredEmailTemplateKey>(
  templateKey: K,
): TemplateRenderer<EmailTemplateVars[K]> | null =>
  templateRegistry[templateKey] ?? null;
