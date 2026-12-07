import type { Salary, WorkMode } from "@/types/domain";

const LAKH = 100_000;

/** Rough FX rates for converting disclosed foreign salaries into LPA for comparison only. */
const FX_TO_INR: Record<string, number> = { INR: 1, USD: 84, EUR: 90, GBP: 106, SGD: 62, AED: 23 };

export function emptySalary(raw: string | null = null): Salary {
  return { minLpa: null, maxLpa: null, currency: "INR", raw, disclosed: false };
}

/** Build a Salary from a numeric annual range in a given currency. */
export function salaryFromAnnualRange(min: number | null, max: number | null, currency: string, raw: string | null): Salary {
  const rate = FX_TO_INR[currency.toUpperCase()];
  if (!rate || (min == null && max == null)) return emptySalary(raw);
  const toLpa = (v: number | null) => (v == null ? null : Math.round(((v * rate) / LAKH) * 10) / 10);
  return { minLpa: toLpa(min), maxLpa: toLpa(max ?? min), currency: currency.toUpperCase(), raw, disclosed: true };
}

/**
 * Parse Indian-style salary strings: "12-18 LPA", "₹ 10,00,000 - 15,00,000 P.A.", "15 Lacs PA",
 * "INR 1.2M", "Not disclosed". Returns disclosed=false when nothing reliable is found.
 */
export function parseSalary(raw: string | null | undefined): Salary {
  if (!raw) return emptySalary(null);
  const text = raw.replace(/,/g, "").toLowerCase();
  if (/not disclosed|undisclosed|competitive|as per industry|best in industry/.test(text)) return emptySalary(raw);

  const nums = [...text.matchAll(/(\d+(?:\.\d+)?)\s*(k|l|lpa|lac|lacs|lakh|lakhs|cr|crore|m|mn|million)?/g)]
    .map((m) => ({ n: parseFloat(m[1]), unit: m[2] ?? "" }))
    .filter((x) => !Number.isNaN(x.n) && x.n > 0);
  if (nums.length === 0) return emptySalary(raw);

  const isUsd = /\$|usd/.test(text);
  const monthly = /per month|\/month|p\.?m\.?\b|monthly/.test(text);
  const anyLakhUnit = nums.some((x) => /^(l|lpa|lac|lacs|lakh|lakhs)$/.test(x.unit)) || /lpa|lakh|lac/.test(text);

  const toLpa = (x: { n: number; unit: string }): number | null => {
    const unit = x.unit;
    let inr: number;
    if (/^(l|lpa|lac|lacs|lakh|lakhs)$/.test(unit) || (anyLakhUnit && unit === "" && x.n < 200)) inr = x.n * LAKH;
    else if (/^(cr|crore)$/.test(unit)) inr = x.n * 100 * LAKH;
    else if (/^(m|mn|million)$/.test(unit)) inr = x.n * 1_000_000;
    else if (unit === "k") inr = x.n * 1000;
    else inr = x.n;
    if (isUsd) inr *= FX_TO_INR.USD;
    if (monthly) inr *= 12;
    const lpa = inr / LAKH;
    // Values below 1 LPA or above 500 LPA are almost certainly parse noise (years, counts, etc.)
    return lpa >= 1 && lpa <= 500 ? Math.round(lpa * 10) / 10 : null;
  };

  const values = nums.map(toLpa).filter((v): v is number => v != null);
  if (values.length === 0) return emptySalary(raw);
  return {
    minLpa: Math.min(...values.slice(0, 2)),
    maxLpa: Math.max(...values.slice(0, 2)),
    currency: isUsd ? "USD" : "INR",
    raw,
    disclosed: true,
  };
}

/** Extract "3-5 years", "5+ yrs", "minimum 4 years" etc. */
export function parseExperience(text: string | null | undefined): { minYears: number | null; maxYears: number | null; raw: string | null } | null {
  if (!text) return null;
  const t = text.toLowerCase();
  const range = t.match(/(\d{1,2})(?:\.\d)?\s*(?:-|–|to)\s*(\d{1,2})\s*\+?\s*(?:years?|yrs?)/);
  if (range) return { minYears: +range[1], maxYears: +range[2], raw: range[0] };
  const plus = t.match(/(\d{1,2})\s*\+\s*(?:years?|yrs?)/);
  if (plus) return { minYears: +plus[1], maxYears: null, raw: plus[0] };
  const min = t.match(/(?:minimum|min\.?|at least|atleast)\s*(?:of\s*)?(\d{1,2})\s*(?:years?|yrs?)/);
  if (min) return { minYears: +min[1], maxYears: null, raw: min[0] };
  const plain = t.match(/(\d{1,2})\s*(?:years?|yrs?)\s*(?:of)?\s*(?:experience|exp)/);
  if (plain) return { minYears: +plain[1], maxYears: null, raw: plain[0] };
  return null;
}

export function detectWorkMode(...texts: Array<string | null | undefined>): WorkMode {
  const t = texts.filter(Boolean).join(" ").toLowerCase();
  if (/\bhybrid\b/.test(t)) return "hybrid";
  if (/\bremote\b|work from home|\bwfh\b|anywhere/.test(t)) return "remote";
  if (/\bon-?site\b|in-office|work from office|\bwfo\b/.test(t)) return "onsite";
  return "unknown";
}

const INDIA_HINTS = [
  "india", "bengaluru", "bangalore", "mumbai", "pune", "hyderabad", "chennai", "delhi", "new delhi", "gurgaon",
  "gurugram", "noida", "kolkata", "ahmedabad", "jaipur", "kochi", "trivandrum", "indore", "chandigarh", "coimbatore",
];

export function isIndiaLocation(location: string | null | undefined): boolean {
  const t = (location ?? "").toLowerCase();
  return INDIA_HINTS.some((h) => t.includes(h));
}
