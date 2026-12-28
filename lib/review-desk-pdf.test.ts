import { describe, expect, it } from "vitest"
import { wrapText } from "./review-desk-pdf"

const fits = (s: string) => s.length <= 10

describe("wrapText", () => {
  it("wraps between words and keeps blank lines", () => {
    expect(wrapText("Dear Asha,\n\nthank you so much", fits)).toEqual(["Dear Asha,", "", "thank you", "so much"])
  })
  it("breaks a word too long for a line without losing any of it", () => {
    expect(wrapText("see abcdefghijklmnop ok", fits)).toEqual(["see", "abcdefghij", "klmnop ok"])
  })
})
