"use client";

import { useState } from "react";
import { OPERATOR_LOGOS } from "@/lib/operator-logos";
import { operatorName } from "@/lib/planner";
import Icon from "./icon";

export function OperatorLogo({ operator }: { operator: string }) {
  const [failedSource, setFailedSource] = useState<string>();
  const src = OPERATOR_LOGOS[operator];
  const name = operatorName(operator);
  return <span className={`operator-mark operator-mark-${operator}`}>
    {src && failedSource !== src
      ? <img src={src} alt={name} width={64} height={46} decoding="async" onError={() => setFailedSource(src)}/>
      : <span role="img" aria-label={name} title={name}><Icon name="bolt"/></span>}
  </span>;
}
