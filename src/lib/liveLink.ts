import crypto from "crypto";
import dns from "dns";
import https from "https";
import net from "net";
import { getSessionSecret } from "@/lib/security/sessionSecret";

/**
 * Confirms a student's live link on any host. The site shows a small text file,
 * makemistakes.txt, with a code that belongs to one student and one
 * project. When the live site serves that code, the site is theirs.
 */

export const PROOF_FILE = "makemistakes.txt";
export const LIVE_LINK_REASON = "live_link_confirmed";

const MAX_BYTES = 300_000;
const TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;

export function projectCode(userId: string, problemId: string): string {
  const hash = crypto
    .createHmac("sha256", getSessionSecret())
    .update(`project-code:${userId.trim().toLowerCase()}:${problemId.trim()}`)
    .digest("hex");
  return `makemistakes-${hash.slice(0, 24)}`;
}

/** An address on this server's own network must never be opened for a visitor. */
export function isPublicAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  const ip = mapped ?? address;
  if (net.isIPv4(ip)) {
    const [a, b, c] = ip.split(".").map(Number);
    return !(
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113)
    );
  }
  // Only ordinary public IPv6 (2000::/3), without the ranges that wrap an IPv4 address.
  return net.isIPv6(ip) && /^[23]/.test(ip) && !/^(2001:0?:|2001:db8|2002:)/i.test(ip);
}

/** The address a student may give us, or null. */
export function parseLiveUrl(value: unknown): URL | null {
  if (typeof value !== "string" || !value.trim() || value.length > 500) return null;
  try {
    const raw = value.trim();
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : `https://${raw}`);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    if (net.isIP(url.hostname.replace(/^\[|\]$/g, "")) || !url.hostname.includes(".")) return null;
    url.hash = "";
    return url;
  } catch {
    return null;
  }
}

export interface Page {
  status: number;
  type: string;
  body: string;
  url: string;
}
export type OpenPage = (url: URL) => Promise<Page>;

class LinkError extends Error {}

// The address is checked at the moment of connecting, so a name can't point
// somewhere else between the check and the request.
const publicLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { all: true, family: options.family }, (error, addresses) => {
    if (error) return callback(error, "", 0);
    if (addresses.length === 0 || addresses.some((item) => !isPublicAddress(item.address))) {
      return callback(new LinkError("This link doesn't lead to a public website."), "", 0);
    }
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
};

function request(url: URL): Promise<Page & { location?: string }> {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        lookup: publicLookup,
        agent: false,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { "User-Agent": "MakeMistakes link check", Accept: "text/html,text/plain" },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        const finish = () =>
          resolve({
            status: res.statusCode ?? 0,
            type: String(res.headers["content-type"] ?? ""),
            body: Buffer.concat(chunks).toString("utf8"),
            url: url.href,
            location: res.headers.location,
          });
        res.on("data", (chunk: Buffer) => {
          chunks.push(chunk);
          size += chunk.length;
          if (size > MAX_BYTES) {
            finish();
            res.destroy();
          }
        });
        res.on("end", finish);
        res.on("error", reject);
      }
    );
    req.on("error", reject);
  });
}

const openPage: OpenPage = async (start) => {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const page = await request(url);
    if (page.status < 300 || page.status >= 400 || !page.location) return page;
    const next = parseLiveUrl(new URL(page.location, url).href);
    if (!next) throw new LinkError("This link sends visitors to an address we can't open.");
    url = next;
  }
  throw new LinkError("This link keeps sending visitors to another address.");
};

export interface LiveCheck {
  /** The page opens for a visitor who isn't signed in. */
  opens: boolean;
  /** The site carries this student's project code. */
  owned: boolean;
  message: string;
}

export async function checkLiveLink(
  value: unknown,
  code: string,
  open: OpenPage = openPage
): Promise<LiveCheck> {
  const failed = (message: string): LiveCheck => ({ opens: false, owned: false, message });
  const url = parseLiveUrl(value);
  if (!url) return failed("Enter the full public link, such as https://my-product.vercel.app.");

  let home: Page;
  try {
    home = await open(url);
  } catch (error) {
    if (error instanceof LinkError) return failed(error.message);
    return failed("We couldn't open this link. Check the spelling, and open it yourself in a private window.");
  }
  if (home.status === 401 || home.status === 403) {
    return failed(
      "The site asks visitors to sign in. On Vercel, open Settings, then Deployment Protection, and turn it off for this project."
    );
  }
  if (home.status !== 200) {
    return failed(`The site answered with error ${home.status}. Open the link yourself and fix the page first.`);
  }
  if (!/text\/html/i.test(home.type)) return failed("This link opens a file, not a website.");

  const base = home.url.split(/[?#]/)[0].replace(/\/?$/, "/");
  const places = [...new Set([new URL(`/${PROOF_FILE}`, home.url).href, base + PROOF_FILE])];
  for (const place of places) {
    const file = await open(new URL(place)).catch(() => null);
    if (file?.status === 200 && file.body.trim() === code) {
      return { opens: true, owned: true, message: "Your site opens, and we confirmed that it's yours." };
    }
  }
  return {
    opens: true,
    owned: false,
    message: `Your site opens, but we didn't find your project's code at /${PROOF_FILE}. Add it, publish the site again, and check once more.`,
  };
}
