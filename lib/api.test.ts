import { describe, it, expect } from "vitest"
import { apiErrorMessage } from "./api"

// The backend's error body is { error: { code, message } }; reading
// `body.error` straight into an Error showed users "[object Object]".
describe("apiErrorMessage", () => {
  it("reads the message out of the error envelope", () => {
    expect(apiErrorMessage({ error: { code: "insufficient_credits", message: "Not enough credits" } }, "x")).toBe("Not enough credits")
  })
  it("still accepts a legacy plain-string error", () => {
    expect(apiErrorMessage({ error: "Chat budget exhausted" }, "x")).toBe("Chat budget exhausted")
  })
  it("falls back when there is no usable message", () => {
    expect(apiErrorMessage({ error: { code: "ai_unavailable" } }, "Failed")).toBe("Failed")
    expect(apiErrorMessage(null, "Failed")).toBe("Failed")
  })
})

// ── Feedback on every click: no double sends, no raw "Network Error" ──────────
import { vi, beforeEach, afterEach } from "vitest"
import axios, { AxiosError } from "axios"
import { api, ApiError, isTransient } from "./api"

describe("apiRequest", () => {
  const ok = (data: unknown) => ({ status: 200, statusText: "OK", data, headers: { "content-type": "application/json" }, config: {} as never })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let spy: any
  beforeEach(() => { spy = vi.spyOn(axios, "request") })
  afterEach(() => { spy.mockRestore(); vi.useRealTimers() })

  it("sends an identical change only once while it is in flight", async () => {
    let release!: (v: unknown) => void
    spy.mockImplementation(() => new Promise((r) => { release = r }))
    const a = api.post("/api/projects", { domain: "example.com" })
    const b = api.post("/api/projects", { domain: "example.com" })
    await vi.waitFor(() => expect(spy).toHaveBeenCalled())
    release(ok({ id: "p1" }))
    expect(await a).toEqual({ id: "p1" })
    expect(await b).toEqual({ id: "p1" })
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it("still sends different changes, and the same change again once settled", async () => {
    spy.mockResolvedValue(ok({}))
    await Promise.all([api.post("/api/x", { n: 1 }), api.post("/api/x", { n: 2 })])
    await api.post("/api/x", { n: 1 })
    expect(spy).toHaveBeenCalledTimes(3)
  })

  it("turns no answer into a readable, retryable error (and never retries a change)", async () => {
    spy.mockRejectedValue(new AxiosError("Network Error", "ERR_NETWORK"))
    const err = (await api.post("/api/x", {}).catch((e: unknown) => e)) as ApiError
    expect(err).toBeInstanceOf(ApiError)
    expect(err.message).toMatch(/Couldn't reach FreeSERP/)
    expect(isTransient(err)).toBe(true)
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it("retries a read once after a blip", async () => {
    spy.mockRejectedValueOnce(new AxiosError("Network Error", "ERR_NETWORK")).mockResolvedValueOnce(ok({ fine: true }))
    expect(await api.get("/api/x")).toEqual({ fine: true })
    expect(spy).toHaveBeenCalledTimes(2)
  })
})
