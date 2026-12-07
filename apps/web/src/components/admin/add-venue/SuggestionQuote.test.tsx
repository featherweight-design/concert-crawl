// @vitest-environment jsdom

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { SuggestionQuote } from './SuggestionQuote';

const COPY = ADMIN_COPY.addVenue.basics.suggestion;

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: Record<string, unknown>) => (
    <a href={String(href)} {...rest}>
      {children as never}
    </a>
  ),
}));

beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const suggestion = {
  id: 'fb 1',
  handle: 'ana.b',
  createdAt: '2026-11-04T18:00:00Z',
  message: 'Dazzle on Curtis has jazz almost every night',
};

describe('SuggestionQuote', () => {
  it('quotes the message with the attribution and Back to it inline', () => {
    render(<SuggestionQuote suggestion={suggestion} />);
    const box = screen.getByTestId('suggestion-quote');
    expect(box).toHaveTextContent(COPY.from('ana.b', 'Nov 4'));
    expect(box).toHaveTextContent(`“${suggestion.message}”`);
    expect(screen.getByTestId('suggestion-back')).toHaveAttribute(
      'href',
      '/admin/operations?tab=feedback&item=fb%201',
    );
    expect(screen.queryByRole('button', { name: COPY.showAll })).toBeNull();
  });

  it('leaves the handle out when the reporter has none', () => {
    render(<SuggestionQuote suggestion={{ ...suggestion, handle: null }} />);
    expect(screen.getByTestId('suggestion-quote')).toHaveTextContent(
      COPY.from(null, 'Nov 4'),
    );
  });

  it('clamps a long message: Show all opens it, Show less closes it, Back to it stays', () => {
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(200);
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(72);
    render(<SuggestionQuote suggestion={suggestion} />);
    const showAll = screen.getByRole('button', { name: COPY.showAll });
    expect(showAll).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getAllByTestId('suggestion-back')).toHaveLength(1);
    fireEvent.click(showAll);
    const showLess = screen.getByRole('button', { name: COPY.showLess });
    expect(showLess).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByTestId('suggestion-back')).toHaveLength(1);
    fireEvent.click(showLess);
    expect(screen.getByRole('button', { name: COPY.showAll })).toBeTruthy();
  });
});
