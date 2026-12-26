import { useResizableListWidth } from "./useResizableListWidth.js";
import { useEffect, useState, type CSSProperties } from "react";

const launchSplitListMinWidth = 380;
const launchSplitListFallbackWidth = 480;
const launchSplitListMaxWidth = 1080;
const launchResultDetailMinWidth = 500;
const launchSplitListDefaultRatio = 0.43;
const launchSplitListWidthKey = "testhistory:launch-detail-list-width-v3";
const mobileLaunchViewport = "(max-width: 1150px)";

export function useMobileLaunchViewport(): boolean {
  const [mobile, setMobile] = useState(
    () =>
      typeof window !== "undefined" && (window.matchMedia?.(mobileLaunchViewport).matches ?? false)
  );

  useEffect(() => {
    const media = window.matchMedia?.(mobileLaunchViewport);
    if (media === undefined) return;
    const update = () => setMobile(media.matches);
    media.addEventListener("change", update);
    update();
    return () => media.removeEventListener("change", update);
  }, []);

  return mobile;
}

export function useLaunchSplitResize() {
  const split = useResizableListWidth({
    bodyClass: "launches-reference-is-resizing",
    defaultWidth: launchSplitListFallbackWidth,
    defaultRatio: launchSplitListDefaultRatio,
    minWidth: launchSplitListMinWidth,
    maxWidth: launchSplitListMaxWidth,
    reservedWidth: launchResultDetailMinWidth + 12,
    storageKey: launchSplitListWidthKey
  });
  const splitStyle = {
    "--launch-split-list-width": split.awaitingMeasurement
      ? `min(${launchSplitListDefaultRatio * 100}%, calc(100% - ${launchResultDetailMinWidth}px), ${launchSplitListMaxWidth}px)`
      : `${split.listWidth}px`
  } as CSSProperties;
  return { ...split, splitRef: split.bindScreen, splitStyle };
}

export function LaunchSplitResizer({
  label,
  resize
}: {
  label: string;
  resize: ReturnType<typeof useLaunchSplitResize>;
}) {
  return (
    <button
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemax={resize.maxListWidth}
      aria-valuemin={launchSplitListMinWidth}
      aria-valuenow={resize.listWidth}
      className="launches-reference-split-resizer"
      role="separator"
      title={label}
      type="button"
      onKeyDown={resize.onSeparatorKeyDown}
      onPointerDown={resize.onSeparatorPointerDown}
    />
  );
}
