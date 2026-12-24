// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { ER_POLICY } from '@concert-crawl/types';
import { EvidenceForm } from './EvidenceForm';
import { REPORTING_COPY } from './definitions/copy';

const copy = REPORTING_COPY.evidenceForm;

vi.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ getToken: async () => 'token' }),
}));
vi.mock('@/lib/events', () => ({
  fileEventReport: vi.fn(),
  withdrawEventReport: vi.fn(),
}));

import { ApiError } from '@/lib/api';
import { fileEventReport, withdrawEventReport } from '@/lib/events';

const renderForm = (eventDate: string) =>
  render(
    <EvidenceForm
      open
      onClose={vi.fn()}
      reportType="cancelled"
      eventId="event-1"
      eventDate={eventDate}
      eventTitle="The Grouch"
    />,
  );

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-29T12:00:00Z'));
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('EvidenceForm confirm threshold', () => {
  it('quotes the usual count for a show more than a week out', () => {
    renderForm('2026-11-20');
    expect(
      screen.getByText(copy.promotionNote(ER_POLICY.confirmsRequired)),
    ).toBeTruthy();
  });

  it('quotes the imminent count in the footer, matching the warning, on the threshold day', () => {
    // Exactly imminentThresholdDays out: the API counts this day as imminent.
    renderForm('2026-11-05');
    expect(
      screen.getByText(copy.promotionNote(ER_POLICY.confirmsRequiredImminent)),
    ).toBeTruthy();
    expect(
      screen.getByText(
        copy.imminentWarning(
          ER_POLICY.imminentThresholdDays,
          ER_POLICY.confirmsRequiredImminent,
          ER_POLICY.confirmsRequired,
        ),
      ),
    ).toBeTruthy();
    expect(
      screen.queryByText(copy.promotionNote(ER_POLICY.confirmsRequired)),
    ).toBeNull();
  });
});

describe('EvidenceForm back link', () => {
  it('reads ← Back and returns to the step before when there is one', () => {
    const onBack = vi.fn();
    const onClose = vi.fn();
    render(
      <EvidenceForm
        open
        onClose={onClose}
        onBack={onBack}
        reportType="cancelled"
        eventId="event-1"
        eventDate="2026-11-20"
        eventTitle="The Grouch"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: copy.backButton }));
    expect(copy.backButton).toBe('← Back');
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes when there is no step before', () => {
    const onClose = vi.fn();
    render(
      <EvidenceForm
        open
        onClose={onClose}
        reportType="cancelled"
        eventId="event-1"
        eventDate="2026-11-20"
        eventTitle="The Grouch"
      />,
    );
    // No step before it: the link says Cancel, not Back.
    expect(screen.queryByRole('button', { name: copy.backButton })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: copy.cancelButton }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('EvidenceForm second report', () => {
  const alreadyCopy = copy.alreadyReported;

  const fileAgain = async (
    ownReportId: string | null,
    ownReportStatus: 'cancelled' | 'sold-out' | null = 'cancelled',
  ) => {
    vi.mocked(fileEventReport).mockRejectedValueOnce(
      new ApiError(
        409,
        'You already have an unresolved report for this event',
        'report_exists',
      ),
    );
    const onSuccess = vi.fn();
    const onClose = vi.fn();
    render(
      <EvidenceForm
        open
        onClose={onClose}
        onSuccess={onSuccess}
        reportType="cancelled"
        eventId="event-1"
        eventDate="2026-11-20"
        eventTitle="The Grouch"
        ownReportId={ownReportId}
        ownReportStatus={ownReportStatus}
      />,
    );
    fireEvent.click(screen.getAllByRole('radio')[0]!);
    await act(async () => {
      fireEvent.click(screen.getByText(copy.submitButton));
    });
    return { onSuccess, onClose };
  };

  it('shows Already reported instead of the raw 409 message', async () => {
    await fileAgain('report-9');
    // The board names the status: "Your Cancelled report is still waiting".
    expect(
      screen.getByText(/^Your Cancelled report is still waiting on fans\./),
    ).toBeTruthy();
  });

  // The 409 is about ANY open report of the viewer's, so the word names that
  // one, not the status they just tried to file.
  it("names the status of the viewer's own open report, not the one just picked", async () => {
    await fileAgain('report-9', 'sold-out');
    expect(
      screen.getByText(/^Your Sold out report is still waiting on fans\./),
    ).toBeTruthy();
  });

  it('says only "Your report" when the page does not know its status', async () => {
    await fileAgain('report-9', null);
    expect(
      screen.getByText(/^Your report is still waiting on fans\./),
    ).toBeTruthy();
    expect(screen.getByText(alreadyCopy.heading)).toBeTruthy();
    expect(
      screen.queryByText(
        'You already have an unresolved report for this event',
      ),
    ).toBeNull();
  });

  it("withdraws the viewer's own report from the Already reported state", async () => {
    const { onSuccess } = await fileAgain('report-9');
    await act(async () => {
      fireEvent.click(screen.getByText(alreadyCopy.withdrawButton));
    });
    expect(withdrawEventReport).toHaveBeenCalledWith(
      'event-1',
      'report-9',
      'token',
    );
    // Back on the form, with the chosen method still selected, to file again.
    expect(screen.queryByText(alreadyCopy.heading)).toBeNull();
    expect(screen.getAllByRole('radio')[0]!.getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('says so when the withdraw fails', async () => {
    vi.mocked(withdrawEventReport).mockRejectedValueOnce(new Error('down'));
    await fileAgain('report-9');
    await act(async () => {
      fireEvent.click(screen.getByText(alreadyCopy.withdrawButton));
    });
    expect(screen.getByRole('alert').textContent).toBe(
      alreadyCopy.withdrawError,
    );
  });

  it("offers only See your report when the page doesn't know the report", async () => {
    const { onSuccess } = await fileAgain(null);
    expect(screen.queryByText(alreadyCopy.withdrawButton)).toBeNull();
    fireEvent.click(screen.getByText(alreadyCopy.seeReportButton));
    expect(onSuccess).toHaveBeenCalled();
  });

  it.each([
    ['a 400', new ApiError(400, 'Note rejected.'), 'Note rejected.'],
    ['a 500', new ApiError(500, 'Internal server error'), copy.genericError],
    ['a dropped connection', new Error('Failed to fetch'), copy.genericError],
  ])('says what %s means, beside the button', async (_case, err, shown) => {
    vi.mocked(fileEventReport).mockRejectedValueOnce(err);
    render(
      <EvidenceForm
        open
        onClose={vi.fn()}
        reportType="cancelled"
        eventId="event-1"
        eventDate="2026-11-20"
        eventTitle="The Grouch"
      />,
    );
    fireEvent.click(screen.getAllByRole('radio')[0]!);
    await act(async () => {
      fireEvent.click(screen.getByText(copy.submitButton));
    });
    expect(screen.getByRole('alert').textContent).toBe(shown);
    expect(screen.queryByText(alreadyCopy.heading)).toBeNull();
  });
});

describe('EvidenceForm report filed', () => {
  const filedCopy = copy.reportFiled;

  const fileReport = async (reportType: 'cancelled' | 'postponed') => {
    vi.mocked(fileEventReport).mockResolvedValueOnce(undefined as never);
    const onSuccess = vi.fn();
    const onClose = vi.fn();
    render(
      <EvidenceForm
        open
        onClose={onClose}
        onSuccess={onSuccess}
        reportType={reportType}
        eventId="event-1"
        eventDate="2026-11-20"
        eventTitle="The Grouch"
      />,
    );
    fireEvent.click(screen.getAllByRole('radio')[0]!);
    await act(async () => {
      fireEvent.click(screen.getByText(copy.submitButton));
    });
    return { onSuccess, onClose };
  };

  it('confirms the filing instead of closing silently', async () => {
    const { onSuccess, onClose } = await fileReport('postponed');
    expect(screen.getByText(filedCopy.heading)).toBeTruthy();
    expect(
      screen.getByText(filedCopy.recap('Postponed', 'The Grouch')),
    ).toBeTruthy();
    expect(
      screen.getByText(filedCopy.progress(ER_POLICY.confirmsRequired)),
    ).toBeTruthy();
    expect(
      screen.getByText(filedCopy.body(ER_POLICY.confirmsRequired)),
    ).toBeTruthy();
    // The page is not refreshed under the sheet.
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('goes back to the show and refreshes it from Back to show', async () => {
    const { onSuccess, onClose } = await fileReport('cancelled');
    fireEvent.click(screen.getByText(filedCopy.backButton));
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('EvidenceForm reopened after filing', () => {
  it('starts from a blank form when the parent closes it another way', async () => {
    vi.mocked(fileEventReport).mockResolvedValueOnce(undefined as never);
    const props = {
      onClose: vi.fn(),
      reportType: 'cancelled' as const,
      eventId: 'event-1',
      eventDate: '2026-11-20',
      eventTitle: 'The Grouch',
    };
    const { rerender } = render(<EvidenceForm open {...props} />);
    fireEvent.click(screen.getAllByRole('radio')[0]!);
    await act(async () => {
      fireEvent.click(screen.getByText(copy.submitButton));
    });
    expect(screen.getByText(copy.reportFiled.heading)).toBeTruthy();
    rerender(<EvidenceForm open={false} {...props} />);
    rerender(<EvidenceForm open {...props} />);
    expect(screen.queryByText(copy.reportFiled.heading)).toBeNull();
    expect(
      screen
        .getAllByRole('radio')
        .every((radio) => radio.getAttribute('aria-checked') === 'false'),
    ).toBe(true);
  });
});
