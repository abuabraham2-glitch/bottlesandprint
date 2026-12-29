/** Finds existing clients that look like the one being added, so duplicates are caught before saving. */
export interface MatchableClient {
  id: string;
  company: string;
  archived?: boolean | null;
  email?: string | null;
  orders_email?: string | null;
  ap_email?: string | null;
}

const FILLER_WORDS = new Set(["and", "the", "of"]);
const COMPANY_ENDINGS = new Set(["inc", "llc", "ltd", "co", "corp", "company", "corporation", "incorporated"]);

// Many people share these, so only the full address counts, never the part after the @.
const PERSONAL_EMAIL_DOMAINS = new Set([
  "gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "aol.com", "icloud.com", "me.com", "mac.com",
  "live.com", "msn.com", "verizon.net", "earthlink.net", "comcast.net", "att.net", "sbcglobal.net", "protonmail.com",
]);

function words(name: string): string[] {
  const all = name
    .toLowerCase()
    .replace(/['’.]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .map(w => (w === "pkg" ? "packaging" : w));
  const meaningful = all.filter(w => !FILLER_WORDS.has(w));
  const list = meaningful.length > 0 ? meaningful : all;
  while (list.length > 1 && COMPANY_ENDINGS.has(list[list.length - 1])) list.pop();
  return list;
}

/** Number of single-letter changes between two words, counting a swap of neighbours as one. */
function letterChanges(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

export function similarCompanyName(a: string, b: string): boolean {
  const wa = words(a);
  const wb = words(b);
  const ja = wa.join("");
  const jb = wb.join("");
  if (!ja || !jb) return false;
  if (ja === jb) return true;
  // One name sits inside the other as whole words: "Phantom Research" and "Phantom Research Labs"
  const [short, long] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  const tooGeneral = short.join("") === "packaging";
  const at = tooGeneral ? -1 : long.findIndex((_, start) => short.every((w, i) => w === long[start + i]));
  if (at === 0 && short.join("").length >= 3) return true;
  if (at > 0 && short.join("").length >= 6) return true;
  // Same start, spaced differently: "Good Boy Bob" and "Goodboybob Coffee"
  const [less, more] = ja.length <= jb.length ? [ja, jb] : [jb, ja];
  if (wa[0] !== wb[0] && less.length >= 8 && more.startsWith(less)) return true;
  // A typo or a plural: "Gaellle Organic", "Parian Spirits"
  return Math.min(ja.length, jb.length) >= 5 && letterChanges(ja, jb) <= 1;
}

function emails(...values: (string | null | undefined)[]): string[] {
  return values.flatMap(v => (v || "").toLowerCase().split(/[\s,;]+/)).filter(e => /^[^@]+@[^@]+\.[^@]+$/.test(e));
}

function sameEmailOrCompanyDomain(a: string[], b: string[]): boolean {
  return a.some(x =>
    b.some(y => {
      if (x === y) return true;
      const domain = x.split("@")[1];
      return domain === y.split("@")[1] && !PERSONAL_EMAIL_DOMAINS.has(domain);
    }),
  );
}

export function findSimilarClients<T extends MatchableClient>(
  form: { company: string; orders_email?: string; ap_email?: string },
  clients: T[],
): T[] {
  const formEmails = emails(form.orders_email, form.ap_email);
  return clients.filter(
    c =>
      similarCompanyName(form.company, c.company) ||
      sameEmailOrCompanyDomain(formEmails, emails(c.email, c.orders_email, c.ap_email)),
  );
}
