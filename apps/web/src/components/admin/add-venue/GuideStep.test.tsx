// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { GuideStep } from './GuideStep';
import type { GuideFields } from './guide-rules';

const COPY = ADMIN_COPY.addVenue.guide;

const FIELDS: GuideFields = {
  insiderTip: '',
  chips: {
    accessibility: 'Step-free entrance on Curtis St.',
    age_policy: '',
    parking: '',
    bag_check: '',
    coat_check: '',
    will_call: '',
    food_drink: '',
    transit: '',
  },
};

const noop = () => undefined;

const renderStep = (props: Partial<Parameters<typeof GuideStep>[0]> = {}) =>
  render(
    <GuideStep
      phone
      status="failed"
      redraftFailed={false}
      drafts={null}
      fields={FIELDS}
      opened
      saveError={null}
      onDraft={noop}
      onFields={noop}
      onOpened={noop}
      onSkip={noop}
      {...props}
    />,
  );

// jsdom has no layout, so it ships no scrollIntoView.
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(cleanup);

describe('GuideStep on a phone', () => {
  it('shows closed rows, opens one in place and closes it on Done', () => {
    renderStep();
    expect(screen.queryByTestId('add-venue-guide-field-parking')).toBeNull();
    expect(screen.getAllByText(COPY.tapToWrite).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByTestId('add-venue-guide-field-parking-row'));
    expect(screen.getByTestId('add-venue-guide-field-parking')).toBeTruthy();
    fireEvent.click(screen.getByTestId('add-venue-guide-field-parking-done'));
    expect(screen.queryByTestId('add-venue-guide-field-parking')).toBeNull();
  });

  it('keeps one row open at a time', () => {
    renderStep();
    fireEvent.click(screen.getByTestId('add-venue-guide-field-parking-row'));
    // A real tap is pointerdown then click; the pointerdown must not swallow the click.
    fireEvent.pointerDown(
      screen.getByTestId('add-venue-guide-field-age_policy-row'),
    );
    fireEvent.click(screen.getByTestId('add-venue-guide-field-age_policy-row'));
    expect(screen.queryByTestId('add-venue-guide-field-parking')).toBeNull();
    expect(screen.getByTestId('add-venue-guide-field-age_policy')).toBeTruthy();
  });

  it('closes the open row on a tap outside it', () => {
    renderStep();
    fireEvent.click(screen.getByTestId('add-venue-guide-field-parking-row'));
    fireEvent.pointerDown(document.body);
    expect(screen.queryByTestId('add-venue-guide-field-parking')).toBeNull();
  });
});

describe('GuideStep desktop', () => {
  it('shows every field open', () => {
    renderStep({ phone: false });
    expect(screen.getByTestId('add-venue-guide-field-parking')).toBeTruthy();
    expect(
      screen.queryByTestId('add-venue-guide-field-parking-done'),
    ).toBeNull();
  });
});

describe('GuideStep states', () => {
  it('drafting keeps the Insider tip live and the chips as skeletons', () => {
    renderStep({ phone: false, status: 'drafting', opened: false });
    expect(
      screen.getByTestId('add-venue-guide-field-insider_tip'),
    ).toBeTruthy();
    expect(screen.getByTestId('add-venue-guide-skeleton-parking')).toBeTruthy();
  });

  it('failed shows the Failed pill, Try again and Write it myself', () => {
    const onDraft = vi.fn();
    renderStep({ status: 'failed', opened: false, onDraft });
    expect(screen.getByText(COPY.failedBadge)).toBeTruthy();
    fireEvent.click(screen.getByText(COPY.tryAgain));
    expect(onDraft).toHaveBeenCalledWith(false);
    expect(screen.getByText(COPY.writeMyself)).toBeTruthy();
  });
});
