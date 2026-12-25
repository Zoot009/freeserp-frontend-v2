import { describe, expect, it } from "vitest"
import { noFormula } from "./csv"

describe("noFormula", () => {
  it("keeps text someone else wrote from running as a formula in Excel", () => {
    expect(noFormula('=HYPERLINK("http://x","click")')).toBe('\'=HYPERLINK("http://x","click")')
    expect(noFormula("+1 great")).toBe("'+1 great")
    expect(noFormula("-bad service")).toBe("'-bad service")
    expect(noFormula("@everyone")).toBe("'@everyone")
    expect(noFormula("Lovely nails = happy me")).toBe("Lovely nails = happy me")
    expect(noFormula("")).toBe("")
  })
})
