// @vitest-environment jsdom

// The new-password field hosts the strength panel: the field's own error line moves into the panel's slot, the input is
// described by the panel's ids, a focus loads the estimator, and the panel steps aside while the account is being made
// unless a line shows.

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { unscored } from '@/lib/auth/password';

const prime = vi.fn();
vi.mock('./use-password-strength', () => ({
  usePasswordStrength: (pw: string) => ({
    reading: unscored(pw),
    live: '',
    prime,
  }),
}));

import { NewPasswordField } from './NewPasswordField';
import { STRENGTH_ID, STRENGTH_LINE_ID } from './StrengthPanel';

afterEach(() => {
  cleanup();
  prime.mockClear();
});

function draw(props: { error?: string; making?: boolean } = {}) {
  render(
    <NewPasswordField
      label="Password"
      value="abc"
      onChange={() => {}}
      inputs={['a@b.co']}
      {...props}
    />,
  );
  return screen.getByLabelText('Password');
}

describe('NewPasswordField', () => {
  it('draws the panel under the field and is described by its guides', () => {
    const input = draw();
    expect(document.getElementById(STRENGTH_ID)).not.toBeNull();
    expect(input.getAttribute('aria-describedby')).toBe(STRENGTH_ID);
    expect(input.getAttribute('aria-invalid')).toBeNull();
  });

  it('puts the error line in the panel slot, once, named first', () => {
    const input = draw({ error: 'Use at least 8 characters.' });
    expect(screen.getAllByText('Use at least 8 characters.')).toHaveLength(1);
    expect(document.getElementById(STRENGTH_LINE_ID)?.textContent).toContain(
      'Use at least 8 characters.',
    );
    expect(input.getAttribute('aria-describedby')).toBe(
      `${STRENGTH_LINE_ID} ${STRENGTH_ID}`,
    );
    expect(input.getAttribute('aria-invalid')).toBe('true');
  });

  it('loads the estimator on focus', () => {
    fireEvent.focus(draw());
    expect(prime).toHaveBeenCalledTimes(1);
  });

  it('steps the panel aside while making the account', () => {
    const input = draw({ making: true });
    expect(document.querySelector('[data-strength-panel]')).toBeNull();
    expect(input.getAttribute('aria-describedby')).toBeNull();
  });

  it('keeps the panel while making if a line shows', () => {
    draw({ making: true, error: 'Use at least 8 characters.' });
    expect(document.querySelector('[data-strength-panel]')).not.toBeNull();
  });
});
