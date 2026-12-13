// Payload resolves admin component paths relative to `admin.importMap.baseDir`
// (your `src` folder in a standard project). If this booking folder lives somewhere
// other than `src/booking`, change BASE and run `payload generate:importmap`.
const BASE = "/booking/admin";

export const COMPONENTS = {
  overview: `${BASE}/BookingOverview#BookingOverview`,
  actions: `${BASE}/BookingActions#BookingActions`,
  statusCell: `${BASE}/StatusCell#StatusCell`,
  emailPreview: `${BASE}/EmailPreview#EmailPreview`,
} as const;
