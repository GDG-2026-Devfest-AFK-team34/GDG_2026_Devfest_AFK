"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** 조회 상태: 로딩·오류·데이터를 구분한다. 오류를 성공 데이터로 바꾸지 않는다. */
export function useResource<T>(load: (() => Promise<T>) | null, deps: unknown[], pollMs?: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });

  const refresh = useCallback(async () => {
    if (!loadRef.current) return;
    try {
      const v = await loadRef.current();
      setData(v);
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRef.current = load;
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    if (!pollMs) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, pollMs);
    return () => clearInterval(t);
  }, [pollMs, refresh]);

  return { data, error, loading, refresh, setData };
}

/** 진행 중 경과 시간(초) */
export function useElapsed(running: boolean): number {
  const [tick, setTick] = useState<{ start: number; now: number } | null>(null);
  useEffect(() => {
    if (!running) return;
    const start = Date.now();
    const t = setInterval(() => setTick({ start, now: Date.now() }), 250);
    return () => {
      clearInterval(t);
      setTick(null);
    };
  }, [running]);
  return running && tick ? Math.floor((tick.now - tick.start) / 1000) : 0;
}
