/**
 * steady.js
 * memo() for a component that takes inline callbacks. A new arrow function on
 * every render defeats memo, so function props are swapped for stable ones that
 * always call the latest version. The parent can re-render as often as it likes;
 * the child redraws only when its data changes.
 */
import React, { memo, useRef } from "react";

export default function steady(Component) {
  const Memo = memo(Component);
  return function Steady(props) {
    const latest = useRef(props);
    latest.current = props;
    const calls = useRef({}).current;
    const out = {};
    for (const k in props) {
      out[k] = typeof props[k] === "function" ? (calls[k] ??= (...a) => latest.current[k]?.(...a)) : props[k];
    }
    return <Memo {...out} />;
  };
}
