import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function readRepoFile(relPath) {
  const fullPath = path.join(repoRoot, relPath);
  assert(fs.existsSync(fullPath), `Missing required file: ${relPath}`);
  return fs.readFileSync(fullPath, "utf8");
}

function verifyWhyNote() {
  const relPath = "why/ssg-and-fallback.md";
  const content = readRepoFile(relPath);
  assert(content.trim().length > 0, `${relPath} must not be empty`);
  assert(!content.includes("\u2014"), `${relPath} must not contain em dashes`);

  const requiredTerms = [
    "netlify.toml",
    "22",
    "app/composables/useWpApi.ts",
    "NUXT_PUBLIC_WP_DOMAIN",
    "wordpress/",
  ];
  for (const term of requiredTerms) {
    assert(content.includes(term), `${relPath} must document ${term}`);
  }
}

function verifyHostsJson() {
  const relPath = "hosts.json";
  const raw = readRepoFile(relPath);
  const parsed = JSON.parse(raw);

  assert(
    parsed !== null && typeof parsed === "object" && !Array.isArray(parsed),
    `${relPath} must be a JSON object`,
  );

  const entries = Object.entries(parsed);
  assert(
    entries.length > 0,
    `${relPath} must define at least one host allowlist`,
  );

  const keyPattern = /^[A-Za-z_][A-Za-z0-9_]*$/;
  for (const [key, hosts] of entries) {
    assert(
      keyPattern.test(key),
      `${relPath} key "${key}" must match env identifier format`,
    );
    assert(
      Array.isArray(hosts) && hosts.length > 0,
      `${relPath}["${key}"] must be a non-empty array`,
    );

    for (const hostEntry of hosts) {
      assert(
        typeof hostEntry === "string" && hostEntry.startsWith("https://"),
        `${relPath}["${key}"] entry "${hostEntry}" must start with https://`,
      );
      const url = new URL(hostEntry);
      assert(
        url.protocol === "https:",
        `${relPath}["${key}"] entry "${hostEntry}" must use https:`,
      );
      assert(
        !url.username && !url.password,
        `${relPath}["${key}"] entry "${hostEntry}" must not include credentials`,
      );
      assert(
        !url.hostname.includes("*") && !url.hostname.endsWith("."),
        `${relPath}["${key}"] entry "${hostEntry}" must use an exact hostname`,
      );
      assert(
        (url.pathname === "" || url.pathname === "/") &&
          !url.search &&
          !url.hash,
        `${relPath}["${key}"] entry "${hostEntry}" must be a bare origin without path, query, or hash`,
      );
    }
  }
}

function verifyNetlifyToml() {
  const content = readRepoFile("netlify.toml");
  assert(
    /command\s*=\s*["']yarn generate["']/.test(content),
    'netlify.toml must configure command = "yarn generate"',
  );
  assert(
    /publish\s*=\s*["']dist["']/.test(content),
    'netlify.toml must configure publish = "dist"',
  );
  assert(
    /NODE_VERSION\s*=\s*["']22["']/.test(content),
    'netlify.toml must configure NODE_VERSION = "22"',
  );
}

function verifyWpApiFallback() {
  const content = readRepoFile("app/composables/useWpApi.ts");
  assert(
    content.includes("fetchHomePage"),
    "app/composables/useWpApi.ts must define fetchHomePage",
  );
  assert(
    content.includes("try {") && content.includes("catch (error)"),
    "app/composables/useWpApi.ts must catch WordPress fetch errors",
  );
  assert(
    content.includes("acf:") &&
      content.includes("hero:") &&
      content.includes("desktop_bg:") &&
      content.includes("mobile_bg:"),
    "app/composables/useWpApi.ts must preserve the built-in hero mock fallback",
  );
}

function verifyDockerParity() {
  const composePath = path.join(repoRoot, "wordpress", "docker-compose.yml");
  assert(fs.existsSync(composePath), "Missing wordpress/docker-compose.yml");
}

function main() {
  verifyWhyNote();
  verifyHostsJson();
  verifyNetlifyToml();
  verifyWpApiFallback();
  verifyDockerParity();
  console.info(
    "[trial-guardrails] OK why/ssg-and-fallback.md, hosts.json, netlify.toml, useWpApi.ts fallback, wordpress/ parity",
  );
}

try {
  main();
} catch (error) {
  console.error(
    "[trial-guardrails] FAILED:",
    error instanceof Error ? error.message : error,
  );
  process.exitCode = 1;
}
