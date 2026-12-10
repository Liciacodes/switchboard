import { describe, expect, it } from "vitest";
import { normalizePem, postgresConnection } from "../src/db/prisma.js";
import { migrationUrl } from "../scripts/deploy-start.js";

const PEM = "-----BEGIN CERTIFICATE-----\nMIIBfake\n-----END CERTIFICATE-----\n";
const SUPABASE = "postgresql://postgres.abc:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=require";

describe("postgresConnection", () => {
  it("uses the URL as it is without a CA certificate", () => {
    expect(postgresConnection(SUPABASE)).toEqual({ connectionString: SUPABASE });
    expect(postgresConnection(SUPABASE, "  ")).toEqual({ connectionString: SUPABASE });
  });

  it("with a CA: verifies against it, and drops the URL's TLS settings so they can't override it", () => {
    const config = postgresConnection(`${SUPABASE}&sslrootcert=/x.crt&uselibpqcompat=true&application_name=sb`, PEM);
    expect(config.ssl).toEqual({ ca: PEM, rejectUnauthorized: true });
    const url = new URL(config.connectionString!);
    expect([...url.searchParams.keys()]).toEqual(["application_name"]);
    expect(url.hostname).toBe("aws-0-eu-west-1.pooler.supabase.com");
    expect(url.username).toBe("postgres.abc");
    expect(url.password).toBe("pw");
  });
});

describe("normalizePem", () => {
  it("accepts real line breaks, \\n escapes and Windows line endings", () => {
    expect(normalizePem(PEM)).toBe(PEM);
    expect(normalizePem(PEM.replace(/\n/g, "\\n"))).toBe(PEM);
    expect(normalizePem(PEM.replace(/\n/g, "\r\n"))).toBe(PEM);
    expect(normalizePem(`  ${PEM}  `)).toBe(PEM);
  });

  it("treats empty as none", () => {
    expect(normalizePem("")).toBeUndefined();
    expect(normalizePem(" \n ")).toBeUndefined();
  });
});

describe("migrationUrl", () => {
  it("leaves the URL alone without a CA file", () => {
    expect(migrationUrl(SUPABASE, undefined)).toBe(SUPABASE);
  });

  it("with a CA file: requires TLS, checks it against the file, and refuses invalid certificates", () => {
    const url = new URL(migrationUrl(`${SUPABASE}&sslaccept=accept_invalid_certs`, "/tmp/database-ca.crt"));
    expect(Object.fromEntries(url.searchParams)).toEqual({ sslmode: "require", sslcert: "/tmp/database-ca.crt", sslaccept: "strict" });
    expect(url.password).toBe("pw");
  });
});
