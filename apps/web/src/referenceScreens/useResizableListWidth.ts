import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from "react";

type ResizableListWidthOptions = {
  bodyClass: string;
  defaultWidth: number;
  defaultRatio?: number;
  reservedWidth: number;
  maxWidth: number;
  minWidth: number;
  storageKey: string;
};

function clampWidth(value: number, minWidth: number, maxWidth: number): number {
  return Math.min(maxWidth, Math.max(minWidth, Math.round(value)));
}

function readWidth({
  maxWidth,
  minWidth,
  storageKey
}: ResizableListWidthOptions): number | undefined {
  if (typeof window === "undefined") {
    return undefined;
  }

  try {
    const stored = window.localStorage.getItem(storageKey);
    if (stored === null) {
      return undefined;
    }
    const parsed = Number(stored);
    return Number.isFinite(parsed) ? clampWidth(parsed, minWidth, maxWidth) : undefined;
  } catch {
    return undefined;
  }
}

export function useResizableListWidth(options: ResizableListWidthOptions) {
  const { bodyClass, maxWidth, minWidth, storageKey, defaultWidth, defaultRatio, reservedWidth } =
    options;
  const [preferredWidth, setPreferredWidth] = useState(() => readWidth(options));
  const [containerWidth, setContainerWidth] = useState<number>();
  const [screen, setScreen] = useState<HTMLElement | null>(null);
  const screenRef = useRef<HTMLElement | null>(null);
  const [pointer, setPointer] = useState<{ id: number; control: HTMLButtonElement }>();
  const bindScreen = useCallback((element: HTMLElement | null) => {
    screenRef.current = element;
    setScreen(element);
  }, []);
  useLayoutEffect(() => {
    if (!screen) return;
    const measure = () => {
      const width = screen.clientWidth || screen.getBoundingClientRect().width;
      setContainerWidth(width > 0 ? width : undefined);
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(screen);
    return () => observer.disconnect();
  }, [screen]);

  const maxListWidth =
    containerWidth === undefined
      ? maxWidth
      : Math.max(minWidth, Math.min(maxWidth, Math.floor(containerWidth - reservedWidth)));
  const initialWidth =
    defaultRatio && containerWidth ? defaultRatio * containerWidth : defaultWidth;
  const listWidth = clampWidth(preferredWidth ?? initialWidth, minWidth, maxListWidth);
  const awaitingMeasurement = preferredWidth === undefined && containerWidth === undefined;
  const updateWidth = useCallback(
    (value: number) => {
      const nextWidth = clampWidth(value, minWidth, maxListWidth);
      setPreferredWidth(nextWidth);
      try {
        window.localStorage.setItem(storageKey, String(nextWidth));
      } catch {
        // Resizing still works for this visit when storage is unavailable.
      }
    },
    [maxListWidth, minWidth, storageKey]
  );

  useEffect(() => {
    if (!pointer) return;
    const { id, control } = pointer;
    if (!screen || !control.isConnected) {
      setPointer(undefined);
      return;
    }
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const move = (event: PointerEvent) => {
      if (event.pointerId === id) updateWidth(event.clientX - screen.getBoundingClientRect().left);
    };
    const stop = () => setPointer(undefined);
    const end = (event: PointerEvent) => {
      if (event.pointerId === id) stop();
    };
    document.body.classList.add(bodyClass);
    window.addEventListener("pointermove", move, options);
    window.addEventListener("pointerup", end, options);
    window.addEventListener("pointercancel", end, options);
    control.addEventListener("lostpointercapture", end, options);
    window.addEventListener("blur", stop, options);
    return () => {
      controller.abort();
      document.body.classList.remove(bodyClass);
    };
  }, [bodyClass, pointer, screen, updateWidth]);

  function onSeparatorKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
      return;
    }
    event.preventDefault();
    updateWidth(listWidth + (event.key === "ArrowLeft" ? -24 : 24));
  }

  function onSeparatorPointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    if (pointer || event.button !== 0 || event.isPrimary === false) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setPointer({ id: event.pointerId, control: event.currentTarget });
  }

  return {
    listWidth,
    maxListWidth,
    awaitingMeasurement,
    onSeparatorKeyDown,
    onSeparatorPointerDown,
    resizing: !!pointer,
    screenRef,
    bindScreen
  };
}
