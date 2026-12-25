import { extractCommands } from "./kb-commands.js";
import {
  MAX_RESULTS,
  buildSearchRequest,
  formatResultCount,
  renderSearchResults,
  resolveTagOption
} from "./kb-search.js";

(() => {
  const body = document.body;
  const sidebar = document.querySelector("#site-sidebar");
  const sidebarToggle = document.querySelector("[data-sidebar-toggle]");
  const behindSidebar = document.querySelectorAll(".skip-link, .main-column");
  const mobileSidebarQuery = window.matchMedia("(max-width: 940px)");
  const dialog = document.querySelector("[data-search-dialog]");
  const searchOpeners = document.querySelectorAll("[data-search-open]");
  const searchInput = document.querySelector("[data-search-input]");
  const searchStatus = document.querySelector("[data-search-status]");
  const searchResults = document.querySelector("[data-search-results]");
  const searchSection = document.querySelector("[data-search-section]");
  const searchTag = document.querySelector("[data-search-tag]");
  let pagefind = null;
  let pagefindRetries = 0;
  let searchController = null;
  let searchTimer = null;
  let activeResultIndex = -1;
  let lastFocusedElement = null;

  const syncSidebarAccessibility = (isOpen = body.classList.contains("sidebar-open")) => {
    if (!sidebar) return;

    if (!mobileSidebarQuery.matches) {
      sidebar.removeAttribute("aria-hidden");
      sidebar.removeAttribute("inert");
      return;
    }

    sidebar.setAttribute("aria-hidden", String(!isOpen));
    if (isOpen) sidebar.removeAttribute("inert");
    else sidebar.setAttribute("inert", "");
  };

  const setSidebarOpen = (isOpen) => {
    body.classList.toggle("sidebar-open", isOpen);
    sidebarToggle?.setAttribute("aria-expanded", String(isOpen));
    behindSidebar.forEach((element) => element.toggleAttribute("inert", isOpen));
    syncSidebarAccessibility(isOpen);
  };

  const closeSidebar = () => {
    setSidebarOpen(false);
    sidebarToggle?.focus();
  };

  // Show the entry of this page in the middle of the menu. Only the menu scrolls:
  // scrollIntoView could scroll the page as well.
  const currentEntry = sidebar?.querySelector("[aria-current]");
  const showCurrentEntry = () => {
    if (!currentEntry) return;
    const entry = currentEntry.getBoundingClientRect();
    const menu = sidebar.getBoundingClientRect();
    sidebar.scrollTop += entry.top + entry.height / 2 - (menu.top + menu.height / 2);
  };

  sidebarToggle?.addEventListener("click", () => {
    if (body.classList.contains("sidebar-open")) {
      closeSidebar();
      return;
    }
    setSidebarOpen(true);
    // Focus starts at the entry of this page, so Tab goes on from there.
    showCurrentEntry();
    currentEntry?.focus({ preventScroll: true });
    // Without an entry, or when the reader closed the group it is in, start at the top.
    if (document.activeElement !== currentEntry) sidebar?.querySelector("a")?.focus();
  });

  showCurrentEntry();
  syncSidebarAccessibility();
  mobileSidebarQuery.addEventListener?.("change", () => setSidebarOpen(false));

  document.addEventListener("click", (event) => {
    if (!body.classList.contains("sidebar-open")) return;
    if (event.target.closest("#site-sidebar, [data-sidebar-toggle], [data-search-dialog]")) return;
    closeSidebar();
  });

  // Runs before the dialog handles the key, so Escape in a search that was opened
  // from the menu closes only the search.
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape" && body.classList.contains("sidebar-open") && !dialog?.open) closeSidebar();
    },
    true
  );

  // Only a code block or table that scrolls is a tab stop, so the arrow keys can
  // scroll it. Tables start as a tab stop, for readers without this script.
  const scrollObserver = new ResizeObserver((entries) => {
    const scrolls = entries.map(({ target }) => target.scrollWidth > target.clientWidth);
    entries.forEach(({ target }, index) => {
      if (scrolls[index]) target.setAttribute("tabindex", "0");
      else target.removeAttribute("tabindex");
    });
  });

  const createCopyButton = (label, subject, text) => {
    const button = document.createElement("button");
    const reset = () => {
      button.textContent = label;
      button.setAttribute("aria-label", `Copy ${subject} to clipboard`);
    };
    button.className = "copy-code";
    button.type = "button";
    reset();
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(text);
        button.textContent = "copied";
        button.setAttribute("aria-label", `Copied ${subject} to clipboard`);
      } catch {
        button.textContent = "copy failed";
        button.setAttribute("aria-label", "Copy failed");
      }
      setTimeout(reset, 1200);
    });
    return button;
  };

  document.querySelectorAll("pre, .table-scroll").forEach((element) => scrollObserver.observe(element));

  document.querySelectorAll("pre").forEach((block) => {
    const code = block.querySelector("code");
    if (!code) return;

    // Without the final newline a pasted command waits for Enter.
    const text = code.textContent.replace(/\n$/, "");
    const commands = extractCommands(text);
    const buttons = document.createElement("div");
    buttons.className = "copy-buttons";
    buttons.append(createCopyButton("copy", "code", text));
    if (commands) buttons.append(createCopyButton("copy command", "command", commands));

    // The buttons sit next to the block instead of in it, so they do not scroll along.
    const container = document.createElement("div");
    container.className = "code-block";
    block.replaceWith(container);
    container.append(block, buttons);
  });

  const openSearch = () => {
    if (!dialog || dialog.open) return;
    lastFocusedElement = document.activeElement;
    const params = new URLSearchParams(window.location.search);
    if (searchInput && params.has("q")) searchInput.value = params.get("q") ?? "";
    if (searchSection && params.has("section")) searchSection.value = params.get("section") ?? "";
    if (searchTag && params.has("tag")) {
      const options = [...searchTag.options].map((option) => ({ value: option.value, slug: option.dataset.slug }));
      searchTag.value = resolveTagOption(options, params.get("tag"));
    }
    dialog.showModal();
    // Rewrite the URL to the applied values, so a tag slug becomes its label and
    // an unknown filter value is dropped rather than left in the address.
    syncSearchUrl();
    searchInput?.focus();
    const request = currentSearchRequest();
    if (request || !pagefind) runSearch(request);
  };

  searchOpeners.forEach((button) => button.addEventListener("click", openSearch));

  // The dialog only closes when it is dismissed. Following a result leaves it
  // open, so the page that is left keeps the search in its history entry.
  dialog?.addEventListener("close", () => {
    syncSearchUrl();
    lastFocusedElement?.focus?.();
    lastFocusedElement = null;
    clearSearch();
  });

  const counters = document.querySelectorAll("[data-count]");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const animateCounter = (counter, index = 0) => {
    const target = Number(counter.dataset.count ?? counter.textContent);
    if (!Number.isFinite(target)) return;
    if (counter.dataset.counted === "true") return;
    counter.dataset.counted = "true";

    if (reduceMotion) {
      counter.textContent = target.toLocaleString();
      return;
    }

    const duration = 900 + Math.min(target, 600) * 0.7;
    const delay = index * 90;
    const startTime = performance.now() + delay;
    counter.textContent = "0";
    counter.classList.add("is-counting");

    const tick = (now) => {
      const elapsed = Math.max(0, now - startTime);
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      const value = Math.round(target * eased);
      counter.textContent = value.toLocaleString();

      if (progress < 1) {
        requestAnimationFrame(tick);
        return;
      }

      counter.classList.remove("is-counting");
      counter.classList.add("is-counted");
    };

    requestAnimationFrame(tick);
  };

  if (counters.length) {
    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            const index = [...counters].indexOf(entry.target);
            animateCounter(entry.target, index);
            observer.unobserve(entry.target);
          });
        },
        { threshold: 0.45 }
      );

      counters.forEach((counter) => observer.observe(counter));
    } else {
      counters.forEach(animateCounter);
    }
  }

  document.addEventListener("keydown", (event) => {
    if (event.key === "/" && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const active = document.activeElement;
      if (active?.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(active?.tagName)) return;
      event.preventDefault();
      // Inside the open dialog, only move focus back to the query so the opener stays the focus return target.
      if (dialog?.open) searchInput?.focus();
      else openSearch();
    }
  });

  searchInput?.addEventListener("input", () => {
    if (!searchResults) return;
    const request = currentSearchRequest();
    syncSearchUrl();
    clearSearch(request ? "searching" : "");
    if (request) searchTimer = setTimeout(() => runSearch(request), 180);
  });

  [searchSection, searchTag].forEach((filter) => {
    filter?.addEventListener("change", () => {
      if (!searchResults) return;
      syncSearchUrl();
      const request = currentSearchRequest();
      if (request) runSearch(request);
      else clearSearch();
    });
  });

  const initialSearchParams = new URLSearchParams(window.location.search);
  if (initialSearchParams.has("q") || initialSearchParams.has("section") || initialSearchParams.has("tag")) {
    openSearch();
  }

  const handleResultKeys = (event) => {
    // An input method uses the same keys to compose text.
    if (event.isComposing) return;

    if (event.key === "Escape") {
      dialog?.close();
      return;
    }

    const resultLinks = [...searchResults.querySelectorAll("a")];
    if (!resultLinks.length) return;

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      searchInput.focus();
      const index = activeResultIndex + (event.key === "ArrowDown" ? 1 : -1);
      setActiveResult(Math.min(Math.max(index, 0), resultLinks.length - 1));
      resultLinks[activeResultIndex].scrollIntoView({ block: "nearest" });
    }

    // Without an arrow key first, Enter opens the first result. On a focused
    // result it follows the link by itself.
    if (event.key === "Enter" && event.target === searchInput) {
      event.preventDefault();
      resultLinks[Math.max(activeResultIndex, 0)].click();
    }
  };

  // Focus stays in the input while the arrow keys move the active result. The
  // results are links that Tab still reaches: a focused result becomes the
  // active one, and an arrow key goes back to the input.
  searchInput?.addEventListener("keydown", handleResultKeys);
  searchResults?.addEventListener("keydown", handleResultKeys);
  searchResults?.addEventListener("focusin", (event) => {
    setActiveResult([...searchResults.querySelectorAll("a")].indexOf(event.target));
  });

  async function loadPagefind() {
    if (pagefind) return pagefind;
    try {
      pagefind = await import(`/pagefind/pagefind.js${pagefindRetries ? `?retry=${pagefindRetries}` : ""}`);
    } catch (error) {
      // Some browsers remember a failed import, so the next attempt needs a new URL.
      pagefindRetries += 1;
      throw error;
    }
    return pagefind;
  }

  function currentSearchRequest() {
    return buildSearchRequest({
      query: searchInput?.value,
      section: searchSection?.value,
      tag: searchTag?.value
    });
  }

  function clearSearch(status = "") {
    // Drop any search still waiting or in flight so it cannot repaint the cleared results.
    clearTimeout(searchTimer);
    searchController?.abort();
    searchController = null;
    showResults(status);
    searchResults.setAttribute("aria-busy", "false");
  }

  // The status line is the only live region, so a screen reader announces the
  // number of results instead of every result, and an unchanged status only once.
  function showResults(status, html = "") {
    if (searchStatus.textContent !== status) searchStatus.textContent = status;
    searchResults.innerHTML = html;
    searchResults.hidden = !html;
    searchInput.setAttribute("aria-expanded", String(Boolean(html)));
    setActiveResult(-1);
  }

  // Without a request this only loads Pagefind, so the first query is quicker.
  async function runSearch(request) {
    clearSearch(pagefind ? "searching" : "loading index");
    const controller = new AbortController();
    searchController = controller;
    searchResults.setAttribute("aria-busy", "true");

    try {
      const index = await loadPagefind();
      if (controller.signal.aborted) return;
      if (!request) {
        showResults("");
        return;
      }

      // A null term with filters is a filter-only search that lists every matching page.
      const search = await index.search(request.term, request.options);
      if (controller.signal.aborted) return;

      const results = await Promise.all(search.results.slice(0, MAX_RESULTS).map((result) => result.data()));
      if (controller.signal.aborted) return;

      showResults(formatResultCount(results.length, search.results.length), renderSearchResults(results));
    } catch {
      if (controller.signal.aborted) return;
      // Pagefind keeps the state of a failed index load; drop it so the next search starts over.
      pagefind?.destroy();
      showResults("search unavailable");
    } finally {
      if (!controller.signal.aborted) searchResults.setAttribute("aria-busy", "false");
    }
  }

  // Writes the search to the URL while the dialog is open and removes it otherwise.
  function syncSearchUrl() {
    const url = new URL(window.location.href);
    const values = {
      q: (dialog.open && searchInput?.value.trim()) || "",
      section: (dialog.open && searchSection?.value) || "",
      tag: (dialog.open && searchTag?.value) || ""
    };

    Object.entries(values).forEach(([key, value]) => {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    });
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
  }

  function setActiveResult(activeIndex) {
    activeResultIndex = activeIndex;
    searchInput.removeAttribute("aria-activedescendant");
    searchResults.querySelectorAll("a").forEach((link, index) => {
      const active = index === activeIndex;
      link.classList.toggle("is-active", active);
      link.setAttribute("aria-selected", String(active));
      if (active) searchInput.setAttribute("aria-activedescendant", link.id);
    });
  }
})();
