'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@clerk/nextjs';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { ApproveCard } from '../../ApproveCard';
import { eventsListApi } from './events-api';

const COPY = ADMIN_COPY.eventsList.approve;

/** "Approve every show report myself", over the Upcoming list. */
export const ApproveReports = () => {
  const { getToken } = useAuth();
  const api = useMemo(() => eventsListApi(getToken), [getToken]);
  const [on, setOn] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);
  const saving = useRef(false);

  useEffect(() => {
    // The toggle is a convenience: a failed read hides it, not the page.
    api.approveReports().then(setOn, () => setOn(null));
  }, [api]);

  const onToggle = async () => {
    // One save at a time: a second click mid-request would race the rollback.
    if (on === null || saving.current) return;
    saving.current = true;
    setFailed(false);
    setOn(!on);
    try {
      await api.setApproveReports(!on);
    } catch {
      setOn(on);
      setFailed(true);
    } finally {
      saving.current = false;
    }
  };

  if (on === null) return null;
  return (
    <>
      <ApproveCard
        label={COPY.label}
        helper={COPY.helper}
        on={on}
        onToggle={() => void onToggle()}
      />
      {failed && (
        <div role="status" style={{ fontSize: 13, color: 'var(--fg-muted)' }}>
          {COPY.saveFailed}
        </div>
      )}
    </>
  );
};
