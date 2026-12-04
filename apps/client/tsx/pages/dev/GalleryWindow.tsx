import { cleanup, effect, signal, View } from "nsh";
import { Window } from "nsh/desktop";
import type { AppContentRef } from "app/native";
import { ComponentGallery } from "./ComponentGallery";

interface GallerySnapshot {
  open: boolean;
}

/** Independent component reference window; Rust retains shortcut and close routing. */
export function GalleryWindow(props: { api: () => AppContentRef | undefined }) {
  const snapshot = signal<GallerySnapshot>({ open: false });
  let lastSnapshot = "";

  effect(() => {
    let active = true;
    let loading = false;
    const refresh = async () => {
      const api = props.api();
      if (!api || loading) return;
      try {
        loading = true;
        const raw = await api.gallerySnapshot();
        if (!active || raw === lastSnapshot) return;
        lastSnapshot = raw;
        snapshot.set(JSON.parse(raw) as GallerySnapshot);
      } catch {
        // The native app can drop the bridge while the gallery closes.
      } finally {
        loading = false;
      }
    };
    void refresh();
    const interval = setInterval(() => void refresh(), 150);
    cleanup(() => {
      active = false;
      clearInterval(interval);
    });
  });

  return (
    <Each of={[snapshot().open]}>
      {() => {
        const open = snapshot().open;
        return (
          <Window
            id="ui-gallery"
            title="UI Gallery"
            open={open}
            defaultPosition="center"
            defaultSize={{ width: 1180, height: 760 }}
            onOpenChange={(event) => {
              if (!event.open) props.api()?.galleryWindowClosed();
            }}
          >
            {open ? <ComponentGallery api={props.api} /> : <View />}
          </Window>
        );
      }}
    </Each>
  );
}
