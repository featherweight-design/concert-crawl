'use client';

import { ExternalLink } from 'lucide-react';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { emailClock, emailNameOf } from '../needs-you-rules';
import type { PanelProps } from './panel-props';
import {
  AnswerButtons,
  Chip,
  ChipRow,
  LinkButton,
  Prose,
  RowCard,
  Section,
} from './panel-parts';

const PANEL = ADMIN_COPY.needsYou.panel.emailFailing;

/**
 * `addendum-7/04-email-failing`: the Health EMAIL tile's Failing state as a
 * Needs you item. It clears itself when a send goes through.
 */
export const EmailPanel = ({ row, busy, onAnswer }: PanelProps) => {
  const sends = row.emailFacts?.failedSends ?? [];
  const lastGood = row.emailFacts?.lastGoodSendAt
    ? emailClock(row.emailFacts.lastGoodSendAt)
    : null;
  const newest = sends[0];
  // The log is newest first, so the oldest of the failed sends starts the run.
  const oldest = sends[sends.length - 1];
  const rows = [
    ...sends.map((send) => ({
      label: `${emailClock(send.at)} · ${emailNameOf(send.templateKey)}`,
      value: PANEL.failedRow(send.httpStatus),
    })),
    ...(lastGood ? [{ label: PANEL.lastGood, value: lastGood }] : []),
  ];

  return (
    <>
      <ChipRow>
        <Chip kind="danger" dot>
          {PANEL.failedChip}
        </Chip>
        {sends.length > 0 && (
          <Chip kind="neutral">
            {PANEL.countChip(sends.length, sends.length)}
          </Chip>
        )}
      </ChipRow>
      <Section label={PANEL.whatHappened}>
        <Prose>
          {PANEL.what(
            sends.length,
            newest?.httpStatus ?? null,
            oldest ? emailClock(oldest.at) : null,
          )}
          {lastGood ? ` ${PANEL.nothingSince(lastGood)}` : ''}
        </Prose>
      </Section>
      {rows.length > 0 && (
        <Section label={PANEL.checked}>
          <RowCard rows={rows} />
        </Section>
      )}
      <Section label={PANEL.who}>
        <Prose>{PANEL.whoBody}</Prose>
      </Section>
      <AnswerButtons
        row={row}
        busy={busy}
        note={PANEL.clears}
        extraLast
        extra={
          <LinkButton
            href={PANEL.resendStatusHref}
            external
            testId="open-resend-status"
            icon={<ExternalLink size={14} aria-hidden />}
          >
            {PANEL.resendStatus}
          </LinkButton>
        }
        onAnswer={onAnswer}
      />
    </>
  );
};
