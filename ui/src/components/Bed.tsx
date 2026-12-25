import { useMemo, type HTMLAttributes, type ReactNode } from "react";
import { torn } from "../lib/ground";

interface Props extends HTMLAttributes<HTMLElement> {
  ground: number;
  /** Names the tear, so it never changes. Leave out for a bed that starts at the top of the page. */
  tear?: string;
  /** The same earth, further down. */
  deep?: boolean;
  children: ReactNode;
}

/** One layer of earth across the page. Beds lie on each other, and where they meet the edge is torn. */
export function Bed({ ground, tear, deep, children, className = "", ...rest }: Props) {
  const edge = useMemo(() => (tear ? torn(tear) : undefined), [tear]);
  return (
    <section {...rest} className={`bed${tear ? " bed-torn" : ""}${deep ? " bed-deep" : ""} ${className}`} data-ground={ground}>
      <div className="bed-earth" style={{ clipPath: edge }} aria-hidden="true" />
      <div className="bed-in">{children}</div>
    </section>
  );
}
