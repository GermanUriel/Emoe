import { API_BASE_URL, IS_LOCAL_DEVELOPMENT } from './api-base-url';

export class AppStateApiService {
  private static readonly baseUrl = `${API_BASE_URL}/user-state`;

  static async load(userId: string): Promise<Record<string, unknown> | null> {
    if (!IS_LOCAL_DEVELOPMENT) return null;
    const response = await this.request(`${this.baseUrl}/${encodeURIComponent(userId)}`);
    const data = await this.readResponse(response);
    if (!response.ok) {
      throw new Error(data.error || `No se pudieron recuperar tus datos (HTTP ${response.status}).`);
    }
    if (data.state === null) return null;
    if (!data.state || typeof data.state !== 'object' || Array.isArray(data.state)) {
      throw new Error('La base de datos devolvió un estado de usuario inválido.');
    }
    return data.state as Record<string, unknown>;
  }

  static async save(userId: string, state: Record<string, unknown>): Promise<void> {
    if (!IS_LOCAL_DEVELOPMENT) return;
    const response = await this.request(`${this.baseUrl}/${encodeURIComponent(userId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state })
    });
    const data = await this.readResponse(response);
    if (!response.ok) {
      throw new Error(data.error || `No se pudieron guardar tus datos (HTTP ${response.status}).`);
    }
  }

  private static async request(input: string, init?: RequestInit): Promise<Response> {
    try {
      return await fetch(input, init);
    } catch {
      throw new Error('No se pudo conectar con el servidor local. Verifica que esté activo.');
    }
  }

  private static async readResponse(response: Response): Promise<{ state?: unknown; error?: string }> {
    if (response.status === 404) {
      throw new Error('El servidor local no tiene activa la API de estado. Reinicia la aplicación con npm start.');
    }
    try {
      return await response.json() as { state?: unknown; error?: string };
    } catch {
      throw new Error(`El servidor devolvió una respuesta inválida (HTTP ${response.status}).`);
    }
  }
}
