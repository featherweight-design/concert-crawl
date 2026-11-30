'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { AdminSheet, useIsPhone } from '@/components/admin/primitives';

/**
 * A Health tile that opens its panel as a sheet on the phone (`03/g12-phone-spec`:
 * the Artists and Email panels stay off the page and open from their tiles).
 * Above 720 the panels are on the page, so the tile is plain and not a button.
 */
export const TileSheet = ({
  testId,
  title,
  panel,
  sheet,
  children,
}: {
  testId: string;
  /** `?panel=<this>` on the Health URL opens the sheet on load (Needs you's "Email on Health"). */
  panel: string;
  title: string;
  /** The panel's rows, drawn by the server. */
  sheet: ReactNode;
  /** The tile. */
  children: ReactNode;
}) => {
  const [open, setOpen] = useState(false);
  const isPhone = useIsPhone();
  // Read after mount, not during render, so the server and first client paint agree.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('panel') === panel)
      setOpen(true);
  }, [panel]);
  if (!isPhone) return <>{children}</>;
  return (
    <>
      {/* A div, not a button: the tile is block content, which a button may
          not hold. Its own text is the accessible name. */}
      <div
        role="button"
        tabIndex={0}
        aria-haspopup="dialog"
        data-testid={testId}
        onClick={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setOpen(true);
          }
        }}
        style={{ cursor: 'pointer', borderRadius: 14, height: '100%' }}
      >
        {children}
      </div>
      {open && (
        <AdminSheet onClose={() => setOpen(false)} title={title}>
          {sheet}
        </AdminSheet>
      )}
    </>
  );
};
