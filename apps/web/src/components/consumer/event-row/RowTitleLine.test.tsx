// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RowTitleLine } from './RowTitleLine';

describe('RowTitleLine', () => {
  it('tints the title on hover by default', () => {
    render(<RowTitleLine headliner="Big Signal" tourName={null} showsTour />);
    expect(screen.getByTestId('row-title').className).toContain(
      'group-hover/eventtitle:text-signal',
    );
  });

  it('keeps the title in --fg when the hover tint is off (carded rows)', () => {
    render(
      <RowTitleLine
        headliner="Big Signal"
        tourName={null}
        showsTour
        hoverTint={false}
      />,
    );
    const title = screen.getByTestId('row-title');
    expect(title).toHaveClass('text-fg');
    expect(title.className).not.toContain('signal');
  });

  it('renders the headliner alone when the surface carries no tour clause', () => {
    render(
      <RowTitleLine
        headliner="Wednesday"
        tourName="Rat Saw God Tour"
        showsTour={false}
      />,
    );
    expect(screen.getByTestId('row-title')).toHaveTextContent('Wednesday');
    expect(screen.queryByTestId('row-tour-clause')).not.toBeInTheDocument();
  });

  it('renders the tour clause when the surface takes one and the line holds it', () => {
    render(
      <RowTitleLine
        headliner="Wednesday"
        tourName="Rat Saw God Tour"
        showsTour
      />,
    );
    expect(screen.getByTestId('row-tour-clause')).toHaveTextContent(
      'Rat Saw God Tour',
    );
  });

  it('renders no clause when the show has no tour name', () => {
    render(<RowTitleLine headliner="Wednesday" tourName={null} showsTour />);
    expect(screen.queryByTestId('row-tour-clause')).not.toBeInTheDocument();
    // No clause means no measuring copies either — nothing to decide.
    expect(screen.getByTestId('row-title-line').children).toHaveLength(1);
  });

  it('gives the title slot to the tour name when the surface promotes it', () => {
    render(
      <RowTitleLine
        headliner="Wednesday"
        tourName="Rat Saw God Tour"
        showsTour={false}
        promotesTour
      />,
    );
    expect(screen.getByTestId('row-title')).toHaveTextContent(
      'Rat Saw God Tour',
    );
    expect(screen.queryByTestId('row-tour-clause')).not.toBeInTheDocument();
  });

  it('announces the artist before the promoted tour name', () => {
    render(
      <RowTitleLine
        headliner="Wednesday"
        tourName="Rat Saw God Tour"
        showsTour={false}
        promotesTour
      />,
    );
    const box = screen.getByTestId('row-title-line');
    const artist = screen.getByTestId('row-promoted-artist');
    expect(artist).toHaveTextContent('Wednesday');
    expect(box.firstElementChild).toBe(artist);
  });

  it('falls back to the headliner when a promoting surface has no tour name', () => {
    render(
      <RowTitleLine
        headliner="Wednesday"
        tourName={null}
        showsTour={false}
        promotesTour
      />,
    );
    expect(screen.getByTestId('row-title')).toHaveTextContent('Wednesday');
    expect(screen.queryByTestId('row-promoted-artist')).not.toBeInTheDocument();
  });

  it('hides the separator glyph from assistive tech', () => {
    render(
      <RowTitleLine
        headliner="Wednesday"
        tourName="Rat Saw God Tour"
        showsTour
      />,
    );
    const clause = screen.getByTestId('row-tour-clause');
    const glyph = clause.querySelector('[aria-hidden]');
    expect(glyph).not.toBeNull();
    // The clause's own text is not hidden — only the punctuation before it.
    expect(clause).toHaveTextContent('Rat Saw God Tour');
  });

  it('hides the measuring copies from assistive tech', () => {
    render(
      <RowTitleLine
        headliner="Wednesday"
        tourName="Rat Saw God Tour"
        showsTour
      />,
    );
    // Two copies of the headliner exist in the DOM; only one is announced.
    expect(screen.getAllByText('Wednesday')).toHaveLength(2);
    const box = screen.getByTestId('row-title-line');
    const hiddenCopies = Array.from(box.children).filter(
      (child) => child.getAttribute('aria-hidden') !== null,
    );
    expect(hiddenCopies).toHaveLength(1);
  });

  // Verified in Chromium: without the shell the nowrap measuring copy widens
  // the row's bordered ancestor at 5 of 6 column widths, and that overflow
  // propagates out to the document. jsdom cannot measure it, so the structure
  // is what the guard asserts.
  it('clips the measuring copies so they cannot widen any ancestor', () => {
    render(
      <RowTitleLine
        headliner="Godspeed You! Black Emperor and Friends"
        tourName="The Silver Cord Marathon World Tour 2026"
        showsTour
      />,
    );
    const box = screen.getByTestId('row-title-line');
    const shell = Array.from(box.children).find(
      (child) => child.getAttribute('aria-hidden') !== null,
    );
    expect(shell).toBeInstanceOf(HTMLElement);
    if (!(shell instanceof HTMLElement)) return;
    expect(shell.style.overflow).toBe('hidden');
    expect(shell.style.width).toBe('0px');
    expect(shell.style.height).toBe('0px');
  });

  it('carries no status pill, no strike and no fallback title', () => {
    const { container } = render(
      <RowTitleLine
        headliner="Wednesday"
        tourName="Rat Saw God Tour"
        showsTour
      />,
    );
    expect(container.querySelector('p')).toBeNull();
    const title = screen.getByTestId('row-title');
    expect(title.style.textDecoration).toBe('');
  });

  // B+ rows board: a cancelled show strikes and dims its headliner.
  it('strikes and dims the headliner when struck', () => {
    render(
      <RowTitleLine headliner="The Grouch" tourName={null} showsTour struck />,
    );
    const title = screen.getByTestId('row-title');
    expect(title.style.textDecoration).toMatch(/^line-through( [\d.]+px)?$/);
    expect(title.className).toContain('text-fg-muted');
    expect(title.className).not.toMatch(/(^|\s)text-fg(\s|$)/);
  });

  it('takes the narrow step of the ramp at ≤360px', () => {
    const { rerender } = render(
      <RowTitleLine headliner="Wednesday" tourName={null} showsTour />,
    );
    expect(screen.getByTestId('row-title').style.fontSize).toBe('15.5px');
    rerender(
      <RowTitleLine headliner="Wednesday" tourName={null} showsTour narrow />,
    );
    expect(screen.getByTestId('row-title').style.fontSize).toBe('14.5px');
  });

  it('does not grow the line box when a tour clause is present', () => {
    // jsdom has no layout engine, so `offsetHeight` is 0 either way. The
    // equality still holds the contract that matters — the clause must not
    // introduce anything that could add a second line box — and it is backed
    // by the structural assertions below: the clause is a nowrap sibling of
    // the title inside one flex line, on the title's own leading.
    const { unmount } = render(
      <RowTitleLine headliner="Wednesday" tourName={null} showsTour />,
    );
    const without = screen.getByTestId('row-title-line').offsetHeight;
    unmount();

    render(
      <RowTitleLine
        headliner="Wednesday"
        tourName="Rat Saw God Tour"
        showsTour
      />,
    );
    const box = screen.getByTestId('row-title-line');
    expect(box.offsetHeight).toBe(without);

    const clause = screen.getByTestId('row-tour-clause');
    expect(clause.parentElement).toBe(box);
    expect(clause.style.whiteSpace).toBe('nowrap');
    expect(clause.style.lineHeight).toBe(
      screen.getByTestId('row-title').style.lineHeight,
    );
    // Smaller than the headliner, so its own line box can never be the taller.
    expect(parseFloat(clause.style.fontSize)).toBeLessThan(
      parseFloat(screen.getByTestId('row-title').style.fontSize),
    );
  });

  // A 320px row once squeezed "Steve Lacy" to "S…" beside SOLD OUT. The title
  // keeps an 8ch basis and the line wraps, so the chip drops below instead.
  it('lets a trailing chip wrap below rather than squeeze the title', () => {
    render(
      <RowTitleLine
        headliner="Steve Lacy"
        tourName={null}
        showsTour={false}
        trailing={<span>Sold out</span>}
      />,
    );
    expect(screen.getByTestId('row-title-line')).toHaveClass('flex-wrap');
    // The inline style, not toHaveStyle: jsdom's computed style drops a `ch`
    // flex basis and `max-content`, so a computed-style check can never pass.
    const title = screen.getByTestId('row-title');
    expect(title.style.flex).toBe('1 1 8ch');
    expect(title.style.maxWidth).toBe('max-content');
  });

  it('keeps a chipless title line unwrapped', () => {
    render(<RowTitleLine headliner="Wednesday" tourName={null} showsTour />);
    expect(screen.getByTestId('row-title-line')).not.toHaveClass('flex-wrap');
  });
});
