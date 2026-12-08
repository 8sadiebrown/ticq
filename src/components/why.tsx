"use client";

import { useState } from "react";
import type { Why as WhyCopy } from "@/lib/engine/explain";

export function Why({ line, detail, meansForYou }: WhyCopy) {
  const [open, setOpen] = useState(false);
  return (
    <div className="why">
      <button type="button" className="why-line" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {line}
      </button>
      {open ? (
        <div className="why-more">
          {detail ? <p>{detail}</p> : null}
          {meansForYou ? <p><strong>What this means for you. </strong>{meansForYou}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
