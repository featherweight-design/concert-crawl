// @vitest-environment jsdom

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { draftVenueGlyphs, saveVenueIcon } from '@/lib/actions/venues';
import { LookEditor, useLookEditor } from './LookEditor';

vi.mock('@/lib/actions/venues', () => ({
  draftVenueGlyphs: vi.fn(),
  saveVenueIcon: vi.fn(),
}));

const COPY = ADMIN_COPY.venueDetails.look;
const ICON = ADMIN_COPY.addVenue.icon;
const SVG = '<svg viewBox="0 0 24 24"><path d="M4 12h16"/></svg>';
const VENUE = {
  id: 'v1',
  slug: 'new-room-denver',
  name: 'New Room',
  venueType: null,
  glyphSvg: null,
  heroSetting: null,
};
const onSaved = vi.fn();
const mockSave = vi.mocked(saveVenueIcon);

const Host = ({
  venue = VENUE,
  phone = false,
}: {
  venue?: Parameters<typeof useLookEditor>[0];
  phone?: boolean;
}) => {
  const look = useLookEditor(venue, onSaved);
  return (
    <>
      <button type="button" onClick={() => look.open('icon')}>
        open icon
      </button>
      <button type="button" onClick={() => look.open('hero')}>
        open hero
      </button>
      <LookEditor phone={phone} venue={venue} look={look} />
    </>
  );
};
const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));
const pick = (setting: string) =>
  fireEvent.click(screen.getByTestId(`add-venue-icon-setting-${setting}`));
const saveButton = () => screen.getByRole('button', { name: COPY.save });

beforeEach(() => {
  vi.clearAllMocks();
  mockSave.mockResolvedValue({ ok: true });
});

describe('LookEditor', () => {
  it.each([false, true])(
    'saves only the hero setting (phone %s)',
    async (phone) => {
      render(<Host phone={phone} />);
      press('open hero');
      expect(saveButton()).toHaveProperty('disabled', true);
      expect(screen.queryByTestId('details-look-hero-preview')).toBeNull();
      pick('club');
      const preview = screen.getByTestId('details-look-hero-preview');
      expect(
        preview.querySelector('[data-venue-setting="club"]'),
      ).not.toBeNull();
      press(COPY.save);
      await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
      expect(mockSave).toHaveBeenCalledWith('v1', { heroSetting: 'club' });
      expect(screen.queryByRole('dialog')).toBeNull();
    },
  );

  it('starts on the setting the site shows, with nothing to save until it changes', () => {
    render(<Host venue={{ ...VENUE, slug: 'red-rocks-amphitheatre' }} />);
    press('open hero');
    expect(
      screen
        .getByTestId('add-venue-icon-setting-outdoor')
        .getAttribute('aria-checked'),
    ).toBe('true');
    expect(saveButton()).toHaveProperty('disabled', true);
    pick('arena');
    expect(saveButton()).toHaveProperty('disabled', false);
    press(COPY.cancel);
    press('open hero');
    expect(saveButton()).toHaveProperty('disabled', true);
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('keeps the pick and says so when the save fails', async () => {
    mockSave.mockResolvedValueOnce({ ok: false });
    render(<Host />);
    press('open hero');
    pick('gallery');
    press(COPY.save);
    expect((await screen.findByRole('alert')).textContent).toBe(
      COPY.heroSaveFailed,
    );
    expect(onSaved).not.toHaveBeenCalled();
    press(COPY.save);
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  });

  it('lets go of the dialog when the save never lands', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockSave.mockRejectedValueOnce(new Error('offline'));
    render(<Host />);
    press('open hero');
    pick('gallery');
    press(COPY.save);
    expect((await screen.findByRole('alert')).textContent).toBe(
      COPY.heroSaveFailed,
    );
    press(COPY.cancel);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('moves focus into the icon dialog, past its hidden file inputs', () => {
    render(<Host />);
    press('open icon');
    const dialog = screen.getByRole('dialog');
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.hasAttribute('hidden')).toBe(false);
  });

  it('drops a cancelled backdrop, and won’t save the icon the site already has', async () => {
    const { rerender } = render(<Host />);
    press('open icon');
    fireEvent.change(screen.getByTestId('add-venue-icon-upload'), {
      target: { files: [new File([SVG], 'own.svg')] },
    });
    await screen.findByTestId('add-venue-icon-draft');
    pick('arena');
    press(COPY.cancel);
    press('open icon');
    expect(
      screen
        .getByTestId('add-venue-icon-setting-arena')
        .getAttribute('aria-checked'),
    ).toBe('false');
    press(COPY.save);
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    const saved = mockSave.mock.calls[0]?.[1];
    rerender(
      <Host
        venue={{
          ...VENUE,
          glyphSvg: saved?.glyphSvg ?? null,
          heroSetting: saved?.heroSetting ?? null,
        }}
      />,
    );
    press('open icon');
    expect(saveButton()).toHaveProperty('disabled', true);
  });

  it('holds the hero save while icons are drafting', () => {
    vi.mocked(draftVenueGlyphs).mockReturnValue(new Promise(() => {}));
    render(<Host />);
    press('open icon');
    press(ICON.drafts.draft);
    press(COPY.cancel);
    press('open hero');
    pick('club');
    expect(saveButton()).toHaveProperty('disabled', true);
    expect(screen.getByText(COPY.heroWaits)).toBeTruthy();
  });

  it('saves a drafted icon in the venue’s own backdrop, and keeps drafts over a close', async () => {
    vi.mocked(draftVenueGlyphs).mockResolvedValue({
      ok: true,
      data: {
        drafts: [{ label: 'Marquee', source: { kind: 'name' }, svg: SVG }],
        hidden: { fill: 0, offGrid: 0, invalid: 0, total: 1 },
        asked: 4,
      },
    });
    render(<Host venue={{ ...VENUE, heroSetting: 'theater' }} />);
    press('open icon');
    const dialog = screen.getByRole('dialog', { name: ICON.title('New Room') });
    // The dialog titles it, so the step doesn't repeat its own heading.
    expect(within(dialog).queryByRole('heading', { level: 1 })).toBeNull();
    expect(saveButton()).toHaveProperty('disabled', true);
    press(ICON.drafts.draft);
    await screen.findByTestId('add-venue-icon-draft');
    press(COPY.cancel);
    press('open icon');
    press(COPY.save);
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(draftVenueGlyphs).toHaveBeenCalledTimes(1);
    expect(mockSave).toHaveBeenCalledWith('v1', {
      glyphSvg: SVG,
      heroSetting: 'theater',
    });
  });
});
