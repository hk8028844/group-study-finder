import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Loads something from the API and tracks its state: "loading" the first time, "ready" or "error"
 * after that, and `refreshing` while a newer request is in flight. A new request cancels the old one,
 * so a slow reply can never overwrite a newer one.
 *
 *   const { status, data, error, refreshing, reload } = useLoad((signal) => api.listGroups(query, signal), [query]);
 */
export function useLoad(loader, deps) {
  const [state, setState] = useState({ status: "loading", data: null, error: null });
  const [refreshing, setRefreshing] = useState(false);
  const controller = useRef(null);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  const run = useCallback(async () => {
    controller.current?.abort();
    const mine = new AbortController();
    controller.current = mine;
    setRefreshing(true);
    try {
      const data = await loaderRef.current(mine.signal);
      if (controller.current !== mine) return;
      setState({ status: "ready", data, error: null });
    } catch (error) {
      if (error.name === "AbortError") return;
      if (controller.current !== mine) return;
      setState((previous) => ({ status: "error", data: previous.data, error }));
    } finally {
      if (controller.current === mine) setRefreshing(false);
    }
  }, []);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    run();
    return () => controller.current?.abort();
  }, deps);

  return { ...state, refreshing: refreshing && state.status === "ready", reload: run, setData: (data) => setState({ status: "ready", data, error: null }) };
}
