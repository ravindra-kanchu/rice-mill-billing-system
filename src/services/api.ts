import type {
  ActivityRecord,
  AuthStatus,
  Bill,
  CreateBillPayload,
  CreatePaddyEntryPayload,
  CreateSettlementPayload,
  CustomerWithStats,
  DailyCsvFileInfo,
  DashboardSummary,
  MillSettings,
  PaddyEntry,
  Settlement,
} from '../types/mill.ts';

// Keep Owner session token strictly in memory (never localStorage or sessionStorage).
let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) ?? {}),
  };

  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }

  let response: Response;
  try {
    response = await fetch(url, { ...options, headers });
  } catch {
    throw new Error(
      'No internet or server connection. Your entry was NOT saved — please check your connection and try again.'
    );
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await response.json()) as Record<string, unknown>;
  } catch {
    // Non-JSON response
  }

  if (!response.ok) {
    const msg =
      typeof body.error === 'string' && body.error
        ? body.error
        : `Request failed (${response.status}).`;
    throw new Error(msg);
  }

  return body as T;
}

export async function fetchBootstrap(): Promise<{
  settings: MillSettings;
  auth: AuthStatus;
}> {
  return apiFetch('/api/bootstrap', { method: 'GET' });
}

export async function fetchPaddyEntries(): Promise<PaddyEntry[]> {
  const res = await apiFetch<{ entries: PaddyEntry[] }>('/api/paddy', { method: 'GET' });
  return res.entries;
}

export async function createPaddyEntryApi(payload: CreatePaddyEntryPayload): Promise<PaddyEntry> {
  const res = await apiFetch<{ entry: PaddyEntry }>('/api/paddy', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.entry;
}

export async function cancelPaddyEntryApi(entryId: string, reason: string): Promise<PaddyEntry> {
  const res = await apiFetch<{ entry: PaddyEntry }>(
    `/api/paddy/${encodeURIComponent(entryId)}/cancel`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }
  );
  return res.entry;
}

export async function fetchBills(): Promise<Bill[]> {
  const res = await apiFetch<{ bills: Bill[] }>('/api/bills', { method: 'GET' });
  return res.bills;
}

export async function createBillApi(payload: CreateBillPayload): Promise<Bill> {
  const res = await apiFetch<{ bill: Bill }>('/api/bills', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.bill;
}

export async function cancelBillApi(billId: string, reason: string): Promise<Bill> {
  const res = await apiFetch<{ bill: Bill }>(`/api/bills/${encodeURIComponent(billId)}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
  return res.bill;
}

export async function fetchSettlements(): Promise<Settlement[]> {
  const res = await apiFetch<{ settlements: Settlement[] }>('/api/settlements', { method: 'GET' });
  return res.settlements;
}

export async function createSettlementApi(payload: CreateSettlementPayload): Promise<Settlement> {
  const res = await apiFetch<{ settlement: Settlement }>('/api/settlements', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.settlement;
}

export async function fetchCustomers(): Promise<CustomerWithStats[]> {
  const res = await apiFetch<{ customers: CustomerWithStats[] }>('/api/customers', {
    method: 'GET',
  });
  return res.customers;
}

export async function fetchDashboard(
  from?: string,
  to?: string
): Promise<{
  summary: DashboardSummary;
  activity: ActivityRecord[];
  dailyFiles: DailyCsvFileInfo[];
}> {
  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  const qs = params.toString();
  return apiFetch(`/api/dashboard${qs ? `?${qs}` : ''}`, { method: 'GET' });
}

export async function fetchDailyCsvFiles(): Promise<DailyCsvFileInfo[]> {
  const res = await apiFetch<{ files: DailyCsvFileInfo[] }>('/api/export/daily-files', {
    method: 'GET',
  });
  return res.files;
}

export async function fetchDailyCsvText(isoDate: string): Promise<string> {
  const headers: Record<string, string> = {};
  if (authToken) headers['Authorization'] = `Bearer ${authToken}`;
  const res = await fetch(`/api/export/daily-csv/${encodeURIComponent(isoDate)}`, { headers });
  if (!res.ok) {
    throw new Error('Could not load daily CSV file.');
  }
  return res.text();
}

export async function updateSettingsApi(settings: MillSettings): Promise<MillSettings> {
  const res = await apiFetch<{ settings: MillSettings }>('/api/settings', {
    method: 'PUT',
    body: JSON.stringify(settings),
  });
  return res.settings;
}

export async function setupOwnerPasswordApi(password: string): Promise<string> {
  const res = await apiFetch<{ token: string; isAdmin: boolean }>('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
  setAuthToken(res.token);
  return res.token;
}

export async function loginOwnerApi(password: string): Promise<string> {
  const res = await apiFetch<{ token: string; isAdmin: boolean }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
  setAuthToken(res.token);
  return res.token;
}

export async function logoutOwnerApi(): Promise<void> {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } finally {
    setAuthToken(null);
  }
}

export async function changeOwnerPasswordApi(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  await apiFetch('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

async function triggerAuthenticatedDownload(url: string, fallbackFilename: string): Promise<void> {
  const headers: Record<string, string> = {};
  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }

  let response: Response;
  try {
    response = await fetch(url, { headers });
  } catch {
    throw new Error('Download failed — please check your internet connection.');
  }

  if (!response.ok) {
    let msg = 'Could not download file.';
    try {
      const errJson = (await response.json()) as { error?: string };
      if (errJson.error) msg = errJson.error;
    } catch {
      // Ignore
    }
    throw new Error(msg);
  }

  const blob = await response.blob();
  const disposition = response.headers.get('Content-Disposition') ?? '';
  const match = disposition.match(/filename="([^"]+)"/);
  const filename = match?.[1] || fallbackFilename;

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export async function downloadExcelBackup(): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  await triggerAuthenticatedDownload(
    '/api/export/xlsx',
    `chittamma-rice-industries-${today}.xlsx`
  );
}

export async function downloadDailyCsvFile(isoDate: string, fileName: string): Promise<void> {
  await triggerAuthenticatedDownload(`/api/export/daily-csv/${encodeURIComponent(isoDate)}`, fileName);
}

export async function downloadCsvBackup(
  tab: 'paddy' | 'bills' | 'bill-items' | 'settlements' | 'customers' | 'activity'
): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  await triggerAuthenticatedDownload(
    `/api/export/csv/${tab}`,
    `chittamma-${tab}-${today}.csv`
  );
}
