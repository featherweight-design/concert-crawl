// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { TileSheet } from './TileSheet';

const stubPhone = (matches: boolean) =>
  vi.stubGlobal('matchMedia', () => ({
    matches,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));

const draw = () =>
  render(
    <TileSheet
      testId="tile-trigger"
      title="Artists"
      panel="artists"
      sheet={<p>Matched</p>}
    >
      <div>Tile</div>
    </TileSheet>,
  );

describe('TileSheet', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('is a plain tile above the phone width, where the panel is on the page', () => {
    stubPhone(false);
    draw();
    expect(screen.getByText('Tile')).toBeInTheDocument();
    expect(screen.queryByTestId('tile-trigger')).toBeNull();
  });

  it('opens the panel as a sheet when the phone taps the tile', () => {
    stubPhone(true);
    draw();
    expect(screen.queryByText('Matched')).toBeNull();
    fireEvent.click(screen.getByTestId('tile-trigger'));
    expect(screen.getByText('Matched')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('opens on load when the URL names its panel, on the phone', () => {
    stubPhone(true);
    window.history.pushState({}, '', '/admin?panel=artists');
    draw();
    expect(screen.getByText('Matched')).toBeInTheDocument();
    window.history.pushState({}, '', '/admin');
  });

  it('stays shut when the URL names another panel', () => {
    stubPhone(true);
    window.history.pushState({}, '', '/admin?panel=email');
    draw();
    expect(screen.queryByText('Matched')).toBeNull();
    window.history.pushState({}, '', '/admin');
  });
});
