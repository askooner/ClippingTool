"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Thumbnail that fades in once loaded (160ms) over a surface-2 plate.
 * The parent reserves the space (fixed aspect box), so nothing shifts.
 * Handles images that finished loading before hydration.
 */
export function FadeImg({
  className = "",
  ...props
}: React.ImgHTMLAttributes<HTMLImageElement>) {
  const ref = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (ref.current?.complete && ref.current.naturalWidth > 0) setLoaded(true);
  }, []);
  return (
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    <img
      ref={ref}
      {...props}
      onLoad={(e) => {
        setLoaded(true);
        props.onLoad?.(e);
      }}
      className={`bg-ce-surface-2 transition-opacity duration-[160ms] ease-out ${loaded ? "opacity-100" : "opacity-0"} ${className}`}
    />
  );
}
