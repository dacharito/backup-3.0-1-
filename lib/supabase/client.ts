import { createBrowserClient } from "@supabase/ssr";

const demoClient = {
  auth: {
    getUser: async () => ({ data: { user: null }, error: null }),
    signInWithOAuth: async () => ({ data: null, error: { message: "Google входът изисква Supabase настройки. Демо играта работи и без тях." } }),
    signOut: async () => ({ error: null })
  },
  from: (_table: string) => ({
    select: (_columns?: string) => ({
      eq: (_column: string, _value: unknown) => ({
        maybeSingle: async () => ({ data: null, error: null }),
        single: async () => ({ data: null, error: null }),
        limit: async (_count: number) => ({ data: null, error: null }),
        order: async (_column: string, _options?: unknown) => ({ data: [], error: null })
      }),
      limit: async (_count: number) => ({ data: null, error: null }),
      order: async (_column: string, _options?: unknown) => ({ data: [], error: null })
    }),
    insert: async (_value: unknown) => ({ data: null, error: { message: "Добавянето изисква Supabase настройки." } }),
    update: (_value: unknown) => ({ eq: async (_column: string, _id: unknown) => ({ data: null, error: { message: "Административните функции изискват Supabase настройки." } }) })
  }),
  rpc: async (_name: string, _args?: unknown) => ({ data: null, error: { message: "Тази функция изисква Supabase настройки." } })
};

export function createClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key || url.includes("YOUR_PROJECT")) return demoClient as any;
  return createBrowserClient(url, key);
}
