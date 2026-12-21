import type { AuthUser, LoginResponse, Category, Feature, Resource, BootstrapResponse } from '../types';

export const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api/v1';

/**
 * Verificação real de saúde da API (GET /api/health).
 * Usada pelo Header para não exibir um status "online" decorativo.
 */
export async function checkApiHealth(): Promise<boolean> {
  try {
    const base = API_URL.replace(/\/api\/v1\/?$/, '');
    const response = await fetch(`${base}/api/health`);
    return response.ok;
  } catch {
    return false;
  }
}

export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const token = localStorage.getItem('zrok_admin_token');
  const headers = new Headers(options.headers);

  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${API_URL}${endpoint}`, {
    ...options,
    headers,
  });

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(data?.error || `HTTP ${response.status}`);
  }

  return data as T;
}

export async function login(
  username: string,
  password: string
): Promise<LoginResponse> {
  return apiRequest<LoginResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
}

export function saveSession(session: LoginResponse) {
  localStorage.setItem('zrok_admin_token', session.token);
  localStorage.setItem('zrok_admin_user', JSON.stringify(session.user));
}

export function getStoredUser(): AuthUser | null {
  const value = localStorage.getItem('zrok_admin_user');
  if (!value) return null;
  try {
    return JSON.parse(value) as AuthUser;
  } catch {
    return null;
  }
}

export function logout() {
  localStorage.removeItem('zrok_admin_token');
  localStorage.removeItem('zrok_admin_user');
}

export function isAuthenticated() {
  return Boolean(localStorage.getItem('zrok_admin_token'));
}

// Admin API Methods
export async function getCategories(): Promise<Category[]> {
  return apiRequest<Category[]>('/admin/category');
}

export async function createCategory(data: { name: string; slug: string; enabled: boolean }): Promise<Category> {
  return apiRequest<Category>('/admin/category', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

// Missão 17.1: partial update (name/slug/enabled). Disabling a category
// propagates to the published iOS catalog.
export async function updateCategory(id: string, data: { name?: string; slug?: string; enabled?: boolean }): Promise<Category> {
  return apiRequest<Category>(`/admin/category/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function getBootstrap(): Promise<BootstrapResponse> {
  return apiRequest<BootstrapResponse>('/bootstrap');
}

export async function createFeature(data: {
  name: string;
  description: string;
  categoryId: string;
  iconName: string;
  enabled: boolean;
  status?: string;
}): Promise<Feature> {
  return apiRequest<Feature>('/admin/feature', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function updateFeature(id: string, data: {
  name?: string;
  description?: string;
  categoryId?: string;
  iconName?: string;
  enabled?: boolean;
  status?: string;
}): Promise<Feature> {
  return apiRequest<Feature>(`/admin/feature/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function deleteFeature(id: string): Promise<{
  removed: boolean;
  featureId: string;
  removedFromCatalog: number;
  preserved: { resources: number; versions: number };
  recentDownloads: number;
  restorableVia: string;
}> {
  return apiRequest(`/admin/feature/${id}`, {
    method: 'DELETE',
  });
}

/** Admin listing of ALL patches (active, disabled and archived). */
export async function getFeatures(): Promise<{ features: Feature[] }> {
  return apiRequest<{ features: Feature[] }>('/admin/feature');
}

/** Full patch detail: metadata, resources and every stored version. */
export async function getFeatureDetail(id: string): Promise<Feature> {
  return apiRequest<Feature>(`/admin/feature/${id}`);
}

/** Undo a safe removal (clears `deletedAt`; availability unchanged). */
export async function restoreFeature(id: string): Promise<Feature> {
  return apiRequest<Feature>(`/admin/feature/${id}/restore`, {
    method: 'POST',
  });
}

/**
 * Publish the patch's newest .3105 resource into the iOS catalog
 * (AppConfig draft+published, element permanently linked by resourceId).
 */
export async function publishPatch(featureId: string, tabId?: string): Promise<{
  published: boolean;
  featureId: string;
  resourceId: string;
  version?: string;
  publishedVersion: number;
}> {
  return apiRequest(`/admin/patch/${featureId}/publish`, {
    method: 'POST',
    body: JSON.stringify(tabId ? { tabId } : {}),
  });
}

/**
 * Despublica o patch do catálogo iOS (Missão 17.9): remove os elementos do
 * draft E do published e bumpa a versão publicada. Não apaga arquivos nem
 * versions — apenas sai do catálogo.
 */
export async function unpublishPatch(featureId: string): Promise<{
  unpublished: boolean;
  featureId: string;
  removed: number;
  publishedVersion: number;
}> {
  return apiRequest(`/admin/patch/${featureId}/unpublish`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

/** Catálogo publicado (endpoint público): usado para exibir o estado real de publicação. */
export async function getPublishedCatalog(): Promise<{
  version: number;
  publishedAt?: string;
  config: any;
}> {
  return apiRequest('/config/published');
}

export async function getResources(): Promise<{ resources: Resource[] }> {
  return apiRequest<{ resources: Resource[] }>('/admin/resource');
}

export async function getResourceDetail(id: string): Promise<Resource> {
  return apiRequest<Resource>(`/admin/resource/${id}`);
}

export async function uploadResource(formData: FormData): Promise<Resource> {
  return apiRequest<Resource>('/admin/resource', {
    method: 'POST',
    body: formData,
  });
}

export async function uploadResourceVersion(resourceId: string, formData: FormData): Promise<any> {
  return apiRequest<any>(`/admin/resource/${resourceId}/version`, {
    method: 'POST',
    body: formData,
  });
}

export function getDownloadUrl(id: string): string {
  const token = localStorage.getItem('zrok_admin_token') || '';
  return `${API_URL}/admin/resource/${id}/download?token=${encodeURIComponent(token)}`;
}

export async function downloadResourceFile(id: string, filename: string): Promise<void> {
  const token = localStorage.getItem('zrok_admin_token') || '';
  const response = await fetch(`${API_URL}/admin/resource/${id}/download`, {
    headers: {
      Authorization: `Bearer ${token}`
    }
  });

  if (!response.ok) {
    const errData = await response.json().catch(() => null);
    throw new Error(errData?.error || 'Failed to download file');
  }

  const blob = await response.blob();
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}

export async function getAppConfig(): Promise<any> {
  return apiRequest<any>('/admin/config');
}

export async function saveAppDraft(draft: any): Promise<any> {
  return apiRequest<any>('/admin/config/draft', {
    method: 'PUT',
    body: JSON.stringify(draft),
  });
}

export async function publishAppConfig(): Promise<any> {
  return apiRequest<any>('/admin/config/publish', {
    method: 'POST',
  });
}
