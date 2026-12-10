import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../client", () => ({
  supabase: vi.fn(),
}));
vi.mock("../throttle", () => ({
  NETWORK_TIMEOUT_MS: 15000,
  throttle: () => true,
  withTimeout: (p: Promise<unknown>) => p,
}));

import { supabase } from "../client";
import { signInDb, signUpDb } from "../authDb";

const mockedSupabase = vi.mocked(supabase);

/** Thenable chain: resolves {data,error:null} for selects and writes alike. */
function chain(result: { data: unknown }) {
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "upsert", "insert"]) {
    c[m] = vi.fn().mockReturnValue(c);
  }
  c.single = vi.fn().mockResolvedValue({ data: result.data, error: null });
  (c as { then: unknown }).then = (
    Promise.resolve({ data: result.data, error: null }) as Promise<unknown> as { then: unknown }
  ).then.bind(Promise.resolve({ data: result.data, error: null }));
  return c;
}

function clientFor() {
  const signInWithPassword = vi.fn().mockResolvedValue({
    data: { user: { id: "u1" } },
    error: null,
  });
  const signUp = vi.fn().mockResolvedValue({
    data: { user: { id: "u1" } },
    error: null,
  });
  return {
    auth: {
      signInWithPassword,
      signUp,
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
    },
    from: vi.fn((table: string) => {
      if (table === "profiles") {
        return chain({
          data: { id: "u1", email: "s@e.c", name: "Student", phone: "0123", role: "student", banned: false },
        });
      }
      return chain({ data: [] });
    }),
    _signInWithPassword: signInWithPassword,
    _signUp: signUp,
  } as never;
}

describe("authDb captcha token", () => {
  beforeEach(() => {
    mockedSupabase.mockReset();
  });

  it("passes the Turnstile token to sign-in when provided", async () => {
    const client = clientFor() as unknown as {
      _signInWithPassword: ReturnType<typeof vi.fn>;
    };
    mockedSupabase.mockReturnValue(client as never);
    await signInDb("s@e.c", "pw", "tok-1");
    expect(client._signInWithPassword).toHaveBeenCalledWith({
      email: "s@e.c",
      password: "pw",
      options: { captchaToken: "tok-1" },
    });
  });

  it("omits options entirely when no token (legacy/dev path)", async () => {
    const client = clientFor() as unknown as {
      _signInWithPassword: ReturnType<typeof vi.fn>;
    };
    mockedSupabase.mockReturnValue(client as never);
    await signInDb("s@e.c", "pw");
    expect(client._signInWithPassword).toHaveBeenCalledWith({
      email: "s@e.c",
      password: "pw",
    });
  });

  it("passes the Turnstile token to sign-up when provided", async () => {
    const client = clientFor() as unknown as {
      _signUp: ReturnType<typeof vi.fn>;
    };
    mockedSupabase.mockReturnValue(client as never);
    await signUpDb(
      { email: "s@e.c", password: "pw", name: "S", phone: "0123", track: "courses" },
      "tok-2",
    );
    expect(client._signUp).toHaveBeenCalledWith({
      email: "s@e.c",
      password: "pw",
      options: { captchaToken: "tok-2" },
    });
  });
});
