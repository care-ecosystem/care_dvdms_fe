import { useCallback } from "react";
import { useRouter } from "@tanstack/react-router";

type NavigateOptions = { replace?: boolean };

// Host router (shared singleton). Plugin code does not know the core route
// tree, so navigation goes by href.
export function useNavigate() {
  const router = useRouter();
  return useCallback(
    (href: string, { replace }: NavigateOptions = {}) =>
      router.navigate({ href, replace }),
    [router],
  );
}

export function useGoBack() {
  const router = useRouter();
  const navigate = useNavigate();
  return useCallback(
    (fallback?: string) => {
      if (!fallback || router.history.canGoBack()) {
        router.history.back();
        return;
      }
      navigate(fallback, { replace: true });
    },
    [router, navigate],
  );
}
