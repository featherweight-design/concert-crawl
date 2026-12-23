// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ProfileHero } from './ProfileHero';
import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';

const SETTINGS_COPY = CONSUMER_COPY.settings;
const mockUseUser = vi.fn();
vi.mock('@clerk/nextjs', () => ({ useUser: () => mockUseUser() }));

// jsdom has no matchMedia, and ProfileHero reads the viewport through it.
beforeEach(() => {
  mockUseUser.mockReturnValue({ user: { firstName: 'Hugh' } });
  vi.stubGlobal('matchMedia', (query: string): MediaQueryList => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const base = {
  handle: 'hugh',
  displayRole: 'fan' as const,
  roleBadge: null,
  city: null,
  joined: 'Nov 2026',
  cred: 0,
};

const bannerImage = () =>
  (screen.getByTestId('profile-banner') as HTMLElement).style.backgroundImage;

// `truncate` clips at the padding box, so a tight line cut the tails off g and
// y. The padding has to be cancelled or the row grows past the board.
describe('ProfileHero handle', () => {
  it('pads the clip box for descenders without growing the row', () => {
    render(
      <ProfileHero {...base} avatarColor="signal" avatarSecondColor={null} />,
    );
    expect(screen.getByText('@hugh')).toHaveClass(
      'truncate',
      'pb-1.5',
      '-mb-1.5',
    );
  });
});

// Addendum 5 item 9 (role-chips-m): every role chip is drawn in its own
// colour, text and hairline, with a matching dot: ADMIN amber, PROMOTER
// accent, BETA signal. Everyone else gets no chip.
describe('ProfileHero role chips', () => {
  const chip = (label: string) =>
    screen.getByText(label).closest('span') as HTMLElement;

  it.each([
    ['admin', 'Admin', 'var(--price-text-warning)', 'var(--warning)'],
    ['promoter', 'Promoter', 'var(--price-text-accent)', 'var(--accent)'],
    ['beta', 'Beta', 'var(--price-text-signal)', 'var(--signal)'],
  ] as const)(
    'draws %s in its own colour, text and hairline',
    (roleBadge, label, text, hairline) => {
      render(
        <ProfileHero
          {...base}
          roleBadge={roleBadge}
          avatarColor="signal"
          avatarSecondColor={null}
        />,
      );
      expect(chip(label).style.color).toBe(text);
      expect(chip(label).style.border).toContain(hairline);
      // The dot is the colour key the chip matches.
      const dot = chip(label).querySelector('[aria-hidden]') as HTMLElement;
      expect(dot.style.background).toBe(hairline);
    },
  );

  it('draws no chip for everyone else', () => {
    render(
      <ProfileHero
        {...base}
        roleBadge={null}
        avatarColor="signal"
        avatarSecondColor={null}
      />,
    );
    expect(screen.queryByText('Admin')).toBeNull();
    expect(screen.queryByText('Promoter')).toBeNull();
    expect(screen.queryByText('Beta')).toBeNull();
  });
});

describe('ProfileHero banner', () => {
  it('is a solid band with one avatar colour', () => {
    render(
      <ProfileHero {...base} avatarColor="signal" avatarSecondColor={null} />,
    );
    expect(screen.getByTestId('profile-banner').dataset.striped).toBe('false');
    expect(bannerImage()).not.toContain('repeating-linear-gradient');
  });

  it('is a solid band when both colours are the same', () => {
    render(
      <ProfileHero {...base} avatarColor="signal" avatarSecondColor="signal" />,
    );
    expect(screen.getByTestId('profile-banner').dataset.striped).toBe('false');
  });

  it('is striped with two different colours', () => {
    render(
      <ProfileHero {...base} avatarColor="signal" avatarSecondColor="accent" />,
    );
    expect(screen.getByTestId('profile-banner').dataset.striped).toBe('true');
    expect(bannerImage()).toContain('repeating-linear-gradient');
  });
});

// jsdom does no hit-testing, so these pin the two classes that decide who gets
// a tap where the avatar layer rises into the banner.
describe('ProfileHero Edit button', () => {
  const zOf = (el: Element) =>
    Number(/(?:^|\s)z-(\d+)(?:\s|$)/.exec(el.className)?.[1] ?? 0);

  it('shrinks the avatar layer to its content (self-start) and stacks Edit above it', () => {
    render(
      <ProfileHero {...base} avatarColor="signal" avatarSecondColor={null} />,
    );
    const layer = screen.getByTestId('profile-avatar-layer');
    expect(layer.className).toContain('self-start');
    expect(zOf(screen.getByRole('link', { name: 'Edit' }))).toBeGreaterThan(
      zOf(layer),
    );
  });

  it.each([
    ['link', undefined],
    ['button', () => undefined],
  ] as const)('stacks the Edit %s above the avatar layer', (role, onEdit) => {
    render(
      <ProfileHero
        {...base}
        avatarColor="signal"
        avatarSecondColor={null}
        {...(onEdit ? { onEdit } : {})}
      />,
    );
    const edit = screen.getByRole(role, { name: 'Edit' });
    const layer = screen.getByTestId('profile-avatar-layer');
    expect(zOf(edit)).toBeGreaterThan(zOf(layer));
  });

  it('calls onEdit when the button is clicked', () => {
    const onEdit = vi.fn();
    render(
      <ProfileHero
        {...base}
        avatarColor="signal"
        avatarSecondColor={null}
        onEdit={onEdit}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(onEdit).toHaveBeenCalledOnce();
  });

  it('links to /me/edit without an onEdit', () => {
    render(
      <ProfileHero {...base} avatarColor="signal" avatarSecondColor={null} />,
    );
    expect(screen.getByRole('link', { name: 'Edit' })).toHaveAttribute(
      'href',
      '/me/edit',
    );
  });
});

// Addendum 14, 3g (profile-no-handle): same card, neutral. The viewer's first
// name stands in for the handle and the second line is the Pick a handle link.
describe('ProfileHero without a handle', () => {
  const anon = {
    ...base,
    handle: null,
    avatarColor: 'signal' as const,
    avatarSecondColor: 'accent' as const,
  };

  it('stands the first name in for the handle', () => {
    render(<ProfileHero {...anon} />);
    expect(screen.getByText('Hugh')).toBeInTheDocument();
  });

  it('falls back to the anonymous label with no first name', () => {
    mockUseUser.mockReturnValue({ user: { firstName: '' } });
    render(<ProfileHero {...anon} />);
    expect(screen.getByText(SETTINGS_COPY.anonymousLabel)).toBeInTheDocument();
  });

  it('draws the second line as a Pick a handle link', () => {
    render(<ProfileHero {...anon} />);
    expect(
      screen.getByRole('link', { name: SETTINGS_COPY.pickHandleCta }),
    ).toHaveAttribute('href', '/me/edit');
  });

  it('opens the edit dialog from the link in the desktop card', () => {
    const onEdit = vi.fn();
    render(<ProfileHero {...anon} layout="card" onEdit={onEdit} />);
    fireEvent.click(
      screen.getByRole('button', { name: SETTINGS_COPY.pickHandleCta }),
    );
    expect(onEdit).toHaveBeenCalledOnce();
  });

  it('mutes the banner stripes and ignores the avatar colours', () => {
    render(<ProfileHero {...anon} />);
    const banner = screen.getByTestId('profile-banner');
    expect(banner).toHaveAttribute('data-striped', 'true');
    expect(bannerImage()).toContain('--fg-muted');
    expect(bannerImage()).not.toContain('--signal');
  });

  it('wears the neutral ring around the dashed placeholder', () => {
    const { container } = render(<ProfileHero {...anon} />);
    const ring = container.querySelector('[data-avatar-ring="neutral"]');
    expect(ring).not.toBeNull();
    expect((ring as HTMLElement).style.background).toContain('--fg-muted');
    expect((ring as HTMLElement).style.boxShadow).toContain('4px');
    expect(
      container.querySelector('[data-avatar-glyph="person"]'),
    ).not.toBeNull();
  });

  it('keeps the gradient ring and the handle once one is picked', () => {
    const { container } = render(
      <ProfileHero {...base} avatarColor="signal" avatarSecondColor="accent" />,
    );
    expect(container.querySelector('[data-avatar-ring="neutral"]')).toBeNull();
    expect(screen.getByText('@hugh')).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: SETTINGS_COPY.pickHandleCta }),
    ).toBeNull();
  });
});
