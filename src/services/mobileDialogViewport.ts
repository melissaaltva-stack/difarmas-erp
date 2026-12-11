// Keep mobile dialogs inside the visual viewport, including the keyboard.
// The CSS is screen/mobile-only; desktop and print styles are unchanged.
// Do not counteract pinch zoom or disable browser accessibility zoom.
export function installMobileDialogViewport() {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const root = document.documentElement;
  let frame = 0;
  const update = () => {
    frame = 0;
    if (Math.abs(viewport.scale - 1) > 0.02) {
      root.style.removeProperty('--farmi-visible-height');
      root.style.removeProperty('--farmi-visible-top');
      return;
    }
    root.style.setProperty('--farmi-visible-height', Math.floor(viewport.height) + 'px');
    root.style.setProperty('--farmi-visible-top', Math.max(0, Math.round(viewport.offsetTop)) + 'px');
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(update);
  };
  update();
  viewport.addEventListener('resize', schedule, { passive: true });
  viewport.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
  window.addEventListener('orientationchange', schedule, { passive: true });
}
