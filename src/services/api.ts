import axios, { AxiosError, AxiosInstance, InternalAxiosRequestConfig } from 'axios'
import { FORTEPIANO_KEYS } from '../storage/claves'
import type {
  ApiErrorDto,
  AuthResponse,
  Boleta,
  Categoria,
  CheckoutRequest,
  Comuna,
  DashboardResumenDto,
  Mensaje,
  Noticia,
  Producto,
  Region,
  RegistroRequest,
  ReintentoPagoRequest,
  Rol,
  Sesion,
  Usuario
} from '../types'

/**
 * URL base del API Gateway (Spring Cloud Gateway).
 * Por defecto apunta a http://localhost:8080/api/v1 (configurable mediante VITE_API_URL en .env).
 */
export const API_BASE_URL: string =
  (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_URL ||
  'http://localhost:8080/api/v1'

export function obtenerTokenJwt(): string | null {
  return localStorage.getItem(FORTEPIANO_KEYS.jwtToken)
}

export function guardarTokenJwt(token: string): void {
  localStorage.setItem(FORTEPIANO_KEYS.jwtToken, token)
}

export function eliminarTokenJwt(): void {
  localStorage.removeItem(FORTEPIANO_KEYS.jwtToken)
}

export function guardarSesion(sesion: Sesion): void {
  localStorage.setItem(FORTEPIANO_KEYS.sesion, JSON.stringify(sesion))
}

export function eliminarSesion(): void {
  localStorage.removeItem(FORTEPIANO_KEYS.sesion)
}

export function obtenerSesionGuardada(): Sesion | null {
  try {
    const raw = localStorage.getItem(FORTEPIANO_KEYS.sesion)
    return raw ? (JSON.parse(raw) as Sesion) : null
  } catch {
    return null
  }
}

/** Error enriquecido con el cuerpo devuelto por el backend. */
export class ApiError extends Error {
  readonly status: number
  readonly detalles?: string[]

  constructor(mensaje: string, status: number, detalles?: string[]) {
    super(mensaje)
    this.name = 'ApiError'
    this.status = status
    this.detalles = detalles
  }
}

export function mensajeDeError(error: unknown): string {
  if (error instanceof Error) return error.message
  return 'No fue posible comunicarse con el servidor.'
}

/**
 * Instancia centralizada de Axios apuntando al API Gateway.
 */
export const httpClient: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    Accept: 'application/json'
  }
})

/**
 * Interceptor de solicitud: adjunta el JWT cuando existe y Content-Type JSON en peticiones con cuerpo.
 */
httpClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = obtenerTokenJwt()
  if (token) {
    config.headers.set('Authorization', `Bearer ${token}`)
  }
  if (config.data !== undefined && !config.headers.has('Content-Type')) {
    config.headers.set('Content-Type', 'application/json')
  }
  return config
})

/**
 * Interceptor de respuesta: normaliza errores HTTP/red a ApiError y limpia la sesión ante un 401.
 */
httpClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError<ApiErrorDto & { mensaje?: string }>) => {
    if (!error.response) {
      return Promise.reject(
        new ApiError(
          'No se pudo conectar con el API Gateway. Revisa que esté ejecutándose en ' + API_BASE_URL,
          0
        )
      )
    }

    const { status, data } = error.response
    const token = obtenerTokenJwt()

    if (status === 401 || (status === 403 && !token)) {
      eliminarTokenJwt()
      eliminarSesion()
      window.dispatchEvent(new CustomEvent('fortepiano_sesion_expirada'))
    }

    const errorData = (typeof data === 'object' && data !== null ? data : {}) as ApiErrorDto & {
      mensaje?: string
    }
    const mensaje =
      errorData.message ||
      errorData.mensaje ||
      errorData.error ||
      (status === 401 || status === 403
        ? 'Tu sesión no tiene permisos para esta operación o ha expirado. Vuelve a iniciar sesión.'
        : `Error HTTP ${status} al comunicarse con el servidor.`)

    return Promise.reject(new ApiError(mensaje, status, errorData.detalles))
  }
)

function limpiarParams(params?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!params) return undefined
  const limpios: Record<string, unknown> = {}
  Object.entries(params).forEach(([clave, valor]) => {
    if (valor !== undefined && valor !== null && valor !== '') {
      limpios[clave] = valor
    }
  })
  return Object.keys(limpios).length > 0 ? limpios : undefined
}

/** Cliente genérico basado en Axios. */
export const apiClient = {
  get: async <T>(endpoint: string, params?: Record<string, unknown>): Promise<T> => {
    const { data } = await httpClient.get<T>(endpoint, { params: limpiarParams(params) })
    return data
  },
  post: async <T>(endpoint: string, body?: unknown): Promise<T> => {
    const { data } = await httpClient.post<T>(endpoint, body)
    return data
  },
  put: async <T>(endpoint: string, body?: unknown): Promise<T> => {
    const { data } = await httpClient.put<T>(endpoint, body)
    return data
  },
  delete: async <T>(endpoint: string): Promise<T> => {
    const { data } = await httpClient.delete<T>(endpoint)
    return data
  }
}

/** Autenticación y perfil (ms-usuarios). */
export const authApi = {
  login: (correo: string, password: string) =>
    apiClient.post<AuthResponse>('/auth/login', { correo, password }),
  registro: (datos: RegistroRequest) =>
    apiClient.post<AuthResponse>('/auth/registro', datos),
  me: () => apiClient.get<Sesion>('/auth/me'),
  actualizarPerfil: (datos: {
    nombre: string
    apellidos: string
    correo: string
    regionId: number
    comunaId: number
    direccion: string
  }) => apiClient.put<Sesion>('/auth/perfil', datos)
}

/** Catálogo de productos (ms-catalogo). */
export const productosApi = {
  listar: (filtros?: { texto?: string; categoriaId?: number; enOferta?: boolean }) =>
    apiClient.get<Producto[]>('/productos', filtros),
  obtener: (codigo: string) =>
    apiClient.get<Producto>(`/productos/${encodeURIComponent(codigo)}`),
  crear: (producto: Producto) => apiClient.post<Producto>('/productos', producto),
  actualizar: (codigo: string, producto: Producto) =>
    apiClient.put<Producto>(`/productos/${encodeURIComponent(codigo)}`, producto),
  eliminar: (codigo: string) =>
    apiClient.delete<void>(`/productos/${encodeURIComponent(codigo)}`)
}

/** Categorías (ms-catalogo), regiones, comunas y roles (ms-usuarios). */
export const catalogosApi = {
  categorias: () => apiClient.get<Categoria[]>('/categorias'),
  crearCategoria: (nombre: string) =>
    apiClient.post<Categoria>('/categorias', { nombre }),
  eliminarCategoria: (id: number) => apiClient.delete<void>(`/categorias/${id}`),
  regiones: () => apiClient.get<Region[]>('/regiones'),
  comunas: (regionId?: number) => apiClient.get<Comuna[]>('/comunas', { regionId }),
  roles: () => apiClient.get<Rol[]>('/roles')
}

/** Noticias del blog (ms-contenido). */
export const noticiasApi = {
  listar: () => apiClient.get<Noticia[]>('/noticias'),
  obtener: (slug: string) => apiClient.get<Noticia>(`/noticias/${encodeURIComponent(slug)}`)
}

/** Mensajes de contacto (ms-contenido). */
export const contactosApi = {
  enviar: (mensaje: { nombre: string; correo: string; comentario: string }) =>
    apiClient.post<Mensaje | { mensaje: string }>('/contactos', mensaje),
  listar: () => apiClient.get<Mensaje[]>('/contactos')
}

/** Boletas, checkout y pago (ms-ventas). */
export const boletasApi = {
  checkout: (datos: CheckoutRequest) =>
    apiClient.post<Boleta>('/boletas/checkout', datos),
  listar: (clienteRun?: string) => apiClient.get<Boleta[]>('/boletas', { clienteRun }),
  misBoletas: (clienteRun?: string, correo?: string) =>
    apiClient.get<Boleta[]>('/boletas/mis-boletas', { clienteRun, correo }),
  obtener: (id: string) => apiClient.get<Boleta>(`/boletas/${encodeURIComponent(id)}`),
  reintentar: (id: string, datos: ReintentoPagoRequest) =>
    apiClient.put<Boleta>(`/boletas/${encodeURIComponent(id)}/reintentar-pago`, datos),
  anular: (id: string) =>
    apiClient.put<Boleta>(`/boletas/${encodeURIComponent(id)}/anular`)
}

/** Usuarios (solo administrador - ms-usuarios). */
export const usuariosApi = {
  listar: () => apiClient.get<Usuario[]>('/usuarios'),
  crear: (usuario: Usuario) => apiClient.post<Usuario>('/usuarios', usuario),
  actualizar: (run: string, usuario: Usuario) =>
    apiClient.put<Usuario>(`/usuarios/${encodeURIComponent(run)}`, usuario),
  eliminar: (run: string) =>
    apiClient.delete<void>(`/usuarios/${encodeURIComponent(run)}`)
}

/** Métricas del panel administrativo (ms-ventas). */
export const dashboardApi = {
  resumen: () => apiClient.get<DashboardResumenDto>('/dashboard/resumen')
}

export default apiClient
