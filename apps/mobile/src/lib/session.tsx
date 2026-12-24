import { doneSchema, meSchema, type Me } from "@cop/contracts";
import { QueryClient, QueryClientProvider, focusManager, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import * as WebBrowser from "expo-web-browser";
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState, Platform } from "react-native";
import type { ZodType, z } from "zod";
import { APP_VERSION, ORIGIN } from "../env";
import { InCheck, OverSheets } from "../ui/over-sheet";
import { StepUpSheet, type StepUpRequest } from "../ui/step-up";
import { ApiFailure, codeOf, createApi, retry, type Api, type Method } from "./api";
import { signIn, toBase64url, type Phone } from "./sign-in";

const TOKEN = "session";
export const LAST_ORGANIZATION = "organization";

const phone: Phone = {
  origin: ORIGIN,
  userAgent: `JointVenture/${APP_VERSION} ${Platform.OS === "ios" ? "iPhone" : "Android"}`,
  random: () => toBase64url(btoa(String.fromCharCode(...Crypto.getRandomBytes(32)))),
  challenge: async (verifier) => toBase64url(await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, { encoding: Crypto.CryptoEncoding.BASE64 })),
  browse: async (url, redirect) => {
    const result = await WebBrowser.openAuthSessionAsync(url, redirect);
    return result.type === "success" ? result.url : null;
  },
};

type Session = {
  state: "loading" | "out" | "in";
  /** The sign-in ended by itself, so the welcome page says why. */
  ended: boolean;
  api: Api;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
};
const SessionContext = createContext<Session | null>(null);
export function useSession() {
  const session = use(SessionContext);
  if (!session) throw new Error("Use this inside SessionProvider");
  return session;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [queries] = useState(() => new QueryClient({ defaultOptions: { queries: { retry, staleTime: 30_000, networkMode: "always" } } }));
  const token = useRef<string | null>(null);
  const replaced = useRef<string | null>(null);
  const [state, setState] = useState<Session["state"]>("loading");
  const [ended, setEnded] = useState(false);
  const [asked, setAsked] = useState<StepUpRequest | null>(null);
  const waiting = useRef<StepUpRequest | null>(null);

  const ask = useCallback((request: StepUpRequest | null) => {
    waiting.current = request;
    setAsked(request);
  }, []);

  /** Nothing of this person stays on the phone, except the choice of light or dark. */
  const leave = useCallback(async (byItself: boolean) => {
    token.current = null;
    replaced.current = null;
    waiting.current?.reject(new ApiFailure("SIGNED_OUT", "You are signed out."));
    ask(null);
    queries.clear();
    setEnded(byItself);
    setState("out");
    await Promise.all([SecureStore.deleteItemAsync(TOKEN), SecureStore.deleteItemAsync(LAST_ORGANIZATION)]);
  }, [ask, queries]);

  const api = useMemo(
    () =>
      createApi({
        origin: ORIGIN,
        fetch: (input, init) => fetch(input, init),
        newKey: () => Crypto.randomUUID(),
        getToken: () => token.current,
        isReplaced: (old) => old === replaced.current,
        onRefused: () => void leave(true),
        confirm: (check) => new Promise<void>((resolve, reject) => ask({ check, resolve, reject })),
      }),
    [ask, leave],
  );

  const save = useCallback(async (value: string) => {
    // Not copied to a new phone with a backup.
    await SecureStore.setItemAsync(TOKEN, value, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
    token.current = value;
  }, []);

  useEffect(() => {
    void SecureStore.getItemAsync(TOKEN)
      // A key that can't be read any more, such as after a restore, only means signing in again.
      .catch(() => null)
      .then((saved) => {
        token.current = saved;
        setState(saved ? "in" : "out");
      });
    const change = AppState.addEventListener("change", (now) => focusManager.setFocused(now === "active"));
    return () => change.remove();
  }, []);

  const start = useCallback(async () => {
    const value = await signIn(api, phone);
    if (value === null) return;
    api.forget();
    await save(value);
    setEnded(false);
    setState("in");
  }, [api, save]);

  const signOut = useCallback(async () => {
    const old = token.current;
    // Out on this phone at once, also without a connection. The session itself then ends after 7 days at most.
    await leave(false);
    if (old) await api.direct("POST", "/auth/logout", doneSchema, { token: old }).catch(() => undefined);
  }, [api, leave]);

  const loadMe = useCallback(() => queries.fetchQuery({ queryKey: ["me"], queryFn: () => api.call("GET", "/users/me", meSchema) }), [api, queries]);

  /** For someone without 2FA. The new session must belong to the same person, and replaces the old one. */
  const signInAgain = useCallback(async () => {
    const old = token.current;
    const me = await loadMe();
    const value = await signIn(api, phone, true);
    if (value === null || old === null) throw new ApiFailure("CLOSED", "You closed the browser before it finished, so nothing was changed.");
    const now = await api.direct("GET", "/users/me", meSchema, { token: value });
    if (now.id !== me.id) {
      await api.direct("POST", "/auth/logout", doneSchema, { token: value }).catch(() => undefined);
      throw new ApiFailure("OTHER_PERSON", `That was another account. Sign in as ${me.email} to continue.`);
    }
    replaced.current = old;
    await save(value);
    await api.direct("POST", "/auth/logout", doneSchema, { token: old }).catch(() => undefined);
  }, [api, loadMe, save]);

  const value = useMemo(() => ({ state, ended, api, signIn: start, signOut }), [state, ended, api, start, signOut]);
  return (
    <QueryClientProvider client={queries}>
      <SessionContext value={value}>
        <OverSheets
          over={asked && (
            <InCheck value>
              <StepUpSheet
                request={asked}
                usesCode={async () => asked.check === "MFA_REQUIRED" || (await loadMe()).mfaEnabled}
                sendCode={(code) => api.direct("POST", "/auth/mfa/verify", doneSchema, { token: token.current }, { code })}
                signInAgain={signInAgain}
                close={() => ask(null)}
              />
            </InCheck>
          )}
        >
          {children}
        </OverSheets>
      </SessionContext>
    </QueryClientProvider>
  );
}

export const useMe = () => {
  const { api } = useSession();
  return useQuery<Me>({ queryKey: ["me"], queryFn: () => api.call("GET", "/users/me", meSchema) });
};

export function useApiQuery<T extends ZodType>(path: string, schema: T, enabled = true) {
  const { api } = useSession();
  return useQuery<z.output<T>>({ queryKey: ["api", path], queryFn: () => api.call("GET", path, schema), enabled });
}

/** After one of these, what is on screen is not true any more. */
const OUTDATED = ["ALREADY_DECIDED", "CHANGED", "EVENT_CHANGED", "NOT_FOUND"];

/** Runs a change, then loads again what is on screen. */
export function useChange() {
  const { api } = useSession();
  const queries = useQueryClient();
  return async <T extends ZodType>(method: Method, path: string, schema: T, body?: unknown): Promise<z.output<T>> => {
    try {
      const result = await api.call(method, path, schema, body);
      void queries.invalidateQueries();
      return result;
    } catch (error) {
      if (OUTDATED.includes(codeOf(error) ?? "")) void queries.invalidateQueries();
      throw error;
    }
  };
}
