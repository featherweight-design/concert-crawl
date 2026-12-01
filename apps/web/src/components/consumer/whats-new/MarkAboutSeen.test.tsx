// @vitest-environment jsdom

import { render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { hasSeenAbout } from '@/lib/about-seen';
import { MarkAboutSeen } from './MarkAboutSeen';

afterEach(() => {
  window.localStorage.clear();
});

describe('MarkAboutSeen', () => {
  it('marks About seen on mount and renders nothing', () => {
    expect(hasSeenAbout()).toBe(false);
    const { container } = render(<MarkAboutSeen />);
    expect(hasSeenAbout()).toBe(true);
    expect(container.innerHTML).toBe('');
  });
});
