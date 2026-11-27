import axios from 'axios';

const BASE = '/api';
const TOKEN_KEY = 'reposys:token';
const REFRESH_TOKEN_KEY = 'reposys:refresh-token';
const RAW_BACKEND_URL = import.meta.env.VITE_API_URL || '';
const BACKEND_PORT = import.meta.env.VITE_BACKEND_PORT || '3001';

function getBackendUrl() {
  if (RAW_BACKEND_URL) {
    return RAW_BACKEND_URL.replace(/\/api\/?$/, '').replace(/\/$/, '');
  }

  if (typeof window === 'undefined') {
    return '';
  }

  const { protocol, hostname, port } = window.location;

  if (port === BACKEND_PORT) {
    return window.location.origin;
  }

  return `${protocol}//${hostname}:${BACKEND_PORT}`;
}

export const BACKEND_URL = getBackendUrl();

export const authStorage = {
  getToken: () => localStorage.getItem(TOKEN_KEY),
  setToken: (token) => localStorage.setItem(TOKEN_KEY, token),
  getRefreshToken: () => localStorage.getItem(REFRESH_TOKEN_KEY),
  setRefreshToken: (token) => localStorage.setItem(REFRESH_TOKEN_KEY, token),
  clear: () => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
  },
};

const client = axios.create({ baseURL: BASE });
const refreshClient = axios.create({ baseURL: BASE });
let refreshPromise = null;

client.interceptors.request.use((config) => {
  const token = authStorage.getToken();
  if (token) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

async function refreshSession() {
  const refreshToken = authStorage.getRefreshToken();
  if (!refreshToken) {
    throw new Error('No refresh token');
  }

  const response = await refreshClient.post('/auth/refresh', { refreshToken });
  authStorage.setToken(response.data.token);
  authStorage.setRefreshToken(response.data.refreshToken);
  return response.data;
}

client.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error?.config;
    const status = error?.response?.status;

    if (status !== 401 || !originalRequest || originalRequest._retry) {
      throw error;
    }

    if (originalRequest.url?.includes('/auth/login') || originalRequest.url?.includes('/auth/refresh')) {
      throw error;
    }

    originalRequest._retry = true;

    try {
      refreshPromise = refreshPromise || refreshSession();
      await refreshPromise;
      return client(originalRequest);
    } catch (refreshError) {
      authStorage.clear();
      throw refreshError;
    } finally {
      refreshPromise = null;
    }
  }
);

export const api = {
  login: (credentials) => client.post('/auth/login', credentials).then((r) => r.data),
  loginMoveEdu: (credentials) => client.post('/auth/moveedu/login', credentials).then((r) => r.data),
  me: () => client.get('/auth/me').then((r) => r.data),
  logout: () => refreshClient.post('/auth/logout', { refreshToken: authStorage.getRefreshToken() }).then((r) => r.data),
  getAll: (params = {}) => client.get('/reposicoes', { params }).then((r) => r.data),
  getOne: (id) => client.get(`/reposicoes/${id}`).then((r) => r.data),
  create: (data) => client.post('/reposicoes', data).then((r) => r.data),
  update: (id, data) => client.put(`/reposicoes/${id}`, data).then((r) => r.data),
  remove: (id) => client.delete(`/reposicoes/${id}`).then((r) => r.data),
  getStats: () => client.get('/stats').then((r) => r.data),
  getActivity: () => client.get('/activity').then((r) => r.data),
  getPacotesAulaFranquias: () => client.get('/pacotes-aula/franquias').then((r) => r.data),
  getPacotesAula: (params) => client.get('/pacotes-aula', { params }).then((r) => r.data),
  atualizarPacotesAula: (params) => client.post('/pacotes-aula/atualizar', params).then((r) => r.data),
  importarBasePacotesAula: (formData) =>
    client.post('/pacotes-aula/base/importar', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then((r) => r.data),
  importarPlanilhaGestaoPacotes: (formData) =>
    client.post('/pacotes-aula/importar-gestao', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then((r) => r.data),
  fecharBasePacotesMoveEdu: (data) => client.post('/pacotes-aula/base/fechar-moveedu', data).then((r) => r.data),
  configurarBasePacotesAula: (data) => client.put('/pacotes-aula/base', data).then((r) => r.data),
  removerBasePacotesAula: (params) => client.delete('/pacotes-aula/base', { params }).then((r) => r.data),
  configurarInglesPacotesAula: (data) => client.put('/pacotes-aula/config-ingles', data).then((r) => r.data),
  getFaltas: (params = {}) => client.get('/faltas', { params }).then((r) => r.data),
  getFalta: (id) => client.get(`/faltas/${id}`).then((r) => r.data),
  createFalta: (data) => client.post('/faltas', data).then((r) => r.data),
  updateFalta: (id, data) => client.put(`/faltas/${id}`, data).then((r) => r.data),
  removeFalta: (id) => client.delete(`/faltas/${id}`).then((r) => r.data),
  createReposicoesFromFaltas: (faltaIds, reposicao = {}) => client.post('/faltas/create-reposicoes', { faltaIds, reposicao }).then((r) => r.data),
  getUsers: () => client.get('/users').then((r) => r.data),
  createUser: (data) => client.post('/users', data).then((r) => r.data),
  updateUser: (id, data) => client.put(`/users/${id}`, data).then((r) => r.data),
  getNotes: (params = {}) => client.get('/notes', { params }).then((r) => r.data),
  createNote: (data) => client.post('/notes', data).then((r) => r.data),
  updateNote: (id, data) => client.put(`/notes/${id}`, data).then((r) => r.data),
  removeNote: (id) => client.delete(`/notes/${id}`).then((r) => r.data),
  uploadPlanilhaAuditoria: (formData) =>
    client.post('/importacao/planilha', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }).then((r) => r.data),
  getRelatorioAuditoria: (params = {}) =>
    client.get('/importacao/relatorio', { params }).then((r) => r.data),
};

export const uploadPlanilhaAuditoria = (formData) => api.uploadPlanilhaAuditoria(formData);
export const getRelatorioAuditoria = (params) => api.getRelatorioAuditoria(params);

export const AUDITORIA_CLASSIFICACAO_CONFIG = {
  CRITICO: { label: 'Crítico / Abandono', color: '#EF4444', bg: 'rgba(239, 68, 68, 0.14)' },
  ALERTA_FREQUENCIA: { label: 'Alerta Frequência', color: '#F97316', bg: 'rgba(249, 115, 22, 0.14)' },
  ATRASO_CURRICULAR: { label: 'Atraso Curricular', color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.14)' },
  RETENCAO_SALA: { label: 'Retenção em Sala', color: '#A855F7', bg: 'rgba(168, 85, 247, 0.14)' },
  PENDENCIA_SEMANAL: { label: 'Pendência Semanal', color: '#38BDF8', bg: 'rgba(56, 189, 248, 0.14)' },
  EM_DIA: { label: '100% Em Dia', color: '#10B981', bg: 'rgba(16, 185, 129, 0.14)' },
};

export function getErrorMessage(error, fallback = 'Ocorreu um erro inesperado.') {
  return error?.response?.data?.error || fallback;
}

export function canManageReposicoes(role) {
  return role === 'admin' || role === 'manager';
}

export function canDeleteReposicoes(role) {
  return role === 'admin';
}

export function canManageUsers(role) {
  return role === 'admin';
}

export const ROLE_LABELS = {
  admin: 'Administrador',
  manager: 'Gestor',
  viewer: 'Consulta',
};

export const STATUS_CONFIG = {
  SIM: { label: 'Confirmado', color: '#06D6A0', bg: 'rgba(6,214,160,0.12)' },
  FEITO: { label: 'Concluído', color: '#1E6BC4', bg: 'rgba(30,107,196,0.15)' },
  PENDENTE: { label: 'Pendente', color: '#F59E0B', bg: 'rgba(245,158,11,0.12)' },
};

export const CATEGORIA_CONFIG = {
  FALTA: { color: '#F97316' },
  COMPLEMENTAÇÃO: { color: '#60A5FA' },
  'TEM DOCUMENTO': { color: '#34D399' },
  AGUARDANDO: { color: '#F59E0B' },
  'AGUARDANDO DOC': { color: '#FB923C' },
  ESCALA: { color: '#A78BFA' },
  'NÃO CONTATAR': { color: '#EF4444' },
  GERAL: { color: '#94A3B8' },
};

export const DIAS = ['SEGUNDA', 'TERÇA', 'QUARTA', 'QUINTA', 'SEXTA', 'SÁBADO'];

export const FALTA_STATUS_CONFIG = {
  ABERTA: { label: 'Aberta', color: '#F59E0B', bg: 'rgba(245,158,11,0.12)' },
  JUSTIFICADA: { label: 'Justificada', color: '#22C55E', bg: 'rgba(34,197,94,0.12)' },
  REPOSICAO_CRIADA: { label: 'Reposicao criada', color: '#1E6BC4', bg: 'rgba(30,107,196,0.15)' },
};

const DIAS_POR_INDICE = ['DOMINGO', 'SEGUNDA', 'TERÇA', 'QUARTA', 'QUINTA', 'SEXTA', 'SÁBADO'];

export function isValidDia(dia) {
  return DIAS.includes(dia);
}

function formatDateLabel(dateValue) {
  const [year, month, day] = String(dateValue).split('-');
  if (!year || !month || !day) return '';
  return `${day}/${month}`;
}

export function inferDiaFromDateValue(dateValue) {
  if (!dateValue) return '';
  const parsed = new Date(`${dateValue}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return '';
  return DIAS_POR_INDICE[parsed.getDay()] || '';
}

function sanitizeScheduleText(value = '') {
  return String(value || '')
    .replace(/\s*[•·|]+\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.-]+|[\s,.-]+$/g, '')
    .trim();
}

export function extractScheduleFields(horario = '') {
  const raw = String(horario || '').trim();
  if (!raw) return { date: '', time: '', details: '' };

  let date = '';
  let time = '';
  let details = raw;

  const isoMatch = raw.match(/(\d{4}-\d{2}-\d{2})/);
  const brMatch = raw.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?/);
  const timeMatch = raw.match(/(\d{1,2})(?::(\d{2}))?\s*h\b|(\d{1,2}):(\d{2})/i);

  if (isoMatch) {
    date = isoMatch[1];
    details = details.replace(isoMatch[0], '').trim();
  } else if (brMatch) {
    const day = brMatch[1].padStart(2, '0');
    const month = brMatch[2].padStart(2, '0');
    const year = brMatch[3] || String(new Date().getFullYear());
    date = `${year}-${month}-${day}`;
    details = details.replace(brMatch[0], '').trim();
  }

  if (timeMatch) {
    const hour = (timeMatch[1] || timeMatch[3] || '').padStart(2, '0');
    const minute = (timeMatch[2] || timeMatch[4] || '00').padStart(2, '0');
    time = `${hour}:${minute}`;
    details = details.replace(timeMatch[0], '').trim();
  }

  return { date, time, details: sanitizeScheduleText(details) };
}

export function buildHorarioLabel({ date = '', time = '', details = '' }) {
  const parts = [];
  const normalizedDetails = sanitizeScheduleText(details);

  if (date) parts.push(formatDateLabel(date));
  if (time) parts.push(String(time).trim());
  if (normalizedDetails) parts.push(normalizedDetails);

  return parts.filter(Boolean).join(' • ').trim();
}

export function formatHorarioDisplay(horario = '') {
  const extracted = extractScheduleFields(horario);
  const rebuilt = buildHorarioLabel(extracted);
  return rebuilt || sanitizeScheduleText(horario);
}

export function formatObservationDisplay(obs = '') {
  return String(obs || '')
    .replace(/\s*\|\s*/g, '\n')
    .replace(/Gerada a partir da falta #(\d+)/g, 'Origem: falta #$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function resolveDia(dia, horario = '') {
  if (isValidDia(dia)) return dia;
  const extracted = extractScheduleFields(horario);
  const inferred = inferDiaFromDateValue(extracted.date);
  if (isValidDia(inferred)) return inferred;
  return 'SEGUNDA';
}

export function normalizeDiaLabel(dia, horario = '') {
  return resolveDia(dia, horario);
}

export default client;
