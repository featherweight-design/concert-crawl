'use client';

/**
 * What the Look card's buttons open (addendum 3 ruling, 3b): the Icon step and
 * the six-settings picker from Add a venue (`05/step-3-icon-optional`,
 * `icon-mobile`), in a dialog on desktop and a full-screen sheet on phone.
 * Each saves by itself; the Details save bar doesn't cover them.
 */

import { useState } from 'react';
import type { Venue } from '@concert-crawl/types';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { HeroPicker, IconStep } from '@/components/admin/add-venue/IconStep';
import { useIconDrafts } from '@/components/admin/add-venue/useIconDrafts';
import {
  AdminButton,
  AdminDialog,
  AdminSheet,
} from '@/components/admin/primitives';
import { VenueSign, venueHeroSetting } from '@/components/consumer/venue-glyph';
import type { VenueHeroSetting } from '@/components/consumer/venue-glyph/definitions/venue-settings';
import { saveVenueIcon } from '@/lib/actions/venues';
import { errorStyle, hintStyle } from '../source/source-parts';
import type { LookPart } from './details-parts';

const COPY = ADMIN_COPY.venueDetails.look;
const ICON_COPY = ADMIN_COPY.addVenue.icon;

type LookVenue = Pick<
  Venue,
  'id' | 'slug' | 'name' | 'venueType' | 'glyphSvg' | 'heroSetting'
>;

/** The open part, the picks in it, and its save. */
export const useLookEditor = (venue: LookVenue, onSaved: () => void) => {
  const icon = useIconDrafts(venue.venueType ?? '');
  const [part, setPart] = useState<LookPart | null>(null);
  const [setting, setSetting] = useState<VenueHeroSetting | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = venueHeroSetting(venue);

  const open = (next: LookPart) => {
    // Both start from what the site shows now, never an earlier visit's pick.
    setSetting(current);
    icon.setSetting(current);
    icon.fail(null);
    setError(null);
    setPart(next);
  };

  const save = async () => {
    const payload =
      part === 'icon'
        ? icon.picked && {
            glyphSvg: icon.picked.svg,
            heroSetting: icon.setting,
          }
        : setting && { heroSetting: setting };
    if (!payload || saving) return;
    setSaving(true);
    setError(null);
    const failed = part === 'icon' ? ICON_COPY.saveFailed : COPY.heroSaveFailed;
    try {
      const outcome = await saveVenueIcon(venue.id, payload);
      if (!outcome.ok) {
        setError(outcome.error ?? failed);
        return;
      }
      setPart(null);
      onSaved();
    } catch (err) {
      console.error('LookEditor: save failed', { venueId: venue.id, err });
      setError(failed);
    } finally {
      setSaving(false);
    }
  };

  return {
    icon,
    part,
    setting,
    setSetting,
    saving,
    error,
    // Server actions run one at a time, so a save would hang behind the drafts.
    waiting: part === 'hero' && icon.phase === 'drafting',
    // Something to save once it differs from what the site shows.
    canSave:
      part === 'icon'
        ? icon.picked !== null &&
          icon.phase !== 'drafting' &&
          (icon.picked.svg !== venue.glyphSvg || icon.setting !== current)
        : setting !== null && setting !== current && icon.phase !== 'drafting',
    open,
    close: () => setPart(null),
    save,
  };
};

export const LookEditor = ({
  phone,
  venue,
  look,
}: {
  phone: boolean;
  venue: LookVenue;
  look: ReturnType<typeof useLookEditor>;
}) => {
  if (look.part === null) return null;
  const isIcon = look.part === 'icon';
  const title = !isIcon
    ? COPY.hero
    : phone
      ? ICON_COPY.phoneTitle(venue.name)
      : ICON_COPY.title(venue.name);

  const body = (
    <fieldset
      disabled={look.saving}
      data-testid={`details-look-editor-${look.part}`}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 14,
        margin: 0,
        padding: 0,
        border: 0,
        minWidth: 0,
      }}
    >
      {isIcon ? (
        <IconStep
          phone={phone}
          venueId={venue.id}
          venueName={venue.name}
          icon={look.icon}
        />
      ) : (
        <>
          <p style={{ ...hintStyle, margin: 0 }}>{COPY.heroNote}</p>
          {look.setting !== null && (
            <div
              data-testid="details-look-hero-preview"
              style={{
                position: 'relative',
                height: phone ? 150 : 220,
                borderRadius: 12,
                overflow: 'hidden',
                border: '1px solid var(--border)',
              }}
            >
              <VenueSign
                slug={venue.slug}
                glyphSvg={venue.glyphSvg}
                heroSetting={look.setting}
                glyphSize={phone ? 90 : 130}
                fallback={null}
              />
            </div>
          )}
          <HeroPicker
            phone={phone}
            value={look.setting}
            onPick={look.setSetting}
          />
        </>
      )}
    </fieldset>
  );
  // Beside the buttons, never in the scrolling body, where it could sit unseen.
  const status =
    look.error !== null ? (
      <p role="alert" style={{ ...errorStyle, margin: 0, flex: 1 }}>
        {look.error}
      </p>
    ) : look.waiting ? (
      <p role="status" style={{ ...hintStyle, margin: 0, flex: 1 }}>
        {COPY.heroWaits}
      </p>
    ) : null;
  const buttons = (
    <>
      <AdminButton
        variant="outline"
        fullWidth={phone}
        disabled={look.saving}
        onClick={look.close}
      >
        {COPY.cancel}
      </AdminButton>
      <AdminButton
        variant="gradient"
        fullWidth={phone}
        disabled={!look.canSave || look.saving}
        style={{
          ...(!look.canSave && { opacity: 0.5, cursor: 'not-allowed' }),
        }}
        onClick={() => void look.save()}
      >
        {look.saving ? COPY.saving : COPY.save}
      </AdminButton>
    </>
  );

  return phone ? (
    <AdminSheet
      fullScreen
      pinnedFooter
      title={title}
      onClose={look.close}
      dismissible={!look.saving}
      footer={
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {status}
          <div style={{ display: 'flex', gap: 10 }}>{buttons}</div>
        </div>
      }
    >
      {body}
    </AdminSheet>
  ) : (
    <AdminDialog
      accent="var(--signal)"
      label={title}
      heading={title}
      width={isIcon ? 760 : 620}
      dismissible={!look.saving}
      onDismiss={look.close}
      footer={
        <>
          {status}
          {buttons}
        </>
      }
    >
      <div
        style={{
          marginTop: 14,
          // The icon step outgrows a laptop screen; the buttons stay in view.
          maxHeight: 'calc(100dvh - 210px)',
          overflowY: 'auto',
        }}
      >
        {body}
      </div>
    </AdminDialog>
  );
};
