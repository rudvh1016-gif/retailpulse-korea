'use client';

import { createContext } from 'react';

// The controls belong to the application shell. The dashboard gives them a
// place in its layout, keeping one exchange subscription and one language menu.
type Mount = (element: HTMLDivElement | null) => void;
export const GlanceSlots = createContext<{
  actions: HTMLDivElement | null;
  mountSettings: Mount;
  mountRate: Mount;
} | null>(null);
export const GlanceStage = createContext<HTMLDivElement | null>(null);
