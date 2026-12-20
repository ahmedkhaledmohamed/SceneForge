import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api } from "./api";

export function useProject(prof: string, slug: string) {
  return useQuery({
    queryKey: ["project", prof, slug],
    queryFn: () => api.project(prof, slug),
    refetchInterval: (query) =>
      query.state.data?.job?.status === "running" ? 2000 : 30_000,
    staleTime: 5000,
  });
}

export function useModels() {
  return useQuery({
    queryKey: ["models"],
    queryFn: () => api.models(),
    staleTime: 60_000,
    refetchInterval: query => {
      const now = Date.now();
      const expiries = Object.values(query.state.data ?? {})
        .map(m => (m.expires_at ?? 0) * 1000 - now).filter(ms => ms > 0);
      return Math.min(300_000, ...expiries);
    },
  });
}

export function useInvalidateProject(prof: string, slug: string) {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: ["project", prof, slug] });
}

export function useInvalidateProfileStats(prof: string) {
  const client = useQueryClient();
  return () => {
    client.invalidateQueries({ queryKey: ["stats", prof] });
    client.invalidateQueries({ queryKey: ["analytics", prof] });
  };
}

export function useProfileScope(prof: string) {
  const client = useQueryClient();
  const prevProf = useRef(prof);

  useEffect(() => {
    if (prevProf.current && prevProf.current !== prof) {
      const old = prevProf.current;
      client.removeQueries({ queryKey: ["project", old] });
      client.removeQueries({ queryKey: ["projects", old] });
      client.removeQueries({ queryKey: ["profile", old] });
      client.removeQueries({ queryKey: ["stats", old] });
      client.removeQueries({ queryKey: ["sources", old] });
      client.removeQueries({ queryKey: ["analytics", old] });
      client.removeQueries({ queryKey: ["settings", old] });
      client.removeQueries({ queryKey: ["balance", old] });
      client.removeQueries({ queryKey: ["templates", old] });
      client.removeQueries({ queryKey: ["assets", old] });
      client.removeQueries({ queryKey: ["prompts", old] });
      client.removeQueries({ queryKey: ["sequence", old] });
    }
    prevProf.current = prof;
  }, [prof, client]);
}
