'use client';

import { ExternalLink } from 'lucide-react';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { todayStamp, whenChipOf } from '../needs-you-rules';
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

const COPY = ADMIN_COPY.needsYou;
const PANEL = COPY.panel;

/** A fan's show report, held by "Approve every show report myself". */
export const ShowReportPanel = ({ row, today, busy, onAnswer }: PanelProps) => {
  const facts = row.reportFacts;
  const chip = whenChipOf(row.fanDate, today);
  const filed = todayStamp(facts?.reportedAt ?? null, today);
  return (
    <>
      <ChipRow>
        {chip && (
          <Chip kind={chip.soon ? 'accent' : 'neutral'} dot>
            {chip.text}
          </Chip>
        )}
        {row.watchers > 0 && (
          <Chip kind="neutral">{COPY.watching(row.watchers)}</Chip>
        )}
      </ChipRow>
      {facts && (
        <>
          <Section label={PANEL.whatHappened}>
            <Prose>{PANEL.showReport.says[facts.status]}</Prose>
          </Section>
          <Section label={PANEL.showReport.theReport}>
            <RowCard
              rows={[
                {
                  label: PANEL.showReport.from,
                  value: facts.handle
                    ? PANEL.showReport.handle(facts.handle)
                    : PANEL.showReport.noHandle,
                },
                ...(filed
                  ? [{ label: PANEL.showReport.filed, value: filed }]
                  : []),
                ...(facts.evidenceMethod
                  ? [
                      {
                        label: PANEL.showReport.howTheyKnow,
                        value: PANEL.showReport.evidence[facts.evidenceMethod],
                      },
                    ]
                  : []),
                {
                  label: PANEL.showReport.confirmedBy,
                  value: PANEL.showReport.confirmedByValue(facts.confirms),
                },
              ]}
            />
          </Section>
          {facts.note && (
            <Section label={PANEL.showReport.theirNote}>
              <Prose>{`“${facts.note}”`}</Prose>
            </Section>
          )}
        </>
      )}
      <AnswerButtons
        row={row}
        busy={busy}
        note={PANEL.showReport.note}
        extra={
          facts?.evidenceUrl ? (
            <LinkButton
              external
              href={facts.evidenceUrl}
              testId="report-link"
              icon={<ExternalLink size={14} aria-hidden />}
            >
              {PANEL.showReport.openLink}
            </LinkButton>
          ) : null
        }
        onAnswer={onAnswer}
      />
    </>
  );
};
