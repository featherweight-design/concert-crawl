// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('next/navigation', () => ({ useRouter: () => ({ back: vi.fn() }) }));

import { SearchBar } from './SearchBar';

afterEach(cleanup);

describe('SearchBar', () => {
  // A flex item will not shrink below its content by default, which ran the
  // field off the right edge at 320px.
  it('lets the field shrink on the narrowest phones', () => {
    render(<SearchBar value="" onChange={vi.fn()} onClear={vi.fn()} />);
    expect(screen.getByRole('textbox').parentElement).toHaveStyle({
      minWidth: '0',
    });
  });
});
