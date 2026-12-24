'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Lock } from 'lucide-react';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { AdminButton, AdminDialog } from '@/components/admin/primitives';
import { mountainDay } from '@/components/admin/needs-you/needs-you-rules';
import {
  StaleRowError,
  type AdminArtistRow,
  type ArtistsApi,
  type SavedName,
} from './artists-api';

const COPY = ADMIN_COPY.artists.changeName;

/** The mark on a Matched row whose name a person set. */
export const NameLockedMark = () => (
  <span
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: 4,
      flex: 'none',
      fontSize: 12,
      fontWeight: 500,
      color: 'var(--fg-muted)',
    }}
  >
    <Lock size={12} aria-hidden />
    {COPY.locked}
  </span>
);

/**
 * Change an artist's display name (admin addendum 12, `change-name`,
 * `name-locked`, `save-failed`). Every save locks the name, so the name
 * repair never writes over it; Unlock hands it back and leaves the name as it
 * is. The dialog stays open after an unlock, which is a step, not the end.
 */
export const ChangeNameDialog = ({
  row,
  api,
  onSaved,
  onStale,
  onClose,
}: {
  row: Pick<AdminArtistRow, 'id' | 'name' | 'nameLockedAt'>;
  api: Pick<ArtistsApi, 'saveName' | 'unlockName'>;
  /** The name and lock the server now holds. */
  onSaved: (saved: SavedName) => void;
  /** Someone else changed the name since the row was loaded. */
  onStale: () => void;
  onClose: () => void;
}) => {
  const [value, setValue] = useState(row.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fieldId = useId();
  const fieldRef = useRef<HTMLInputElement>(null);
  // A request disables the control that sent it, which drops focus; when it
  // ends with the dialog still open, focus goes back to the field.
  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !busy) fieldRef.current?.focus();
    wasBusy.current = busy;
  }, [busy]);
  const next = value.trim();
  const locked = row.nameLockedAt !== null;
  const same = next === row.name;
  const day = row.nameLockedAt === null ? null : mountainDay(row.nameLockedAt);
  // An empty name has nothing to save; a locked, unchanged one is already so.
  const canSave = !busy && next !== '' && !(locked && same);

  const run = async (
    send: () => Promise<SavedName>,
    failed: string,
    then: () => void,
  ) => {
    setBusy(true);
    setError(null);
    try {
      onSaved(await send());
      then();
    } catch (err) {
      if (err instanceof StaleRowError) {
        onStale();
        return;
      }
      console.error('[admin artists] name not saved', row.id, err);
      setError(failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminDialog
      accent="var(--signal)"
      label={COPY.title(row.name)}
      heading={COPY.title(row.name)}
      width={460}
      dismissible={!busy}
      onDismiss={onClose}
      footer={
        <>
          <AdminButton
            type="button"
            variant="outline"
            disabled={busy}
            onClick={onClose}
          >
            {COPY.cancel}
          </AdminButton>
          <AdminButton
            type="submit"
            form={`${fieldId}-form`}
            variant="gradient"
            disabled={!canSave}
          >
            {locked ? COPY.save : same ? COPY.lock : COPY.saveAndLock}
          </AdminButton>
        </>
      }
    >
      <p
        style={{
          margin: '8px 0 0',
          fontSize: 13.5,
          color: 'var(--fg-muted)',
          lineHeight: 1.5,
        }}
      >
        {COPY.body}
      </p>
      <form
        id={`${fieldId}-form`}
        style={{ marginTop: 14 }}
        onSubmit={(event) => {
          event.preventDefault();
          if (!canSave) return;
          void run(
            () => api.saveName(row.id, next, row.name),
            COPY.saveFailed,
            onClose,
          );
        }}
      >
        <label
          htmlFor={fieldId}
          style={{
            display: 'block',
            fontSize: 12.5,
            fontWeight: 600,
            color: 'var(--fg-muted)',
            marginBottom: 6,
          }}
        >
          {COPY.field}
        </label>
        <input
          ref={fieldRef}
          id={fieldId}
          value={value}
          // The API caps a name at 200 characters.
          maxLength={200}
          disabled={busy}
          onChange={(event) => setValue(event.target.value)}
          style={{
            width: '100%',
            height: 38,
            padding: '0 12px',
            borderRadius: 10,
            border: '1px solid var(--border-strong)',
            background: 'var(--bg)',
            color: 'var(--fg)',
            fontFamily: 'inherit',
            fontSize: 13.5,
            boxSizing: 'border-box',
          }}
        />
      </form>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          marginTop: 14,
          padding: '10px 12px',
          borderRadius: 12,
          border: '1px solid var(--border)',
          background: 'var(--surface-1)',
          fontSize: 13,
          lineHeight: 1.45,
        }}
      >
        <Lock
          size={15}
          aria-hidden
          style={{
            flex: 'none',
            color: locked ? 'var(--signal)' : 'var(--fg-muted)',
          }}
        />
        <span aria-live="polite" style={{ flex: 1, minWidth: 0 }}>
          {locked ? COPY.lockedSince(day) : COPY.savingLocks}
        </span>
        {locked && (
          <AdminButton
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() =>
              void run(
                () => api.unlockName(row.id),
                COPY.unlockFailed,
                () => undefined,
              )
            }
            style={{ flex: 'none' }}
          >
            {COPY.unlock}
          </AdminButton>
        )}
      </div>
      {error && (
        <div
          role="alert"
          style={{ marginTop: 12, fontSize: 13, color: 'var(--danger)' }}
        >
          {error}
        </div>
      )}
    </AdminDialog>
  );
};
