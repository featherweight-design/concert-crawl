import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchRunningCrawl, stopCrawl, type RunningCrawl } from './batch-data';

/** How often the banner is read again while a Crawl all runs. */
export const RUNNING_POLL_MS = 10_000;

type GetToken = () => Promise<string | null>;

/**
 * The Crawl all under way, read on mount and then every ten seconds until it
 * ends. `onChange` runs when it moves on a venue or ends, so the list under
 * the banner keeps up. A read that fails keeps the last one and tries again.
 */
export const useRunningCrawl = (getToken: GetToken, onChange: () => void) => {
  const [crawl, setCrawl] = useState<RunningCrawl | null>(null);
  const [stopping, setStopping] = useState(false);
  const [stopFailed, setStopFailed] = useState(false);
  const tokenRef = useRef(getToken);
  const changeRef = useRef(onChange);
  useEffect(() => {
    tokenRef.current = getToken;
    changeRef.current = onChange;
  });
  // What the last read said, to tell a change from a repeat.
  const seen = useRef<string | null>(null);
  const live = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Only the newest read may write: a poll already out when Stop is pressed
  // would otherwise put the crawl back as it was.
  const newest = useRef(0);

  const read = useCallback(async () => {
    const mine = ++newest.current;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    // A read that fails tries again too, the first one included.
    let again = true;
    try {
      const next = await fetchRunningCrawl(() => tokenRef.current());
      if (!live.current || mine !== newest.current) return;
      const now =
        next === null ? null : `${next.key}:${next.done}:${next.skipped}`;
      if (seen.current !== null && now !== seen.current) changeRef.current();
      seen.current = now;
      setCrawl(next);
      again = next !== null;
    } catch (err: unknown) {
      // The banner is an extra: the list under it doesn't depend on it.
      console.warn('[admin crawl runs] running crawl not read', err);
      if (!live.current || mine !== newest.current) return;
    }
    if (again) timer.current = setTimeout(() => void read(), RUNNING_POLL_MS);
  }, []);

  useEffect(() => {
    live.current = true;
    void read();
    return () => {
      live.current = false;
      if (timer.current !== null) clearTimeout(timer.current);
    };
  }, [read]);

  const stop = async () => {
    if (crawl === null || stopping) return;
    setStopping(true);
    setStopFailed(false);
    try {
      await stopCrawl(() => tokenRef.current(), crawl.key);
    } catch (err: unknown) {
      console.error('[admin crawl runs] stop failed', err);
      if (live.current) setStopFailed(true);
    }
    // Read again either way: a stop refused because nothing was waiting is a
    // crawl on its last venue, and the banner then says so by itself.
    await read();
    if (live.current) setStopping(false);
  };

  return {
    crawl,
    stopping,
    stopFailed: stopFailed && (crawl?.waiting ?? 0) > 0,
    stop,
    refresh: read,
  };
};
