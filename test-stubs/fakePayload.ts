// A small in-memory stand-in for Payload's Local API, enough for the booking services.
// Used by the tests and by the local stand-in server; never part of your CMS.

type Row = Record<string, unknown> & { id: string };
type Where = Record<string, unknown>;

const UNIQUE: Record<string, string[]> = {
  bookings: ["reference", "idempotencyKey"],
  bookableTours: ["tourId"],
  bookingPaymentEvents: ["eventId"],
  bookingNotifications: ["dedupeKey"],
};

const get = (row: unknown, path: string): unknown =>
  path.split(".").reduce<unknown>((value, key) => (value && typeof value === "object" ? (value as Row)[key] : undefined), row);

const same = (a: unknown, b: unknown): boolean => {
  if (Array.isArray(a)) return a.some((item) => same(item, b));
  return a === b || (a != null && b != null && String(a) === String(b));
};

function matches(row: Row, where: Where): boolean {
  return Object.entries(where).every(([field, condition]) => {
    if (field === "and") return (condition as Where[]).every((item) => matches(row, item));
    if (field === "or") return (condition as Where[]).some((item) => matches(row, item));
    const value = get(row, field);
    return Object.entries(condition as Record<string, unknown>).every(([op, expected]) => {
      if (op === "equals") return same(value, expected);
      if (op === "not_equals") return !same(value, expected);
      if (op === "in") return (expected as unknown[]).some((item) => same(value, item));
      if (op === "exists") return (value != null) === expected;
      throw new Error(`fakePayload: unsupported operator ${op}`);
    });
  });
}

export function createFakePayload() {
  const tables = new Map<string, Row[]>();
  const globals = new Map<string, Record<string, unknown>>();
  let nextId = 1;
  const table = (name: string): Row[] => {
    if (!tables.has(name)) tables.set(name, []);
    return tables.get(name) as Row[];
  };
  const clone = <T>(value: T): T => structuredClone(value);
  const checkUnique = (collection: string, data: Record<string, unknown>, selfId?: string) => {
    for (const field of UNIQUE[collection] ?? []) {
      if (data[field] == null) continue;
      if (table(collection).some((row) => row.id !== selfId && row[field] === data[field])) {
        throw new Error(`fakePayload: duplicate ${collection}.${field}`);
      }
    }
  };

  return {
    tables,
    globals,
    logger: { error: () => undefined, info: () => undefined, warn: () => undefined },
    async find({ collection, where = {}, limit = 10, sort }: { collection: string; where?: Where; limit?: number; sort?: string }) {
      let docs = table(collection).filter((row) => matches(row, where));
      if (sort) {
        const desc = sort.startsWith("-");
        const key = desc ? sort.slice(1) : sort;
        docs = [...docs].sort((a, b) => String(get(a, key)).localeCompare(String(get(b, key))) * (desc ? -1 : 1));
      }
      return { docs: clone(docs.slice(0, limit)), totalDocs: docs.length };
    },
    async findByID({ collection, id }: { collection: string; id: string }) {
      const row = table(collection).find((item) => item.id === String(id));
      if (!row) throw new Error("Not Found");
      return clone(row);
    },
    async count({ collection, where = {} }: { collection: string; where?: Where }) {
      return { totalDocs: table(collection).filter((row) => matches(row, where)).length };
    },
    async create({ collection, data }: { collection: string; data: Record<string, unknown> }) {
      checkUnique(collection, data);
      const now = new Date().toISOString();
      const row: Row = { ...clone(data), id: String(nextId++), createdAt: now, updatedAt: now };
      table(collection).push(row);
      return clone(row);
    },
    async update({ collection, id, data }: { collection: string; id: string; data: Record<string, unknown> }) {
      const row = table(collection).find((item) => item.id === String(id));
      if (!row) throw new Error("Not Found");
      checkUnique(collection, data, row.id);
      Object.assign(row, clone(data), { updatedAt: new Date().toISOString() });
      return clone(row);
    },
    async delete({ collection, id }: { collection: string; id: string }) {
      const rows = table(collection);
      const index = rows.findIndex((item) => item.id === String(id));
      if (index >= 0) rows.splice(index, 1);
      return {};
    },
    async findGlobal({ slug }: { slug: string }) {
      return clone(globals.get(slug) ?? {});
    },
  };
}

export type FakePayload = ReturnType<typeof createFakePayload>;
