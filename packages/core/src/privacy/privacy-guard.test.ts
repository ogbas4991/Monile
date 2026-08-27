import { describe, expect, it } from "vitest";
import { luhnValid } from "./detectors.js";
import { PrivacyGuard } from "./privacy-guard.js";

describe("PrivacyGuard.redact", () => {
  const guard = new PrivacyGuard();

  it("redacts emails with correct positions", () => {
    const report = guard.redact("mail: ada@example.com.");
    expect(report.safe).toBe(false);
    expect(report.findings).toHaveLength(1);
    const f = report.findings[0]!;
    expect(f.kind).toBe("email");
    expect(f.start).toBe(6);
    expect(f.end).toBe(21);
    expect(report.text).toBe("mail: [REDACTED:EMAIL].");
  });

  it("redacts phone numbers in common formats", () => {
    const cases = [
      "+1 (555) 123-4567",
      "555.123.4567",
      "555-123-4567",
      "+234 803 123 4567",
      "5551234567",
    ];
    for (const phone of cases) {
      const report = new PrivacyGuard().redact(`call ${phone} now`);
      expect(report.findings.map((f) => f.kind), phone).toEqual(["phone"]);
      expect(report.text).not.toContain(phone);
    }
  });

  it("redacts Luhn-valid credit cards but not invalid ones", () => {
    const valid = guard.redact("card 4111 1111 1111 1111 ok");
    expect(valid.findings.map((f) => f.kind)).toEqual(["creditCard"]);

    const amex = guard.redact("amex 378282246310005");
    expect(amex.findings.map((f) => f.kind)).toEqual(["creditCard"]);

    const invalid = guard.redact("ref 4111111111111112");
    expect(invalid.findings).toHaveLength(0);
    expect(invalid.safe).toBe(true);
  });

  it("does not report a phone number inside a credit card", () => {
    const report = guard.redact("4111 1111 1111 1111");
    const kinds = report.findings.map((f) => f.kind);
    expect(kinds).toEqual(["creditCard"]);
    expect(kinds).not.toContain("phone");
  });

  it("redacts SSNs", () => {
    const report = guard.redact("ssn 123-45-6789 end");
    expect(report.findings[0]?.kind).toBe("ssn");
    expect(report.text).toBe("ssn [REDACTED:SSN] end");
  });

  it("redacts prefixed API keys, preferring apiKey over token on overlap", () => {
    // 38 chars: long enough that the generic token detector fires on the
    // same span — apiKey must win the overlap because it is more specific.
    const longKey = "sk_test_4eC39HqLyjWDarjtT1zdp7dcEX";
    const report = guard.redact(`key ${longKey}!`);
    expect(report.findings).toHaveLength(1);
    expect(report.findings[0]!.kind).toBe("apiKey");
    expect(report.text).toBe("key [REDACTED:API_KEY]!");
  });

  it("redacts long opaque tokens (JWT segments, hashes)", () => {
    const jwtSegment = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9";
    const report = guard.redact(`auth ${jwtSegment} end`);
    expect(report.findings[0]?.kind).toBe("token");
    expect(report.text).not.toContain(jwtSegment);
  });

  it("redacts IPv4 addresses but not out-of-range octets", () => {
    expect(guard.redact("host 192.168.1.1 port").findings[0]?.kind).toBe("ip");
    expect(guard.redact("host 999.999.999.999").findings).toHaveLength(0);
  });

  it("handles multiple findings across kinds in order", () => {
    const text = "ada@example.com owes on 4111111111111111, call 555-123-4567";
    const report = guard.redact(text);
    expect(report.findings.map((f) => f.kind)).toEqual([
      "email",
      "creditCard",
      "phone",
    ]);
    expect(report.text).not.toContain("ada@example.com");
    expect(report.text).not.toContain("4111111111111111");
    expect(report.text).not.toContain("555-123-4567");
  });

  it("replaces repeated occurrences of the same kind", () => {
    const report = guard.redact("a@b.co and c@d.co");
    expect(report.findings).toHaveLength(2);
    expect(report.text).toBe(
      "[REDACTED:EMAIL] and [REDACTED:EMAIL]",
    );
  });

  it("leaves clean text untouched and reports safe", () => {
    const text = "what is the best route to the office tomorrow";
    const report = guard.redact(text);
    expect(report.safe).toBe(true);
    expect(report.findings).toHaveLength(0);
    expect(report.text).toBe(text);
  });

  it("never stores the detected original value", () => {
    const report = guard.redact("ada@example.com");
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain("ada@example.com");
  });

  it("placeholders can be customised and detectors disabled", () => {
    const custom = new PrivacyGuard({
      placeholders: { email: "<EMAIL>" },
      disable: ["ip"],
    });
    const report = custom.redact("a@b.co from 10.0.0.1");
    expect(report.text).toBe("<EMAIL> from 10.0.0.1");
    expect(custom.enabledKinds).not.toContain("ip");
  });

  it("mode 'detect' reports findings without rewriting text", () => {
    const detector = new PrivacyGuard({ mode: "detect" });
    const report = detector.redact("a@b.co");
    expect(report.findings).toHaveLength(1);
    expect(report.text).toBe("a@b.co");
  });

  it("detect() is read-only", () => {
    const findings = guard.detect("a@b.co");
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ kind: "email", start: 0, end: 6 });
  });

  it("empty input is safe", () => {
    const report = guard.redact("");
    expect(report.safe).toBe(true);
  });
});

describe("luhnValid", () => {
  it("validates well-known test numbers", () => {
    expect(luhnValid("4111111111111111")).toBe(true);
    expect(luhnValid("4111 1111 1111 1111")).toBe(true);
    expect(luhnValid("378282246310005")).toBe(true);
    expect(luhnValid("4111111111111112")).toBe(false);
    expect(luhnValid("1234")).toBe(false); // too short
  });
});
