/**
 * The one grabber every draggable bottom sheet shows (B+ addendum 14, 3c):
 * 36x4, radius 2, centred, 8px from the sheet's top edge, `--fg-muted` at 45%,
 * 70% while the sheet is being dragged. It is a picture, not a control: the
 * grab zone around it comes from `useSheetDrag` (`zoneProps`). A sheet that
 * cannot be dragged draws none.
 */

export const GRABBER_WIDTH = 36;
export const GRABBER_HEIGHT = 4;
export const GRABBER_TOP_GAP = 8;
export const GRABBER_REST_OPACITY = 0.45;
export const GRABBER_DRAG_OPACITY = 0.7;

interface SheetGrabberProps {
  /** `useSheetDrag(...).dragging`: the bar firms up while the finger is down. */
  dragging?: boolean;
  /** For a sheet that is a popover or modal from a width up (`lg:hidden`). */
  className?: string;
}

export function SheetGrabber({
  dragging = false,
  className,
}: SheetGrabberProps) {
  return (
    <div
      aria-hidden="true"
      data-sheet-grabber=""
      data-dragging={dragging ? 'true' : 'false'}
      className={className}
      style={{
        display: 'flex',
        justifyContent: 'center',
        flexShrink: 0,
        paddingTop: GRABBER_TOP_GAP,
        paddingBottom: 4,
      }}
    >
      <span
        style={{
          width: GRABBER_WIDTH,
          height: GRABBER_HEIGHT,
          borderRadius: 2,
          background: 'var(--fg-muted)',
          opacity: dragging ? GRABBER_DRAG_OPACITY : GRABBER_REST_OPACITY,
        }}
      />
    </div>
  );
}
