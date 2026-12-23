'use client';

import React from 'react';
import { AIAnalystV2Widget } from './AIAnalystV2Widget';

export function AIAnalystWidget({ defaultOpen = false }: { defaultOpen?: boolean }) {
  return <AIAnalystV2Widget defaultOpen={defaultOpen} />;
}
