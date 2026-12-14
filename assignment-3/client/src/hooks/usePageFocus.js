import { useEffect } from "react";

// On a normal page load the browser already announces the page. In a single-page app a link
// click changes the screen without that, so keyboard and screen-reader users are left on the link.
// This sets the tab title and, after a navigation (not the very first load), moves focus to the page heading.
let firstPageShown = false;

export function usePageFocus(title, ready = true) {
  useEffect(() => {
    if (title) document.title = `${title} \u00b7 Study Group Finder`;
  }, [title]);

  useEffect(() => {
    if (!ready) return;
    if (firstPageShown) {
      const target = document.querySelector("main h2") ?? document.querySelector("main");
      target?.focus({ preventScroll: false });
    }
    firstPageShown = true;
  }, [ready]);
}
