// @vitest-environment jsdom

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { UserMenuVersionFooter } from './UserMenuVersionFooter';

describe('UserMenuVersionFooter', () => {
  it('renders the build label', () => {
    render(<UserMenuVersionFooter build="v0.5.0-beta" />);
    expect(screen.getByText('v0.5.0-beta')).toBeTruthy();
  });

  it('is a status line: nothing to press, nothing in the tab order', () => {
    const { container } = render(<UserMenuVersionFooter build="v0.5.0-beta" />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    expect(container.querySelector('[tabindex]')).toBeNull();
  });

  it('keeps the end inset for the Tell us tab', () => {
    render(<UserMenuVersionFooter build="v0.5.0-beta" endInset={28} />);
    expect(screen.getByTestId('version-footer').style.padding).toBe(
      '10px 42px 10px 14px',
    );
  });
});
