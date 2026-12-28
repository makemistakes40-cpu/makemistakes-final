/**
 * In-memory stand-in for the account tables used by sign-up, login and reset.
 * It understands only the conditions those routes use and throws on others.
 */
const matches = (row, where = {}) =>
  Object.entries(where).every(([key, want]) => {
    if (want === null || typeof want !== "object" || want instanceof Date) return row[key] === want;
    return Object.entries(want).every(([op, x]) => {
      if (op === "lte") return row[key] <= x;
      if (op === "lt") return row[key] < x;
      if (op === "gt") return row[key] > x;
      if (op === "in") return x.includes(row[key]);
      throw new Error(`memoryAccounts: unsupported ${op}`);
    });
  });

function table(rows, complete = (row) => row) {
  const change = (row, data) => {
    for (const [key, value] of Object.entries(data)) {
      row[key] = value?.increment ? row[key] + value.increment : value;
    }
    return { ...row };
  };
  const find = (where) => rows.find((row) => matches(row, where));
  return {
    findUnique: async ({ where }) => (find(where) ? { ...find(where) } : null),
    async create({ data }) {
      const row = complete({ ...data });
      rows.push(row);
      return { ...row };
    },
    async update({ where, data }) {
      const row = find(where);
      if (!row) throw new Error("Record not found");
      return change(row, data);
    },
    async updateMany({ where, data }) {
      const found = rows.filter((row) => matches(row, where));
      for (const row of found) change(row, data);
      return { count: found.length };
    },
    async deleteMany({ where }) {
      const found = rows.filter((row) => matches(row, where));
      for (const row of found) rows.splice(rows.indexOf(row), 1);
      return { count: found.length };
    },
  };
}

/** Makes these the accounts that `prisma` returns. `users` can be read back in a test. */
export function installMemoryAccounts(seed = []) {
  const users = [];
  const complete = (row) => ({
    id: String(users.length + 1).padStart(24, "0"),
    name: null,
    passwordHash: null,
    role: "student",
    emailVerified: true,
    creditBalance: { id: "credits" },
    subscription: { id: "subscription" },
    ...row,
  });
  for (const row of seed) users.push(complete(row));
  globalThis.__novaPrismaMock = {
    user: table(users, complete),
    emailVerification: table([]),
    aiCreditBalance: { create: async () => ({}) },
    subscription: { create: async () => ({}) },
    aiCreditTransaction: { deleteMany: async () => ({ count: 0 }) },
    paymentOrder: { findMany: async () => [] },
  };
  return users;
}
