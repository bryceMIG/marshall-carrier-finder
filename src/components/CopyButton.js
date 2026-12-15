"use client";

import { useState } from "react";
import { STRINGS } from "../lib/copy.mjs";

export default function CopyButton({ text }) {
  const [label, setLabel] = useState(STRINGS.copyNote);
  return (
    <button
      type="button"
      className="big"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text || "");
          setLabel(STRINGS.copied);
        } catch {
          setLabel(STRINGS.copyNote);
        }
      }}
    >
      {label}
    </button>
  );
}
