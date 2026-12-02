import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../client", () => ({
  supabase: vi.fn(),
}));

import { supabase } from "../client";
import { getOrderDb } from "../ordersDb";

const mockedSupabase = vi.mocked(supabase);

function clientFor(userId: string | null, row: unknown) {
  const eq = vi.fn();
  const chain = {
    select: vi.fn(),
    eq,
    maybeSingle: vi.fn().mockResolvedValue({ data: row, error: null }),
  };
  chain.select.mockReturnValue(chain);
  eq.mockReturnValue(chain);
  return {
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: userId ? { user: { id: userId } } : null },
      }),
    },
    from: vi.fn(() => chain),
  } as never;
}

describe("getOrderDb", () => {
  beforeEach(() => {
    mockedSupabase.mockReset();
  });

  it("returns nothing without a session", async () => {
    mockedSupabase.mockReturnValue(clientFor(null, { code: "KT-ABC123" }));
    await expect(getOrderDb("KT-ABC123")).resolves.toBeNull();
  });

  it("queries the code together with the signed-in user id", async () => {
    const client = clientFor("user-1", { code: "KT-ABC123", user_id: "user-1" });
    mockedSupabase.mockReturnValue(client);
    await expect(getOrderDb("kt-abc123")).resolves.toEqual({ code: "KT-ABC123", user_id: "user-1" });
    const from = (client as unknown as { from: ReturnType<typeof vi.fn> }).from;
    expect(from).toHaveBeenCalledWith("orders");
    const chain = from.mock.results[0].value;
    expect(chain.eq).toHaveBeenCalledWith("code", "KT-ABC123");
    expect(chain.eq).toHaveBeenCalledWith("user_id", "user-1");
  });
});
