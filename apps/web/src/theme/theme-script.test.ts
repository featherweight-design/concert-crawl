// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { themeScript } from './theme-script';

const run = () => new Function(themeScript)();

const system = (dark: boolean) =>
  vi.stubGlobal('matchMedia', () => ({ matches: dark }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('style');
});

const painted = () => document.documentElement.getAttribute('data-theme');

describe('themeScript', () => {
  it('paints a stored theme name', () => {
    system(false);
    localStorage.setItem('cc-theme', 'electric');
    run();
    expect(painted()).toBe('electric');
  });

  it.each(['constructor', '__proto__', 'toString', 'hasOwnProperty', 'nope'])(
    'ignores a tampered value (%s) and follows the system',
    (value) => {
      system(true);
      localStorage.setItem('cc-theme', value);
      run();
      expect(painted()).toBe('electric');
    },
  );

  it('follows a light system when nothing valid is stored', () => {
    system(false);
    run();
    expect(painted()).toBe('light');
  });

  it('follows the dark system when storage is blocked', () => {
    system(true);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    run();
    expect(painted()).toBe('electric');
  });

  it('lands on light when neither storage nor matchMedia can be read', () => {
    vi.stubGlobal('matchMedia', () => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    run();
    expect(painted()).toBe('light');
  });
});
