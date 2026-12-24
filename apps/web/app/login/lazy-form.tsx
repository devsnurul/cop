import { lazyPart } from "@/components/lazy-part";

/** Where Google is the only way in, the form and its checks are never needed, so they load on their own. */
export const LoginForm = lazyPart(() => import("./login-form"));
