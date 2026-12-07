import { describe, expect, it } from "vitest";
import { detectWorkMode, parseExperience, parseSalary } from "@/utils/parsing";
import { canonicalizeUrl, normalizeText } from "@/utils/text";
import { decrypt, encrypt } from "@/utils/crypto";
import crypto from "node:crypto";

describe("salary parsing", () => {
  it.each([
    ["12-18 LPA", 12, 18],
    ["₹ 10,00,000 - 15,00,000 P.A.", 10, 15],
    ["15 Lacs PA", 15, 15],
    ["8 - 12 Lakhs", 8, 12],
    ["INR 1.2M - 1.8M", 12, 18],
  ])("%s", (raw, min, max) => {
    const s = parseSalary(raw);
    expect(s.disclosed).toBe(true);
    expect(s.minLpa).toBe(min);
    expect(s.maxLpa).toBe(max);
  });
  it("treats 'Not disclosed' as undisclosed", () => {
    expect(parseSalary("Not disclosed").disclosed).toBe(false);
    expect(parseSalary(null).disclosed).toBe(false);
  });
});

describe("experience parsing", () => {
  it.each([
    ["3-5 years of experience", 3, 5],
    ["5+ yrs", 5, null],
    ["Minimum 4 years", 4, null],
    ["2 to 6 Yrs", 2, 6],
  ])("%s", (t, min, max) => {
    expect(parseExperience(t)).toMatchObject({ minYears: min, maxYears: max });
  });
});

describe("text utils", () => {
  it("detects work mode", () => {
    expect(detectWorkMode("Hybrid - Pune")).toBe("hybrid");
    expect(detectWorkMode("Remote (India)")).toBe("remote");
    expect(detectWorkMode("Work from office")).toBe("onsite");
  });
  it("canonicalises urls", () => {
    expect(canonicalizeUrl("https://www.indeed.com/viewjob?jk=abc&from=email&utm_source=x#top")).toBe("https://indeed.com/viewjob?jk=abc");
  });
  it("normalises company names", () => {
    expect(normalizeText("Acme Technologies Pvt. Ltd.")).toBe(normalizeText("ACME"));
  });
});

describe("crypto", () => {
  it("round-trips and rejects tampering", () => {
    const key = crypto.randomBytes(32);
    const blob = encrypt(Buffer.from("secret cookies"), key);
    expect(decrypt(blob, key).toString()).toBe("secret cookies");
    blob[blob.length - 1] ^= 1;
    expect(() => decrypt(blob, key)).toThrow();
  });
});
