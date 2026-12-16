'use client';
import {Children, useEffect, useRef, type ReactNode} from 'react';
import {revealComparison} from '../lib/reveal-comparison.mjs';

export function ComparisonCards({children, similar=false, enabled=true}: {children:ReactNode;similar?:boolean;enabled?:boolean}) {
  const root=useRef<HTMLOListElement>(null);
  const seen=useRef(new Set<number>());
  const count=Children.toArray(children).length;
  useEffect(()=>{
    if (enabled && root.current) return revealComparison(root.current, ':scope > li', seen.current);
  }, [enabled,count]);
  if(!enabled)return <ol className="prep-facts" data-testid="similar-days">{children}</ol>;
  if(!count)return null;
  return <ol ref={root} className={similar?'kt-compare-grid kt-similar prep-facts':'kt-compare-grid kt-weekday'}
    data-testid={similar?'similar-days':undefined}>{children}</ol>;
}
