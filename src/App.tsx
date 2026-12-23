import { useEffect, useState } from 'react';
import { useEditor } from '@/core/editor';
import { restoreLast, startAutosave } from '@/files/autosave';
import { Home } from '@/layout/Home';
import { OptionsBar } from '@/layout/OptionsBar';
import { BusyOverlay, DialogHost, Toasts } from '@/layout/Overlays';
import { Panels } from '@/layout/Panels';
import { Stage } from '@/layout/Stage';
import { ToolRail } from '@/layout/ToolRail';
import { TopBar } from '@/layout/TopBar';
import { useBackButton } from '@/layout/useBackButton';
import { useShortcuts } from '@/layout/useShortcuts';

let started: Promise<void> | null = null;
const start = () =>
  (started ??= restoreLast().then(() => {
    startAutosave();
  }));

export function App() {
  const [ready, setReady] = useState(false);
  const open = useEditor((s) => s.doc !== null);
  useEffect(() => void start().finally(() => setReady(true)), []);
  useShortcuts();
  useBackButton();
  return (
    <div
      data-ready={ready || undefined}
      className={
        open
          ? "grid h-dvh grid-cols-[76px_minmax(0,1fr)_300px] grid-rows-[52px_52px_minmax(0,1fr)] [grid-template-areas:'top_top_top'_'options_options_options'_'rail_stage_panel'] max-md:grid-cols-[minmax(0,1fr)] max-md:grid-rows-[52px_minmax(0,1fr)_52px_auto_66px] max-md:[grid-template-areas:'top'_'stage'_'options'_'panel'_'rail']"
          : "grid h-dvh grid-cols-[minmax(0,1fr)] grid-rows-[52px_minmax(0,1fr)] [grid-template-areas:'top'_'stage']"
      }
    >
      <TopBar />
      {open ? (
        <>
          <ToolRail />
          <OptionsBar />
          <Stage />
          <Panels />
        </>
      ) : (
        ready && <Home />
      )}
      <Toasts />
      <BusyOverlay />
      <DialogHost />
    </div>
  );
}
