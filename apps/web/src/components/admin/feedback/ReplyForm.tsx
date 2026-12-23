'use client';

import { useId } from 'react';
import {
  FEEDBACK_REPLY_EMAILS,
  MAX_FEEDBACK_REPLY_LENGTH,
  type AdminFeedbackItem,
} from '@concert-crawl/types';
import {
  AdminButton,
  AdminSheet,
  KindLabel,
  SaveFailedToast,
  SidePanel,
  Spinner,
} from '@/components/admin/primitives';
import { SheetCheckbox } from '@/components/admin/prices/SheetCheckbox';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { headOf } from './feedback-item-rules';

const COPY = ADMIN_COPY.feedback.item.replyForm;

export interface ReplyDraft {
  body: string;
  markDone: boolean;
}

/** Why the last send didn't go: Try again only when trying again could work. */
export interface ReplyFailure {
  body: string;
  retryable: boolean;
}

interface ReplyFormProps {
  item: AdminFeedbackItem;
  isPhone: boolean;
  draft: ReplyDraft;
  onDraft: (draft: ReplyDraft) => void;
  sending: boolean;
  failure: ReplyFailure | null;
  onSend: () => void;
  /** Back to the item; the draft is kept while the item stays open. */
  onBack: () => void;
}

/**
 * The single reply (`07/reply-in-flow`, `07/reply-mobile`): the side panel
 * swaps to it on desktop, and it is a sheet over the item on the phone. Its
 * sending and failed states are `12/reply-sending-d` and `12/reply-failed-d`.
 */
export const ReplyForm = ({
  item,
  isPhone,
  draft,
  onDraft,
  sending,
  failure,
  onSend,
  onBack,
}: ReplyFormProps) => {
  const noteId = useId();
  const title = COPY.title(item.submittedBy);
  const subtitle = COPY.about(headOf(item).title);
  const blank = draft.body.trim() === '';

  const toast = failure && (
    <SaveFailedToast
      title={COPY.failed}
      body={failure.body}
      retrying={sending}
      {...(failure.retryable ? { onRetry: onSend } : {})}
    />
  );
  const send = (
    <AdminButton
      variant="gradient"
      disabled={sending || blank}
      onClick={onSend}
      style={{
        height: isPhone ? 44 : 42,
        fontSize: 14,
        ...(isPhone ? { width: '100%' } : { flex: 1 }),
      }}
    >
      {sending && <Spinner size={14} />}
      {sending ? COPY.sending : COPY.send}
    </AdminButton>
  );

  const note = (
    <p
      id={noteId}
      style={{
        margin: 0,
        fontSize: 12.5,
        lineHeight: 1.5,
        color: 'var(--fg-muted)',
        ...(!isPhone && {
          padding: '10px 12px',
          borderRadius: 10,
          background: 'var(--surface-2)',
        }),
      }}
    >
      {(isPhone ? COPY.notePhone : COPY.note)(FEEDBACK_REPLY_EMAILS)}
    </p>
  );
  const fields = (
    <div
      data-testid="feedback-reply-form"
      style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
    >
      <textarea
        data-autofocus
        aria-label={title}
        aria-describedby={noteId}
        value={draft.body}
        maxLength={MAX_FEEDBACK_REPLY_LENGTH}
        readOnly={sending}
        rows={isPhone ? 5 : 7}
        onChange={(evt) => onDraft({ ...draft, body: evt.target.value })}
        style={{
          display: 'block',
          width: '100%',
          boxSizing: 'border-box',
          padding: '11px 12px',
          borderRadius: 10,
          border: '1px solid var(--border-strong)',
          background: 'var(--bg)',
          fontFamily: 'inherit',
          // 16 on the phone, so iOS doesn't zoom the page on focus.
          fontSize: isPhone ? 16 : 14,
          lineHeight: 1.45,
          color: 'var(--fg)',
          resize: 'vertical',
        }}
      />
      <label
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          fontSize: 13.5,
          color: 'var(--fg)',
          cursor: sending ? 'default' : 'pointer',
        }}
      >
        <SheetCheckbox
          checked={draft.markDone}
          disabled={sending}
          onChange={(markDone) => onDraft({ ...draft, markDone })}
        />
        {COPY.markDone}
      </label>
      {note}
    </div>
  );

  if (isPhone)
    return (
      <AdminSheet
        title={title}
        subtitle={subtitle}
        onClose={onBack}
        dismissible={!sending}
        footer={
          <>
            {toast}
            {send}
          </>
        }
      >
        {fields}
      </AdminSheet>
    );

  return (
    <SidePanel
      eyebrow={<KindLabel kind="reply" />}
      back={{ label: COPY.back, onClick: onBack }}
      title={title}
      subtitle={subtitle}
      onClose={onBack}
      dismissible={!sending}
      footer={
        <div
          style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          {toast}
          <div style={{ display: 'flex', gap: 8 }}>
            {send}
            <AdminButton
              variant="outline"
              disabled={sending}
              onClick={onBack}
              style={{ height: 42, fontSize: 14 }}
            >
              {COPY.cancel}
            </AdminButton>
          </div>
        </div>
      }
    >
      {fields}
    </SidePanel>
  );
};
