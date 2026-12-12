/**
 * The staging strip is pinned to the bottom edge of the page's scroller (router.css), so a control
 * the page holds under it is "in view" to the browser: Tab, or anything that scrolls a control into
 * view, would leave it covered, and in a short window the operator could type into a field they
 * cannot see. A pinned strip's drawn height, which grows as the strip wraps, is written on the page
 * as `--router-strip-room`, which the page's `scroll-padding-bottom` reads, so they stop above it.
 *
 * A callback ref for the strip: it follows the strip's size until React takes the strip away.
 */
export function pinnedStrip(strip: HTMLElement | null): (() => void) | undefined {
  const view = strip?.closest<HTMLElement>(".router-view");
  if (!strip || !view || typeof ResizeObserver !== "function") return undefined;
  const write = (): void => {
    const room = `${String(Math.ceil(strip.getBoundingClientRect().height))}px`;
    if (view.style.getPropertyValue("--router-strip-room") !== room)
      view.style.setProperty("--router-strip-room", room);
  };
  const sizes = new ResizeObserver(write);
  sizes.observe(strip);
  write();
  return () => {
    sizes.disconnect();
    view.style.removeProperty("--router-strip-room");
  };
}
