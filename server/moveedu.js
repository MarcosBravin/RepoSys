const crypto = require('crypto');

const DEFAULT_BASE_URL = 'https://api.moveedu.com.br';
const API_VERSION = '2.0';
const DEFAULT_PACKAGE_LESSONS = 8;

function field(source, ...names) {
  if (!source || typeof source !== 'object') return undefined;
  for (const name of names) {
    if (source[name] !== undefined && source[name] !== null) return source[name];
    const found = Object.keys(source).find((key) => key.toLowerCase() === name.toLowerCase());
    if (found && source[found] !== undefined && source[found] !== null) return source[found];
  }
  return undefined;
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function franchiseList(login) {
  const collaboratorCandidates = field(login, 'ColaboradorFranquias', 'RegioesColaborador', 'Logins');
  const candidates = asArray(collaboratorCandidates).length
    ? collaboratorCandidates
    : field(login, 'FranqueadoFranquias', 'RegioesFranqueado');
  const franchises = asArray(candidates).map((item) => ({
    codigoFranquia: Number(field(item, 'CodigoFranquia', 'CodigoFranquiaColaborador', 'CodigoRegiaoColaborador', 'CodigoRegiao') || 0),
    codigoEmpresa: Number(field(item, 'CodigoEmpresa', 'CodigoEmpresaRegiao', 'CodigoEmpresaColaborador') || field(login, 'CodigoEmpresa') || 1),
    nomeFranquia: String(field(item, 'NomeFranquia', 'NomeRegiao', 'NomeEmpresa') || field(login, 'NomeFranquia') || 'Franquia'),
  })).filter((item) => item.codigoFranquia > 0);

  if (!franchises.length && Number(field(login, 'CodigoFranquia') || 0) > 0) {
    franchises.push({
      codigoFranquia: Number(field(login, 'CodigoFranquia')),
      codigoEmpresa: Number(field(login, 'CodigoEmpresa') || 1),
      nomeFranquia: String(field(login, 'NomeFranquia') || `Franquia #${field(login, 'CodigoFranquia')}`),
    });
  }
  return Array.from(new Map(franchises.map((item) => [item.codigoFranquia, item])).values());
}

async function requestJson(url, { accessKey, password, body, timeout = 90000 } = {}) {
  const headers = { 'X-Api-Version': API_VERSION, Accept: 'application/json' };
  if (accessKey) headers.AccessKey = accessKey;
  if (password) headers.Password = password;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let response;
  let lastFetchError = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      response = await fetch(url, {
        method: body === undefined ? 'GET' : 'POST',
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeout),
      });
      lastFetchError = null;
      break;
    } catch (fetchErr) {
      lastFetchError = fetchErr;
      if (attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
      }
    }
  }
  if (lastFetchError) throw lastFetchError;
  if (response.status === 204) return null;
  const raw = await response.text();
  if (!response.ok) {
    throw new Error(`MoveEdu respondeu HTTP ${response.status} em ${new URL(url).pathname}`);
  }
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (_error) {
    return raw.replace(/^"|"$/g, '');
  }
}

function normalizeEnvironment(value) {
  const environment = String(value || 'Producao').trim().toLowerCase();
  if (environment === 'hml' || environment === 'homologacao' || environment === 'homologação') return 'https://api_hml.moveedu.com.br';
  if (environment === 'beta') return 'https://api-beta.moveedu.com.br';
  return process.env.MOVEEDU_BASE_URL || DEFAULT_BASE_URL;
}

async function loginMoveEdu(usernameInput, password, environment) {
  const username = String(usernameInput || '').trim().toUpperCase();
  const match = username.match(/^([A-HSTUVWXYZ])(\d+)$/);
  if (!match || !password) throw new Error('Informe um código MoveEdu válido e a senha.');

  const [, prefix, digits] = match;
  const code = Number(digits);
  if (!Number.isSafeInteger(code) || code <= 0) throw new Error('Código MoveEdu inválido.');

  const isEmployee = 'ABCDEFGH'.includes(prefix);
  const baseUrl = normalizeEnvironment(environment).replace(/\/$/, '');
  const endpoints = isEmployee
    ? ['LoginFranquia/RealizarLoginColaborador', 'LoginRegiao/RealizarLoginColaborador', 'LoginFranchising/RealizarLoginColaborador']
    : ['LoginFranquia/RealizarLoginFranqueado'];
  let login = null;
  let lastError = null;

  for (const endpoint of endpoints) {
    const body = isEmployee
      ? { CharLogin: prefix, CodigoColaborador: code, SenhaColaborador: password, CodigoUsuarioAutenticacao: 1 }
      : { CharLogin: prefix, CodigoFranqueado: code, SenhaFranqueado: password, CodigoUsuarioAutenticacao: 1 };
    try {
      login = await requestJson(`${baseUrl}/${endpoint}`, { body, timeout: 30000 });
      if (field(field(login, 'Autenticacao'), 'AccessKey')) break;
    } catch (error) {
      lastError = error;
      if (endpoint === endpoints[0] || !isEmployee) throw error;
    }
  }

  const auth = field(login, 'Autenticacao');
  const accessKey = field(auth, 'AccessKey');
  const sessionPassword = field(auth, 'Password');
  if (!login || !accessKey || !sessionPassword) {
    throw lastError || new Error('Usuário ou senha recusados pelo MoveEdu.');
  }

  const franchises = franchiseList(login);
  if (!franchises.length) throw new Error('O login MoveEdu não retornou nenhuma franquia autorizada.');

  return {
    username,
    nome: String(field(login, 'NomePessoa', 'NomeUsuario') || username),
    baseUrl,
    accessKey: String(accessKey),
    password: String(sessionPassword),
    franchises,
  };
}

function apiUrl(session, relativePath, baseUrl = session.apiBaseUrl || session.baseUrl) {
  return `${String(baseUrl).replace(/\/$/, '')}/${relativePath.replace(/^\//, '')}`;
}

async function moveEduGet(session, relativePath, baseUrl, timeout = 25000) {
  return requestJson(apiUrl(session, relativePath, baseUrl), {
    accessKey: session.accessKey,
    password: session.password,
    timeout,
  });
}

async function resolveFranchiseApi(session, franchiseId) {
  try {
    const resolved = await moveEduGet(session, `LoginFranquia/ObterUrlApi?codigoFranquia=${franchiseId}`, session.baseUrl);
    const url = typeof resolved === 'string' ? resolved : String(resolved || '');
    if (/^https?:\/\//i.test(url)) session.apiBaseUrl = url.replace(/\/$/, '');
  } catch (_error) {
    // A API padrão permanece como fallback quando o serviço de resolução da URL não responde.
  }
}

function monthParts(value) {
  if (!value) return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
      const timeMatch = trimmed.match(/T(\d{2}):(\d{2})(?::(\d{2}))?/);
      return {
        year: Number(isoMatch[1]),
        month: Number(isoMatch[2]),
        day: Number(isoMatch[3]),
        hour: timeMatch ? Number(timeMatch[1]) : 0,
        minute: timeMatch ? Number(timeMatch[2]) : 0,
        second: timeMatch && timeMatch[3] ? Number(timeMatch[3]) : 0,
      };
    }
    const brMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (brMatch) {
      return { year: Number(brMatch[3]), month: Number(brMatch[2]), day: Number(brMatch[1]), hour: 0, minute: 0, second: 0 };
    }
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? null
    : {
        year: date.getFullYear(),
        month: date.getMonth() + 1,
        day: date.getDate(),
        hour: date.getHours(),
        minute: date.getMinutes(),
        second: date.getSeconds(),
      };
}

function dateInMonth(value, month, year) {
  const parts = monthParts(value);
  return Boolean(parts && parts.month === Number(month) && parts.year === Number(year));
}

function isDateAfterMonth(value, month, year) {
  const parts = monthParts(value);
  if (!parts) return false;
  return parts.year > Number(year) || (parts.year === Number(year) && parts.month > Number(month));
}

function monthDateBounds(month, year) {
  const m = Number(month);
  const y = Number(year);
  const lastDay = new Date(y, m, 0).getDate();
  const mm = String(m).padStart(2, '0');
  const dd = String(lastDay).padStart(2, '0');
  return {
    startDate: `${y}-${mm}-01`,
    endDate: `${y}-${mm}-${dd}`,
  };
}

function text(value, fallback = '') {
  if (value === undefined || value === null) return fallback;
  const str = String(value).trim();
  return str.length > 0 ? str : fallback;
}

function numeric(value, fallback = 0) {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function roundTwoDecimals(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function isoDate(value) {
  const date = value ? new Date(value) : new Date();
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

function timeText(value) {
  if (!value) return '00:00:00';
  const raw = String(value).trim();
  const match = raw.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!match) return '00:00:00';
  const hh = match[1].padStart(2, '0');
  const mm = match[2].padStart(2, '0');
  const ss = (match[3] || '00').padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function buildDateTimeAndSlotKey(dateValue, explicitTimeValue) {
  const parts = monthParts(dateValue);
  if (!parts) return { date: new Date(0), slotKey: 'invalid' };
  const resolvedTime = explicitTimeValue != null && String(explicitTimeValue).trim() !== ''
    ? timeText(explicitTimeValue)
    : `${String(parts.hour || 0).padStart(2, '0')}:${String(parts.minute || 0).padStart(2, '0')}:${String(parts.second || 0).padStart(2, '0')}`;
  const [hh, mm, ss] = resolvedTime.split(':').map((n) => Number(n) || 0);
  const date = new Date(parts.year, parts.month - 1, parts.day, hh, mm, ss);
  const dateKey = `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
  return { date, slotKey: `${dateKey}|${resolvedTime}` };
}

const WEEKDAYS = ['Domingo', 'Segunda-Feira', 'Terça-Feira', 'Quarta-Feira', 'Quinta-Feira', 'Sexta-Feira', 'Sábado'];

function statusName(code) {
  return ({
    1: 'Ativo',
    2: 'Concluído',
    3: 'Cancelado',
    4: 'Inativo',
    5: 'Inativo/Desistente',
  })[Number(code)] || 'Inativo/Desistente';
}

function availableLessons(month, year, now = new Date(), packageTarget = DEFAULT_PACKAGE_LESSONS) {
  const target = Number.isFinite(Number(packageTarget)) && Number(packageTarget) > 0
    ? Math.floor(Number(packageTarget))
    : DEFAULT_PACKAGE_LESSONS;
  const lessonsPerWeek = target / 4;

  if (Number(month) !== now.getMonth() + 1 || Number(year) !== now.getFullYear()) {
    return { week: 4, lessons: target, isCurrentMonth: false };
  }

  let first = new Date(now.getFullYear(), now.getMonth(), 1);
  let monday = (8 - first.getDay()) % 7;
  first.setDate(first.getDate() + monday);
  if (now.getDate() <= first.getDate()) {
    first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    monday = (8 - first.getDay()) % 7;
    first.setDate(first.getDate() + monday);
  }
  const week = Math.max(1, Math.min(4, Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - first) / 604800000) + 1));
  return {
    week,
    lessons: roundTwoDecimals(week * lessonsPerWeek),
    isCurrentMonth: true,
  };
}

function estimate(lessons, available) {
  const count = numeric(lessons, 0);
  if (count <= 0) return 'Não realizou aula no mês';
  const diff = count - numeric(available, DEFAULT_PACKAGE_LESSONS);
  if (diff === 0) return 'Dentro do estimado';
  if (diff === 1) return 'Acima do estimado';
  if (diff === -1) return 'Abaixo do estimado';
  return diff > 1 ? 'Muito acima do estimado' : 'Muito abaixo do estimado';
}

/**
 * Calcula com precisão decimal e separação estrita:
 * - qtdAulaRealizadaRecebida: inteiro bruto recebido da fonte externa MoveEdu (sem teto)
 * - qtdAulaPrevistaPacote: meta de aulas do pacote (padrão 8 quando não informado, mas parametrizável)
 * - qtdAulaRealizada: quantidade aplicada ao pacote [0..qtdAulaPrevistaPacote] (compatível com HUB e UI)
 * - qtdAulaExtra: excedente acima de qtdAulaPrevistaPacote
 * - percentualPacote: ((qtdAulaRealizadaRecebida / qtdAulaPrevistaPacote) * 100) limitado a [0, 100] com 2 casas decimais
 */
function calcularMetricasPacote({ qtdAulaRealizadaRecebida, qtdAulaPrevistaPacote = DEFAULT_PACKAGE_LESSONS } = {}) {
  const parsedRecebida = Number(qtdAulaRealizadaRecebida);
  const recebida = Number.isFinite(parsedRecebida) && parsedRecebida > 0
    ? Math.floor(parsedRecebida)
    : 0;

  const parsedPrevista = Number(qtdAulaPrevistaPacote);
  const prevista = Number.isFinite(parsedPrevista) && parsedPrevista > 0
    ? Math.floor(parsedPrevista)
    : DEFAULT_PACKAGE_LESSONS;

  const qtdAulaRealizada = Math.min(prevista, recebida);
  const qtdAulaExtra = Math.max(0, recebida - prevista);

  const rawPercent = (recebida / prevista) * 100.0;
  const clampedPercent = rawPercent > 100.0 ? 100.0 : (rawPercent < 0.0 ? 0.0 : rawPercent);
  const percentualPacote = roundTwoDecimals(clampedPercent);

  return {
    qtdAulaRealizadaRecebida: recebida,
    qtdAulaPrevistaPacote: prevista,
    qtdAulaRealizada,
    qtdAulaExtra,
    percentualPacote,
  };
}

function pickValidPhone(...candidates) {
  let fallback = '';
  for (const candidate of candidates) {
    const raw = text(candidate);
    if (!raw) continue;
    const digits = raw.replace(/\D/g, '');
    if (digits.length >= 10) {
      // Prioriza celular (terceiro dígito 9 após DDD, ou 55 + DDD + 9)
      const local = digits.startsWith('55') && digits.length >= 12 ? digits.slice(2) : digits;
      if (local.length === 11 && local[2] === '9') {
        return raw;
      }
      if (!fallback) fallback = raw;
    }
  }
  return fallback;
}

function extractPhonesFromScreen(screen, prevPhones = null) {
  const contratoAvancado = field(screen, 'ContratoAvancado') || {};
  const dadosContrato = field(contratoAvancado, 'DadosContrato') || {};
  const student = field(screen, 'AlunoPessoa') || {};
  const studentPessoa = field(student, 'Pessoa') || field(student, 'Aluno') || {};
  const contatoView = field(screen, 'ContatoView') || {};
  const contato = field(screen, 'Contato') || {};
  const respLegal = field(contratoAvancado, 'ResponsavelLegal', 'ResponsavelLegalPessoa') || field(screen, 'ResponsavelPessoa') || {};
  const respLegalPessoa = field(respLegal, 'Pessoa') || respLegal || {};
  const respFin = field(contratoAvancado, 'ResponsavelFinanceiro', 'ResponsavelFinanceiroPessoa') || {};
  const respFinPessoa = field(respFin, 'Pessoa') || respFin || {};

  const telefoneAluno = pickValidPhone(
    field(studentPessoa, 'TelefoneCelular'),
    field(studentPessoa, 'Celular'),
    field(contatoView, 'TelefoneCelular', 'Celular', 'Telefone1', 'Telefone2', 'Telefone'),
    field(contato, 'TelefoneCelular', 'Celular', 'Telefone1', 'Telefone2', 'Telefone'),
    field(dadosContrato, 'TelefoneCelular', 'TelefoneAluno', 'Celular', 'Telefone'),
    field(studentPessoa, 'TelefoneResidencial'),
    field(studentPessoa, 'TelefoneComercial'),
    prevPhones?.telefoneAluno
  );

  const telefoneResponsavel = pickValidPhone(
    field(respLegalPessoa, 'TelefoneCelular', 'Celular', 'Telefone1', 'TelefoneResidencial', 'Telefone'),
    field(respFinPessoa, 'TelefoneCelular', 'Celular', 'Telefone1', 'TelefoneResidencial', 'Telefone'),
    field(dadosContrato, 'TelefoneResponsavel', 'CelularResponsavel'),
    field(contatoView, 'Telefone2', 'Telefone1'),
    field(contato, 'Telefone2', 'Telefone1'),
    prevPhones?.telefoneResponsavel
  );

  return { telefoneAluno, telefoneResponsavel };
}

function calcularPorcentagemPresenca({ presencas, faltas, reposicoes } = {}) {
  const p = Math.max(0, Math.floor(numeric(presencas, 0)));
  const f = Math.max(0, Math.floor(numeric(faltas, 0)));
  const r = Math.max(0, Math.floor(numeric(reposicoes, 0)));
  const faltasNaoRepostas = Math.max(0, f - r);
  const denominator = p + faltasNaoRepostas;

  if (p <= 0 || denominator <= 0) return 0;
  const rawPct = (p / denominator) * 100.0;
  return roundTwoDecimals(Math.min(100.0, Math.max(0.0, rawPct)));
}

const REGRAS_BASE_VERSAO = 2;

function normalizePlainText(value) {
  return text(value)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function isEnglishLabel(value) {
  const norm = normalizePlainText(value);
  if (!norm) return false;
  return (
    norm === 'ingles' ||
    norm.includes('ingles') ||
    norm.includes('annual book') ||
    norm.includes('english')
  );
}

function isEnglishSubject(subject) {
  if (!subject || typeof subject !== 'object') return false;
  const classification = normalizePlainText(field(subject, 'Classificacao'));
  if (classification === 'ingles' || classification.includes('ingles')) return true;
  return isEnglishLabel(field(subject, 'NomeMateria'));
}

function isRoboticsLabel(value) {
  const norm = normalizePlainText(value);
  if (!norm) return false;
  return norm === 'robotica' || norm.includes('robotica');
}

function isRoboticsSubject(subject) {
  if (!subject || typeof subject !== 'object') return false;
  const classification = normalizePlainText(field(subject, 'Classificacao'));
  if (classification === 'robotica' || classification.includes('robotica')) return true;
  return isRoboticsLabel(field(subject, 'NomeMateria'));
}

function isDinamicaCourseLabel(value) {
  return normalizePlainText(value).includes('dinamica');
}

function isFutureRenewalLabel(value) {
  const norm = normalizePlainText(value);
  if (!norm) return false;
  return (
    norm.includes('renovacao futura') ||
    norm.includes('inicio futuro') ||
    (norm.includes('renovacao') && norm.includes('futur'))
  );
}

function isSubjectValidBase(subject, freeSubjects = new Map()) {
  if (!subject || typeof subject !== 'object') return false;
  const subjectId = Number(field(subject, 'CodigoMateria') || 0);
  const free = freeSubjects.get(subjectId) === true;
  const degustacao = String(field(subject, 'Degustacao') || 'N').trim().toUpperCase() === 'S';
  const status = Number(field(subject, 'CodigoStatus') || 1);
  if (status === 3) return false; // Matéria cancelada não contabiliza
  return !free && !degustacao;
}

function isSubjectEligible(subject, freeSubjects = new Map()) {
  return isSubjectValidBase(subject, freeSubjects) && !isEnglishSubject(subject);
}

function isInactiveStatus(statusCode, statusDescription = '') {
  const code = Number(statusCode);
  if (code === 4 || code === 5) return true;
  const norm = normalizePlainText(statusDescription);
  return norm.includes('inativo') || norm.includes('desistente') || norm.includes('suspenso');
}

function isEstimateOnTrack(estimativa = '') {
  return [
    'Dentro do estimado',
    'Acima do estimado',
    'Muito acima do estimado',
  ].includes(text(estimativa));
}

function resolveDiscountReason({ ehRenovacaoFutura, ehIngles, ehRobotica, isNew }) {
  if (ehRenovacaoFutura) return 'Renovação futura';
  if (ehIngles) return 'Inglês';
  if (ehRobotica) return 'Robótica';
  if (isNew) return 'Matrícula no mês';
  return null;
}

function normalizeLegacyCompiledItem(item) {
  if (!item || typeof item !== 'object') return item;
  const alunoNovo = item.alunoNovo === 'Sim' ? 'Sim' : 'Não';
  const isNew = alunoNovo === 'Sim';
  const ehInativo = Boolean(item.ehInativo || isInactiveStatus(item.codigoStatusContrato, item.statusContrato));
  const ehIngles = Boolean(
    item.ehIngles ||
    isEnglishLabel(item.formacao) ||
    (!isDinamicaCourseLabel(item.formacao) && isEnglishLabel(item.cursos)) ||
    normalizePlainText(item.estimativaConclusaoAulas).includes('ingles')
  );
  const cursosList = String(item.cursos || '')
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean);
  const ehRobotica = Boolean(
    !ehIngles && (
      item.ehRobotica ||
      isRoboticsLabel(item.formacao) ||
      isRoboticsLabel(item.tipoContrato) ||
      (!isDinamicaCourseLabel(item.formacao) && cursosList.length > 0 && cursosList.every((c) => isRoboticsLabel(c))) ||
      normalizePlainText(item.estimativaConclusaoAulas).includes('robotica')
    )
  );
  const ehRenovacaoFutura = Boolean(
    item.ehRenovacaoFutura ||
    isFutureRenewalLabel(item.tipoContrato) ||
    isFutureRenewalLabel(item.statusContrato) ||
    isFutureRenewalLabel(item.statusFormacao) ||
    isFutureRenewalLabel(item.formacao) ||
    isFutureRenewalLabel(item.estimativaConclusaoAulas)
  );
  const ehDescontadoBase = Boolean(ehIngles || ehRobotica || ehRenovacaoFutura);
  const motivoDescontoBase = resolveDiscountReason({ ehRenovacaoFutura, ehIngles, ehRobotica, isNew });

  const prevista = numeric(item.qtdAulaPrevistaPacote, DEFAULT_PACKAGE_LESSONS) > 0
    ? numeric(item.qtdAulaPrevistaPacote, DEFAULT_PACKAGE_LESSONS)
    : DEFAULT_PACKAGE_LESSONS;

  if (ehInativo) {
    const estimativaInativo = ehDescontadoBase
      ? `Descontado (${motivoDescontoBase})`
      : (item.estimativaConclusaoAulas && !normalizePlainText(item.estimativaConclusaoAulas).includes('ingles')
          ? item.estimativaConclusaoAulas
          : 'Inativo/Desistente');
    return {
      ...item,
      alunoNovo,
      ehInativo: true,
      ehIngles,
      ehRobotica,
      ehRenovacaoFutura,
      ehDescontadoBase,
      motivoDescontoBase,
      foraDaBase: Boolean(isNew || ehDescontadoBase),
      emDiaPacote: false,
      qtdAulaRealizadaRecebida: 0,
      qtdAulaPrevistaPacote: prevista,
      qtdAulaRealizada: 0,
      qtdAulaExtra: 0,
      percentualPacote: 0,
      estimativaConclusaoAulas: estimativaInativo,
      origemQtdAula: item.origemQtdAula || 'Contrato Inativo',
    };
  }

  if (ehDescontadoBase) {
    const veioDeRegraAntigaIngles = String(item.origemQtdAula || '').startsWith('Regra Inglês');
    const recebidaBruta = veioDeRegraAntigaIngles
      ? numeric(item.presencas, 0)
      : (item.qtdAulaRealizadaRecebida !== undefined
          ? numeric(item.qtdAulaRealizadaRecebida, 0)
          : numeric(item.qtdAulaRealizada, 0) + numeric(item.qtdAulaExtra, 0));
    const metricasDescontado = calcularMetricasPacote({
      qtdAulaRealizadaRecebida: recebidaBruta,
      qtdAulaPrevistaPacote: prevista,
    });
    const presencas = numeric(item.presencas, 0);
    const faltas = numeric(item.faltas, 0);
    const reposicoes = numeric(item.reposicoes, 0);
    const taxaPresenca = veioDeRegraAntigaIngles
      ? calcularPorcentagemPresenca({ presencas, faltas, reposicoes })
      : numeric(item.porcentagemPresenca, calcularPorcentagemPresenca({ presencas, faltas, reposicoes }));
    const labelDesconto = ehRenovacaoFutura
      ? 'Descontada (Renovação futura)'
      : (ehIngles ? 'Descontado (Inglês)' : 'Descontado (Robótica)');

    return {
      ...item,
      alunoNovo,
      ehInativo: false,
      ehIngles,
      ehRobotica,
      ehRenovacaoFutura,
      ehDescontadoBase: true,
      motivoDescontoBase,
      foraDaBase: true,
      emDiaPacote: false,
      deltaRetencao: 0,
      ...metricasDescontado,
      porcentagemPresenca: taxaPresenca,
      estimativaConclusaoAulas: isNew ? `Aluno novo (${motivoDescontoBase})` : labelDesconto,
      aulaSemanalRealizada: metricasDescontado.qtdAulaRealizada > 0 ? 'Sim' : 'Não',
      origemQtdAula: veioDeRegraAntigaIngles
        ? `Descontado da Base (${motivoDescontoBase})`
        : (item.origemQtdAula || `Descontado da Base (${motivoDescontoBase})`),
    };
  }

  const recebida = item.qtdAulaRealizadaRecebida !== undefined
    ? numeric(item.qtdAulaRealizadaRecebida, 0)
    : (numeric(item.qtdAulaRealizada, 0) > prevista
        ? numeric(item.qtdAulaRealizada, 0)
        : numeric(item.qtdAulaRealizada, 0) + numeric(item.qtdAulaExtra, 0));

  const metricas = calcularMetricasPacote({
    qtdAulaRealizadaRecebida: recebida,
    qtdAulaPrevistaPacote: prevista,
  });

  const emDia = !isNew && (
    isEstimateOnTrack(item.estimativaConclusaoAulas) ||
    metricas.qtdAulaRealizada >= metricas.qtdAulaPrevistaPacote
  );
  const deltaRetencao = Math.max(0, numeric(item.presencas, 0) - metricas.qtdAulaRealizadaRecebida);

  return {
    ...item,
    alunoNovo,
    ehInativo: false,
    ehIngles: false,
    ehRobotica: false,
    ehRenovacaoFutura: false,
    ehDescontadoBase: false,
    motivoDescontoBase,
    foraDaBase: isNew,
    emDiaPacote: emDia,
    deltaRetencao,
    ...metricas,
    origemQtdAula: item.origemQtdAula || 'Snapshot Anterior',
  };
}

function findMatchingSubject(eligibleSubjects, { ccmId, materiaId, materiaName }) {
  if (!eligibleSubjects.length) return null;
  if (ccmId > 0) {
    const byCcm = eligibleSubjects.find((s) => Number(field(s, 'CodigoContratoCursoMateria') || 0) === ccmId);
    if (byCcm) return byCcm;
  }
  if (materiaId > 0) {
    const byMat = eligibleSubjects.find((s) => Number(field(s, 'CodigoMateria') || 0) === materiaId);
    if (byMat) return byMat;
  }
  if (materiaName) {
    const lower = materiaName.toLowerCase();
    const byName = eligibleSubjects.find((s) => text(field(s, 'NomeMateria')).toLowerCase() === lower);
    if (byName) return byName;
  }
  return [...eligibleSubjects].sort((a, b) => numeric(field(a, 'Ordem'), 1) - numeric(field(b, 'Ordem'), 1))[0];
}

function resolveLessonScheduleType(dateParts, explicitKind, courseSchedules = []) {
  const kind = String(explicitKind || '').trim().toUpperCase();
  const matchesScheduleDate = (propName) => courseSchedules.some((schedule) => {
    const d = monthParts(field(schedule, propName));
    return d && dateParts && d.year === dateParts.year && d.month === dateParts.month && d.day === dateParts.day;
  });

  if (kind.startsWith('R') || matchesScheduleDate('DataReposicao')) return 'Reposição';
  if (kind.startsWith('E') || kind.startsWith('A') || matchesScheduleDate('DataAvulso')) return 'Avulso';
  return 'Normal';
}

/**
 * Extrai de forma determinística e idempotente as aulas realizadas de um ContratoCurso no mês/ano,
 * priorizando o endpoint acadêmico oficial (ObterRelatorioFicha) quando disponível para a franquia,
 * com fallback íntegro para PresencaFalta (preservando Data + Hora e vínculo exato de matéria).
 */
function extrairAulasRealizadasContratoCurso({
  contractId,
  contractCourseId,
  eligibleSubjects = [],
  fichaRows = [],
  courseFrequencies = [],
  courseSchedules = [],
  month,
  year,
  usarFicha = false,
}) {
  if (!eligibleSubjects.length) {
    return { classEntries: [], origemQtdAula: usarFicha ? 'ObterRelatorioFicha' : 'PresencaFalta' };
  }

  const eligibleCcmIds = new Set(
    eligibleSubjects.map((s) => Number(field(s, 'CodigoContratoCursoMateria') || 0)).filter((id) => id > 0)
  );

  if (usarFicha) {
    const seenKeys = new Set();
    const classEntries = [];

    for (const row of asArray(fichaRows)) {
      const rowCcId = Number(field(row, 'CodigoContratoCurso') || 0);
      const rowCcmId = Number(field(row, 'CodigoContratoCursoMateria') || 0);
      if (rowCcId > 0 && rowCcId !== contractCourseId) continue;
      if (rowCcmId > 0 && eligibleCcmIds.size > 0 && !eligibleCcmIds.has(rowCcmId)) continue;

      const degustacao = String(field(row, 'Degustacao') || 'N').trim().toUpperCase() === 'S';
      if (degustacao) continue;

      const freqFlag = text(field(row, 'Frequencia')).toUpperCase();
      if (freqFlag.startsWith('F') || freqFlag.includes('FALTA') || freqFlag.includes('CANCEL')) continue;

      const dateVal = field(row, 'DataPresenca', 'DataConclusao', 'DataRealizacao', 'DataAula');
      if (!dateVal || !dateInMonth(dateVal, month, year)) continue;

      const codigoAula = field(row, 'CodigoAula');
      const identificacaoAula = field(row, 'IdentificacaoAula');
      if (codigoAula == null && identificacaoAula == null && field(row, 'DataPresenca') == null) continue;

      const subject = findMatchingSubject(eligibleSubjects, {
        ccmId: rowCcmId,
        materiaId: Number(field(row, 'CodigoMateria') || 0),
        materiaName: text(field(row, 'NomeMateria', 'Materia')),
      });
      if (!subject) continue;

      const subjectCcmId = Number(field(subject, 'CodigoContratoCursoMateria') || rowCcmId || 0);
      const { date, slotKey } = buildDateTimeAndSlotKey(dateVal, field(row, 'Hora', 'HoraPresenca'));
      const lessonUniqueToken = codigoAula != null
        ? `cod:${codigoAula}`
        : (identificacaoAula != null ? `ident:${identificacaoAula}|${slotKey.slice(0, 10)}` : `slot:${slotKey}`);
      const dedupeKey = `${subjectCcmId}|${lessonUniqueToken}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      const dParts = monthParts(dateVal);
      classEntries.push({
        subjectId: subjectCcmId,
        subjectName: text(field(subject, 'NomeMateria'), text(field(row, 'NomeMateria'), 'Curso')),
        lessonNumber: identificacaoAula != null ? Number(identificacaoAula) : null,
        date,
        code: Number(codigoAula || identificacaoAula || seenKeys.size),
        origem: 'Ficha Acadêmica MoveEdu',
        type: resolveLessonScheduleType(dParts, field(row, 'Tipo'), courseSchedules),
      });
    }

    return { classEntries, origemQtdAula: 'ObterRelatorioFicha' };
  }

  // Fallback determinístico por PresencaFalta (corrigindo preservação de múltiplos horários no mesmo dia e vínculo de matéria)
  const seenCodes = new Set();
  const seenSlots = new Set();
  const classEntries = [];
  let syntheticCounter = Number(contractId || 1) * 10000;

  for (const frequency of asArray(courseFrequencies)) {
    const rawKind = text(field(frequency, 'PresencaOuFalta'), '').toUpperCase();
    if (!rawKind.startsWith('P')) continue; // Ignora faltas ('F'), cancelamentos ou vazios

    const dateValue = field(frequency, 'Data');
    if (!dateValue || !dateInMonth(dateValue, month, year)) continue;

    const ccmId = Number(field(frequency, 'CodigoContratoCursoMateria') || 0);
    if (ccmId > 0 && eligibleCcmIds.size > 0 && !eligibleCcmIds.has(ccmId)) continue;
    const materiaId = Number(field(frequency, 'CodigoMateria') || 0);
    const materiaName = text(field(frequency, 'Materia', 'NomeCurso'));
    const subject = findMatchingSubject(eligibleSubjects, { ccmId, materiaId, materiaName });
    if (!subject) continue;

    const subjectCcmId = Number(field(subject, 'CodigoContratoCursoMateria') || ccmId || 0);
    const explicitCode = field(frequency, 'Codigo');
    const { date, slotKey } = buildDateTimeAndSlotKey(dateValue, field(frequency, 'Hora'));

    if (explicitCode != null && String(explicitCode).trim() !== '') {
      const codeKey = `${subjectCcmId}|id:${explicitCode}`;
      if (seenCodes.has(codeKey)) continue;
      seenCodes.add(codeKey);
    }
    const compositeSlotKey = `${contractCourseId}|${slotKey}`;
    if (seenSlots.has(compositeSlotKey)) continue;
    seenSlots.add(compositeSlotKey);

    const dParts = monthParts(dateValue);
    classEntries.push({
      subjectId: subjectCcmId,
      subjectName: text(field(subject, 'NomeMateria'), materiaName || 'Curso'),
      lessonNumber: null,
      date,
      code: explicitCode != null ? Number(explicitCode) : (++syntheticCounter),
      origem: 'Frequência MoveEdu',
      type: resolveLessonScheduleType(dParts, field(frequency, 'Tipo'), courseSchedules),
    });
  }

  return { classEntries, origemQtdAula: 'PresencaFalta' };
}

function filterRecordsForCourse(records, { contractCourseId, isOnlyCourse, ccmIdsForCourse }) {
  return asArray(records).filter((rec) => {
    const recCcId = Number(field(rec, 'CodigoContratoCurso') || 0);
    if (recCcId > 0) return recCcId === contractCourseId;
    const recCcmId = Number(field(rec, 'CodigoContratoCursoMateria') || 0);
    if (recCcmId > 0 && ccmIdsForCourse.size > 0) return ccmIdsForCourse.has(recCcmId);
    return Boolean(isOnlyCourse);
  });
}

function countDistinctMonthFrequencies(monthFrequencies, predicate) {
  const keys = new Set();
  for (const frequency of asArray(monthFrequencies)) {
    if (!predicate(frequency)) continue;
    const explicit = field(frequency, 'Codigo');
    if (explicit != null && String(explicit).trim() !== '') {
      keys.add(`id:${explicit}`);
    } else {
      const { slotKey } = buildDateTimeAndSlotKey(field(frequency, 'Data'), field(frequency, 'Hora'));
      const pf = text(field(frequency, 'PresencaOuFalta')).toUpperCase().slice(0, 1);
      const tp = text(field(frequency, 'Tipo')).toUpperCase().slice(0, 1);
      keys.add(`slot:${slotKey}|${pf}|${tp}`);
    }
  }
  return keys.size;
}

function compilarContratoMoveEdu(item, {
  freeSubjects = new Map(),
  fichaByContract = new Map(),
  usarFicha = false,
  marcoAulasFormacoes = null,
  marcoAulasMaterias = null,
  month,
  year,
  now = new Date(),
  availability,
  qtdAulaPrevistaPadrao = DEFAULT_PACKAGE_LESSONS,
} = {}) {
  if (!item || !item.contractId) {
    return { compiledItems: [], detailedItems: [], marcoMaterias: {}, marcoFormacoes: {} };
  }

  const contractStatusCode = numeric(field(item.contractInfo, 'CodigoStatusContrato'), 1);
  const contractStatus = text(item.contractStatusDescription, statusName(contractStatusCode));
  const ehContratoInativo = isInactiveStatus(contractStatusCode, contractStatus);
  const tipoContratoDescricao = text(
    item.tipoContratoDescricao ||
    field(item.contractInfo, 'DescricaoTipoContrato', 'TipoContrato') ||
    field(item.dadosContratoAvancado, 'DescricaoTipoContrato', 'TipoContrato')
  );
  const contractStartRaw =
    field(item.contractInfo, 'DataInicial', 'DataInicio', 'DataInicioContrato', 'DataVigenciaInicial', 'DataPrimeiraAula') ||
    field(item.dadosContratoAvancado, 'DataInicial', 'DataInicio', 'DataVigenciaInicial');
  const contractStartsAfterMonth = Boolean(month && year && isDateAfterMonth(contractStartRaw, month, year));
  const contractIsFutureRenewalByLabel =
    isFutureRenewalLabel(tipoContratoDescricao) ||
    isFutureRenewalLabel(contractStatus);

  const validCourses = asArray(item.courses).filter((c) => Number(field(c, 'Codigo') || 0) > 0);
  const firstContractCourseId = Number(field(validCourses[0], 'Codigo') || 0);
  const isOnlyCourse = validCourses.length === 1;
  const contractFichaRows = fichaByContract.get(Number(item.contractId)) || asArray(item.fichaRows);

  const classifyCourseFlags = (course) => {
    const ccId = Number(field(course, 'Codigo') || 0);
    const courseNameRaw = text(field(course, 'NomeCurso'));
    const courseSubjects = asArray(item.subjects).filter((subject) => {
      const subCcId = Number(field(subject, 'CodigoContratoCurso') || 0);
      return subCcId > 0 ? subCcId === ccId : (isOnlyCourse || ccId === firstContractCourseId);
    });
    const eligibleSubjects = courseSubjects.filter((s) => isSubjectEligible(s, freeSubjects));
    const englishSubjects = courseSubjects.filter((s) => isSubjectValidBase(s, freeSubjects) && isEnglishSubject(s));
    const roboticsSubjects = courseSubjects.filter((s) => isSubjectValidBase(s, freeSubjects) && isRoboticsSubject(s));
    const courseIsEnglish =
      eligibleSubjects.length === 0 &&
      (englishSubjects.length > 0 || isEnglishLabel(courseNameRaw));
    const courseIsRobotics =
      !courseIsEnglish && (
        isRoboticsLabel(courseNameRaw) ||
        isRoboticsLabel(tipoContratoDescricao) ||
        (!isDinamicaCourseLabel(courseNameRaw) && eligibleSubjects.length > 0 && roboticsSubjects.length === eligibleSubjects.length)
      );
    const courseStartRaw = field(course, 'DataInicial', 'DataInicio', 'DataInicioCurso', 'DataPrevisaoInicio');
    const courseStartsAfterMonth = Boolean(month && year && isDateAfterMonth(courseStartRaw, month, year));
    const courseIsFutureRenewalByLabel =
      contractIsFutureRenewalByLabel ||
      isFutureRenewalLabel(field(course, 'DescricaoStatus')) ||
      isFutureRenewalLabel(courseNameRaw);

    return {
      courseSubjects,
      eligibleSubjects,
      englishSubjects,
      roboticsSubjects,
      courseNameRaw,
      courseIsEnglish,
      courseIsRobotics,
      courseStartsAfterMonth,
      courseIsFutureRenewalByLabel,
    };
  };

  const compiledItems = [];
  const detailedItems = [];
  const marcoMaterias = {};
  const marcoFormacoes = {};

  // Registra contadores acumulados do DBAcad (QtdAulasConcluidas) de cada matéria regular para o marco mensal
  for (const course of validCourses) {
    const ccId = Number(field(course, 'Codigo') || 0);
    if (!ccId) continue;
    const { eligibleSubjects: regSubjects, courseIsEnglish, courseIsRobotics } = classifyCourseFlags(course);
    if (courseIsEnglish || courseIsRobotics) continue;
    let somaConcluidas = 0;
    for (const s of regSubjects) {
      const ccmId = Number(field(s, 'CodigoContratoCursoMateria') || 0);
      const concluidas = Math.max(0, Math.floor(numeric(field(s, 'QtdAulasConcluidas'), 0)));
      if (ccmId > 0) marcoMaterias[String(ccmId)] = concluidas;
      somaConcluidas += concluidas;
    }
    if (regSubjects.length > 0) {
      marcoFormacoes[String(ccId)] = somaConcluidas;
    }
  }

  // Contratos Inativos / Desistentes entram na base fixa da abertura do mês com 0% concluído,
  // exceto quando o contrato é exclusivamente de Inglês, Robótica ou Renovação futura (que são descontados).
  if (ehContratoInativo) {
    const courseAnalyses = validCourses.map((c) => ({ course: c, ...classifyCourseFlags(c) }));
    const firstRegularAnalysis = courseAnalyses.find(
      (entry) => !entry.courseIsEnglish && !entry.courseIsRobotics && !entry.courseIsFutureRenewalByLabel
    );
    const chosenAnalysis = firstRegularAnalysis || courseAnalyses[0] || null;
    const primaryCourse = chosenAnalysis ? chosenAnalysis.course : (validCourses[0] || {});
    const primaryCcId = Number(field(primaryCourse, 'Codigo') || Number(item.contractId) * 10);
    const allValidSubjects = asArray(item.subjects).filter((s) => isSubjectValidBase(s, freeSubjects));

    const onlyDiscountedCourses = !firstRegularAnalysis;
    const hasEnglish = Boolean(
      onlyDiscountedCourses && (
        (chosenAnalysis && chosenAnalysis.courseIsEnglish) ||
        isEnglishLabel(field(primaryCourse, 'NomeCurso')) ||
        (allValidSubjects.length > 0 && allValidSubjects.every((s) => isEnglishSubject(s)))
      )
    );
    const hasRobotics = Boolean(
      onlyDiscountedCourses && !hasEnglish && (
        (chosenAnalysis && chosenAnalysis.courseIsRobotics) ||
        isRoboticsLabel(field(primaryCourse, 'NomeCurso')) ||
        isRoboticsLabel(tipoContratoDescricao) ||
        (!isDinamicaCourseLabel(field(primaryCourse, 'NomeCurso')) &&
          allValidSubjects.length > 0 &&
          allValidSubjects.every((s) => isRoboticsSubject(s)))
      )
    );
    const hasFutureRenewal = Boolean(
      onlyDiscountedCourses && (
        contractIsFutureRenewalByLabel ||
        (chosenAnalysis && chosenAnalysis.courseIsFutureRenewalByLabel) ||
        contractStartsAfterMonth ||
        (chosenAnalysis && chosenAnalysis.courseStartsAfterMonth)
      )
    );
    const ehDescontadoBase = Boolean(hasEnglish || hasRobotics || hasFutureRenewal);
    const isNew = Boolean(item.isNewStudent);
    const motivoDescontoBase = resolveDiscountReason({
      ehRenovacaoFutura: hasFutureRenewal,
      ehIngles: hasEnglish,
      ehRobotica: hasRobotics,
      isNew,
    });

    const subjectNames = [...new Set(allValidSubjects.map((s) => text(field(s, 'NomeMateria')).trim()).filter(Boolean))];

    const monthFrequencies = asArray(item.presences).filter((f) => dateInMonth(field(f, 'Data'), month, year));
    const attendance = countDistinctMonthFrequencies(
      monthFrequencies,
      (f) => text(field(f, 'PresencaOuFalta'), '').toUpperCase().startsWith('P')
    );
    const absences = countDistinctMonthFrequencies(
      monthFrequencies,
      (f) => text(field(f, 'PresencaOuFalta'), '').toUpperCase().startsWith('F')
    );
    const replacements = countDistinctMonthFrequencies(
      monthFrequencies,
      (f) =>
        text(field(f, 'PresencaOuFalta'), '').toUpperCase().startsWith('P') &&
        text(field(f, 'Tipo'), '').toUpperCase().startsWith('R')
    );
    const fixedSchedules = asArray(item.schedules).filter((s) => !field(s, 'DataReposicao') && !field(s, 'DataAvulso'));
    const days = [...new Set(fixedSchedules.map((s) => {
      const day = Number(field(s, 'DiaDaSemana'));
      return Number.isInteger(day) && WEEKDAYS[day] ? WEEKDAYS[day] : text(field(s, 'DiaDaSemanaTexto'));
    }).filter(Boolean))];
    const times = [...new Set(fixedSchedules.map((s) => timeText(field(s, 'HoraInicio'))).filter(Boolean))];
    const packageTarget = numeric(field(primaryCourse, 'QtdAulaPrevistaPacote'), qtdAulaPrevistaPadrao);

    compiledItems.push({
      contratoCurso: primaryCcId,
      contrato: item.contractId,
      codigoStatusContrato: contractStatusCode,
      statusContrato: contractStatus || 'Inativo/Desistente',
      tipoContrato: tipoContratoDescricao || 'Normal',
      educador: text(item.teacher, 'Sem educador'),
      aluno: text(item.studentName, `Aluno #${item.contractId}`),
      alunoNovo: isNew ? 'Sim' : 'Não',
      ehIngles: hasEnglish,
      ehRobotica: hasRobotics,
      ehRenovacaoFutura: hasFutureRenewal,
      ehDescontadoBase,
      motivoDescontoBase,
      ehInativo: true,
      ehBolsista: Boolean(item.ehBolsista),
      foraDaBase: Boolean(isNew || ehDescontadoBase),
      emDiaPacote: false,
      deltaRetencao: 0,
      percentualPacote: 0,
      qtdAulaRealizada: 0,
      qtdAulaRealizadaRecebida: 0,
      qtdAulaPrevistaPacote: packageTarget,
      qtdAulaExtra: 0,
      origemQtdAula: 'Contrato Inativo',
      formacao: text(field(primaryCourse, 'NomeCurso'), 'Contrato Inativo'),
      codigoStatusFormacao: numeric(field(primaryCourse, 'CodigoStatus'), 4),
      statusFormacao: text(field(primaryCourse, 'DescricaoStatus'), 'Inativo'),
      cursos: subjectNames.join(', '),
      diasAgendamento: days.join(', '),
      horasAgendamento: times.join(', '),
      qtdAgendamento: 0,
      estimativaConclusaoAulas: ehDescontadoBase ? `Descontado (${motivoDescontoBase})` : 'Inativo/Desistente',
      aulaSemanalRealizada: 'Não',
      presencas: attendance,
      faltas: absences,
      reposicoes: replacements,
      porcentagemPresenca: calcularPorcentagemPresenca({ presencas: attendance, faltas: absences, reposicoes: replacements }),
      telefoneAluno: text(item.telefoneAluno),
      telefoneResponsavel: text(item.telefoneResponsavel),
    });

    return { compiledItems, detailedItems, marcoMaterias, marcoFormacoes };
  }

  for (const course of validCourses) {
    const contractCourseId = Number(field(course, 'Codigo') || 0);
    if (!contractCourseId) continue;

    const {
      courseSubjects,
      eligibleSubjects,
      englishSubjects,
      roboticsSubjects,
      courseNameRaw,
      courseIsEnglish,
      courseIsRobotics,
      courseStartsAfterMonth,
      courseIsFutureRenewalByLabel,
    } = classifyCourseFlags(course);

    const ccmIdsForCourse = new Set(
      courseSubjects.map((s) => Number(field(s, 'CodigoContratoCursoMateria') || 0)).filter((id) => id > 0)
    );

    const courseSchedules = filterRecordsForCourse(item.schedules, {
      contractCourseId,
      isOnlyCourse,
      ccmIdsForCourse,
    });
    const courseFrequencies = filterRecordsForCourse(item.presences, {
      contractCourseId,
      isOnlyCourse,
      ccmIdsForCourse,
    });

    const statusCode = numeric(field(course, 'CodigoStatus'), 1);

    const monthFrequencies = courseFrequencies.filter((f) => dateInMonth(field(f, 'Data'), month, year));
    const attendance = countDistinctMonthFrequencies(
      monthFrequencies,
      (f) => text(field(f, 'PresencaOuFalta'), '').toUpperCase().startsWith('P')
    );
    const absences = countDistinctMonthFrequencies(
      monthFrequencies,
      (f) => text(field(f, 'PresencaOuFalta'), '').toUpperCase().startsWith('F')
    );
    const replacements = countDistinctMonthFrequencies(
      monthFrequencies,
      (f) =>
        text(field(f, 'PresencaOuFalta'), '').toUpperCase().startsWith('P') &&
        text(field(f, 'Tipo'), '').toUpperCase().startsWith('R')
    );

    const fixedSchedules = courseSchedules.filter((s) => !field(s, 'DataReposicao') && !field(s, 'DataAvulso'));
    const days = [...new Set(fixedSchedules.map((s) => {
      const day = Number(field(s, 'DiaDaSemana'));
      return Number.isInteger(day) && WEEKDAYS[day] ? WEEKDAYS[day] : text(field(s, 'DiaDaSemanaTexto'));
    }).filter(Boolean))];
    const times = [...new Set(fixedSchedules.map((s) => timeText(field(s, 'HoraInicio'))).filter(Boolean))];
    const qtdAgendamento = fixedSchedules.reduce(
      (sum, s) => sum + Math.max(1, Math.floor(numeric(field(s, 'QtdAula'), 1))),
      0
    );
    const attendanceRate = calcularPorcentagemPresenca({
      presencas: attendance,
      faltas: absences,
      reposicoes: replacements,
    });

    // Regra oficial da abertura do mês: Inglês e Robótica são descontados da base (não entram na Base Fixa nem em Em Dia)
    if (courseIsEnglish || courseIsRobotics) {
      if (statusCode !== 1) continue;
      const packageTarget = numeric(field(course, 'QtdAulaPrevistaPacote'), qtdAulaPrevistaPadrao);
      const metricasDescontado = calcularMetricasPacote({
        qtdAulaRealizadaRecebida: attendance,
        qtdAulaPrevistaPacote: packageTarget,
      });
      const discountedSourceSubjects = courseIsEnglish ? englishSubjects : roboticsSubjects;
      const subjectNames = [...new Set(discountedSourceSubjects.map((s) => text(field(s, 'NomeMateria')).trim()).filter(Boolean))];
      const isNew = Boolean(item.isNewStudent);
      const isFuture = Boolean(courseIsFutureRenewalByLabel || ((contractStartsAfterMonth || courseStartsAfterMonth) && attendance === 0));
      const motivoDescontoBase = resolveDiscountReason({
        ehRenovacaoFutura: isFuture,
        ehIngles: courseIsEnglish,
        ehRobotica: courseIsRobotics,
        isNew,
      });
      const fallbackCourseLabel = courseIsEnglish ? 'Inglês' : 'Robótica';

      compiledItems.push({
        contratoCurso: contractCourseId,
        contrato: item.contractId,
        codigoStatusContrato: contractStatusCode,
        statusContrato: contractStatus,
        tipoContrato: tipoContratoDescricao || 'Normal',
        educador: text(item.teacher, 'Sem educador'),
        aluno: text(item.studentName, `Aluno #${item.contractId}`),
        alunoNovo: isNew ? 'Sim' : 'Não',
        ehIngles: courseIsEnglish,
        ehRobotica: courseIsRobotics,
        ehRenovacaoFutura: isFuture,
        ehDescontadoBase: true,
        motivoDescontoBase,
        ehInativo: false,
        ehBolsista: Boolean(item.ehBolsista),
        foraDaBase: true,
        emDiaPacote: false,
        deltaRetencao: 0,
        ...metricasDescontado,
        origemQtdAula: `Descontado da Base (${fallbackCourseLabel})`,
        formacao: text(courseNameRaw, fallbackCourseLabel),
        codigoStatusFormacao: statusCode,
        statusFormacao: text(field(course, 'DescricaoStatus'), 'Ativo'),
        cursos: subjectNames.join(', ') || text(courseNameRaw, fallbackCourseLabel),
        diasAgendamento: days.join(', '),
        horasAgendamento: times.join(', '),
        qtdAgendamento,
        estimativaConclusaoAulas: isNew ? `Aluno novo (${fallbackCourseLabel})` : `Descontado (${fallbackCourseLabel})`,
        aulaSemanalRealizada: metricasDescontado.qtdAulaRealizada > 0 ? 'Sim' : 'Não',
        presencas: attendance,
        faltas: absences,
        reposicoes: replacements,
        porcentagemPresenca: attendanceRate,
        telefoneAluno: text(item.telefoneAluno),
        telefoneResponsavel: text(item.telefoneResponsavel),
      });
      continue;
    }

    if (!eligibleSubjects.length) {
      if (courseIsFutureRenewalByLabel && statusCode === 1) {
        const packageTarget = numeric(field(course, 'QtdAulaPrevistaPacote'), qtdAulaPrevistaPadrao);
        const isNew = Boolean(item.isNewStudent);
        compiledItems.push({
          contratoCurso: contractCourseId,
          contrato: item.contractId,
          codigoStatusContrato: contractStatusCode,
          statusContrato: contractStatus,
          tipoContrato: tipoContratoDescricao || 'Renovação futura',
          educador: text(item.teacher, 'Sem educador'),
          aluno: text(item.studentName, `Aluno #${item.contractId}`),
          alunoNovo: isNew ? 'Sim' : 'Não',
          ehIngles: false,
          ehRobotica: false,
          ehRenovacaoFutura: true,
          ehDescontadoBase: true,
          motivoDescontoBase: 'Renovação futura',
          ehInativo: false,
          ehBolsista: Boolean(item.ehBolsista),
          foraDaBase: true,
          emDiaPacote: false,
          deltaRetencao: 0,
          percentualPacote: 0,
          qtdAulaRealizada: 0,
          qtdAulaRealizadaRecebida: 0,
          qtdAulaPrevistaPacote: packageTarget,
          qtdAulaExtra: 0,
          origemQtdAula: 'Descontado da Base (Renovação futura)',
          formacao: text(courseNameRaw, 'Renovação futura'),
          codigoStatusFormacao: statusCode,
          statusFormacao: text(field(course, 'DescricaoStatus'), 'Ativo'),
          cursos: text(courseNameRaw, 'Renovação futura'),
          diasAgendamento: days.join(', '),
          horasAgendamento: times.join(', '),
          qtdAgendamento,
          estimativaConclusaoAulas: 'Descontada (Renovação futura)',
          aulaSemanalRealizada: 'Não',
          presencas: attendance,
          faltas: absences,
          reposicoes: replacements,
          porcentagemPresenca: attendanceRate,
          telefoneAluno: text(item.telefoneAluno),
          telefoneResponsavel: text(item.telefoneResponsavel),
        });
      }
      continue;
    }

    const { classEntries, origemQtdAula: rawOrigemQtdAula } = extrairAulasRealizadasContratoCurso({
      contractId: item.contractId,
      contractCourseId,
      eligibleSubjects,
      fichaRows: contractFichaRows,
      courseFrequencies,
      courseSchedules,
      month,
      year,
      usarFicha,
    });

    const ccKey = String(contractCourseId);
    const hasMarcoMateria = Boolean(
      !usarFicha &&
      marcoAulasMaterias &&
      eligibleSubjects.some((s) =>
        Object.prototype.hasOwnProperty.call(marcoAulasMaterias, String(field(s, 'CodigoContratoCursoMateria') || 0))
      )
    );
    const hasMarcoFormacao = Boolean(
      !usarFicha &&
      marcoAulasFormacoes &&
      Object.prototype.hasOwnProperty.call(marcoAulasFormacoes, ccKey)
    );

    let qtdRecebida = classEntries.length;
    let origemQtdAula = rawOrigemQtdAula;

    if (hasMarcoMateria) {
      qtdRecebida = eligibleSubjects.reduce((acc, s) => {
        const idStr = String(field(s, 'CodigoContratoCursoMateria') || 0);
        const atual = Math.max(0, Math.floor(numeric(field(s, 'QtdAulasConcluidas'), 0)));
        const base = Object.prototype.hasOwnProperty.call(marcoAulasMaterias, idStr)
          ? Math.max(0, Math.floor(numeric(marcoAulasMaterias[idStr], 0)))
          : 0;
        return acc + Math.max(0, atual - base);
      }, 0);
      origemQtdAula = 'Evolução DBAcad (API)';
    } else if (hasMarcoFormacao) {
      const somaAtual = numeric(marcoFormacoes[ccKey], 0);
      const somaBase = Math.max(0, Math.floor(numeric(marcoAulasFormacoes[ccKey], 0)));
      qtdRecebida = Math.max(0, somaAtual - somaBase);
      origemQtdAula = 'Evolução DBAcad (API)';
    }

    const ehRenovacaoFutura = Boolean(
      courseIsFutureRenewalByLabel ||
      ((contractStartsAfterMonth || courseStartsAfterMonth) && qtdRecebida === 0 && attendance === 0)
    );

    // Regra SQL HUB: HAVING CC.CodigoStatus = 1 OR (CC.CodigoStatus <> 1 AND QtdAulaRealizada > 0)
    if (statusCode !== 1 && qtdRecebida <= 0 && !ehRenovacaoFutura) {
      continue;
    }

    const packageTarget = numeric(field(course, 'QtdAulaPrevistaPacote'), qtdAulaPrevistaPadrao);
    const metricasPacote = calcularMetricasPacote({
      qtdAulaRealizadaRecebida: qtdRecebida,
      qtdAulaPrevistaPacote: packageTarget,
    });

    const availObj = availability || availableLessons(month, year, now, metricasPacote.qtdAulaPrevistaPacote);
    const availableCount = typeof availObj === 'number' ? availObj : availObj.lessons;

    let completionEstimate = estimate(metricasPacote.qtdAulaRealizada, availableCount);
    let weeklyClassCompleted = metricasPacote.qtdAulaRealizada > 0 ? 'Sim' : 'Não';

    if (!ehRenovacaoFutura && availObj && availObj.isCurrentMonth && ['Abaixo do estimado', 'Muito abaixo do estimado'].includes(completionEstimate)) {
      const weekDay = now.getDay();
      const currentTime = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
      const futureSchedule = courseSchedules.some((schedule) => {
        const dateRep = field(schedule, 'DataReposicao');
        const dateAvul = field(schedule, 'DataAvulso');
        const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const active = (!dateRep && !dateAvul) ||
          (dateRep && new Date(dateRep) >= todayStart) ||
          (dateAvul && new Date(dateAvul) >= todayStart);
        const day = Number(field(schedule, 'DiaDaSemana'));
        const [h, m, s] = timeText(field(schedule, 'HoraFim')).split(':').map(Number);
        const hasNotPassed = weekDay < day || (weekDay === day && currentTime < h * 3600 + m * 60 + (s || 0));
        const daysAhead = (day - weekDay + 7) % 7;
        const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysAhead);
        return active && hasNotPassed && next.getMonth() === now.getMonth();
      });
      if (futureSchedule) {
        const prevWeekAvailable = Math.max(0, (availObj.week - 1) * (metricasPacote.qtdAulaPrevistaPacote / 4));
        completionEstimate = estimate(metricasPacote.qtdAulaRealizada, prevWeekAvailable);
        weeklyClassCompleted = 'Não';
      }
    }

    const courseName = text(courseNameRaw, 'Formação');
    const subjectNames = [...new Set(eligibleSubjects.map((s) => text(field(s, 'NomeMateria')).trim()).filter(Boolean))];
    const isNew = Boolean(item.isNewStudent);
    const ehDescontadoBase = ehRenovacaoFutura;
    const foraDaBase = Boolean(isNew || ehDescontadoBase);
    const motivoDescontoBase = resolveDiscountReason({
      ehRenovacaoFutura,
      ehIngles: false,
      ehRobotica: false,
      isNew,
    });
    const emDiaPacote = !foraDaBase && (
      isEstimateOnTrack(completionEstimate) ||
      metricasPacote.qtdAulaRealizada >= metricasPacote.qtdAulaPrevistaPacote
    );
    const deltaRetencao = ehDescontadoBase ? 0 : Math.max(0, attendance - metricasPacote.qtdAulaRealizadaRecebida);

    compiledItems.push({
      contratoCurso: contractCourseId,
      contrato: item.contractId,
      codigoStatusContrato: contractStatusCode,
      statusContrato: contractStatus,
      tipoContrato: tipoContratoDescricao || 'Normal',
      educador: text(item.teacher, 'Sem educador'),
      aluno: text(item.studentName, `Aluno #${item.contractId}`),
      alunoNovo: isNew ? 'Sim' : 'Não',
      ehIngles: false,
      ehRobotica: false,
      ehRenovacaoFutura,
      ehDescontadoBase,
      motivoDescontoBase,
      ehInativo: false,
      ehBolsista: Boolean(item.ehBolsista),
      foraDaBase,
      emDiaPacote,
      deltaRetencao,
      somaAulasConcluidasTotal: numeric(marcoFormacoes[ccKey], 0),
      percentualPacote: metricasPacote.percentualPacote,
      qtdAulaRealizada: metricasPacote.qtdAulaRealizada,
      qtdAulaRealizadaRecebida: metricasPacote.qtdAulaRealizadaRecebida,
      qtdAulaPrevistaPacote: metricasPacote.qtdAulaPrevistaPacote,
      qtdAulaExtra: metricasPacote.qtdAulaExtra,
      origemQtdAula: ehRenovacaoFutura ? 'Descontado da Base (Renovação futura)' : origemQtdAula,
      formacao: courseName,
      codigoStatusFormacao: statusCode,
      statusFormacao: text(field(course, 'DescricaoStatus'), statusCode === 1 ? 'Ativo' : 'Concluído'),
      cursos: subjectNames.join(', '),
      diasAgendamento: days.join(', '),
      horasAgendamento: times.join(', '),
      qtdAgendamento,
      estimativaConclusaoAulas: ehRenovacaoFutura ? 'Descontada (Renovação futura)' : completionEstimate,
      aulaSemanalRealizada: weeklyClassCompleted,
      presencas: attendance,
      faltas: absences,
      reposicoes: replacements,
      porcentagemPresenca: attendanceRate,
      telefoneAluno: text(item.telefoneAluno),
      telefoneResponsavel: text(item.telefoneResponsavel),
    });

    const perSubject = new Map();
    const orderedEntries = [...classEntries].sort(
      (a, b) => a.subjectName.localeCompare(b.subjectName, 'pt-BR') || a.date - b.date
    );
    for (const entry of orderedEntries) {
      const seq = (perSubject.get(entry.subjectId) || 0) + 1;
      perSubject.set(entry.subjectId, seq);
      detailedItems.push({
        contratoCurso: contractCourseId,
        contrato: item.contractId,
        aluno: text(item.studentName, `Aluno #${item.contractId}`),
        curso: entry.subjectName,
        aula: entry.lessonNumber != null ? entry.lessonNumber : seq,
        dataRegistro: isoDate(entry.date),
        dataMatricula: isoDate(item.matriculationDate),
        origem: entry.origem,
        tipoAula: entry.type,
      });
    }
  }

  return { compiledItems, detailedItems, marcoMaterias, marcoFormacoes };
}

function filtrarContratosElegiveisBase(contratosBase = [], contractsMap = null) {
  return asArray(contratosBase).filter((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    const key = String(entry.contrato || '');
    if (contractsMap && key && contractsMap.has(key)) {
      const items = contractsMap.get(key);
      return items.some((i) => !i.ehDescontadoBase);
    }
    return !(
      entry.eh_descontado_base ||
      entry.eh_ingles ||
      entry.eh_robotica ||
      entry.eh_renovacao_futura
    );
  });
}

function summarizeCompiledPacotes(compiledItems = [], options = {}) {
  const { baseMensal = null, indicadoresEducadoresDBAcad = null } = options;
  const normalized = asArray(compiledItems).map(normalizeLegacyCompiledItem);
  const sorted = [...normalized].sort((a, b) => String(a.aluno || '').localeCompare(String(b.aluno || ''), 'pt-BR'));
  const total = sorted.length;

  // Agrupamento por contrato para apuração exata da meta mensal sobre a Base Fixa da abertura do mês
  // Regras oficiais:
  // - Ativos na abertura do mês: Incluídos
  // - Inativos na abertura do mês: Incluídos
  // - Matrículas realizadas durante o mês: Excluídas
  // - Inglês / Robótica / Renovação futura: Descontados (em combos, ignora só a formação descontada)
  const contractsMap = new Map();
  for (const item of sorted) {
    const key = String(item.contrato || item.contratoCurso || '');
    if (!key) continue;
    if (!contractsMap.has(key)) contractsMap.set(key, []);
    contractsMap.get(key).push(item);
  }

  let totalContratosVeteranos = 0;
  let totalContratosNovos = 0;
  let totalNovosIngles = 0;
  let totalInglesDescontados = 0;
  let totalRoboticaDescontados = 0;
  let totalRenovacaoFuturaDescontados = 0;
  let totalDescontadosVeteranos = 0;
  let totalDinamicaVeteranosEmDia = 0;
  let totalInativosVeteranos = 0;
  let totalVeteranosAtrasadosAtivos = 0;
  let totalSemAulaVeteranosAtivos = 0;

  for (const items of contractsMap.values()) {
    const eligibleItems = items.filter((i) => !i.ehDescontadoBase);

    if (eligibleItems.length === 0) {
      const isNew = items.some((i) => i.alunoNovo === 'Sim');
      const hasEnglish = items.some((i) => i.ehIngles);
      const hasRobotics = items.some((i) => i.ehRobotica);
      const hasFutureRenewal = items.some((i) => i.ehRenovacaoFutura);

      if (isNew && !hasFutureRenewal) {
        totalContratosNovos += 1;
        if (hasEnglish) totalNovosIngles += 1;
      } else {
        totalDescontadosVeteranos += 1;
        if (hasFutureRenewal) {
          totalRenovacaoFuturaDescontados += 1;
        } else if (hasEnglish) {
          totalInglesDescontados += 1;
        } else if (hasRobotics) {
          totalRoboticaDescontados += 1;
        }
      }
      continue;
    }

    const isNew = eligibleItems.some((i) => i.alunoNovo === 'Sim');
    if (isNew) {
      totalContratosNovos += 1;
      continue;
    }

    totalContratosVeteranos += 1;

    const isInactive = eligibleItems.every((i) => i.ehInativo);
    if (isInactive) {
      totalInativosVeteranos += 1;
      continue;
    }

    const activeItems = eligibleItems.filter((i) => !i.ehInativo);
    const allEmDia = activeItems.length > 0 && activeItems.every((i) => i.emDiaPacote);
    if (allEmDia) {
      totalDinamicaVeteranosEmDia += 1;
    } else {
      totalVeteranosAtrasadosAtivos += 1;
      if (activeItems.every((i) => numeric(i.qtdAulaRealizada, 0) === 0)) {
        totalSemAulaVeteranosAtivos += 1;
      }
    }
  }

  const totalEmDiaNaBase = totalDinamicaVeteranosEmDia;
  const totalContratosDistintos = contractsMap.size;
  const overrideBase = numeric(baseMensal?.qtd_manual_override, 0);
  const storedBase = numeric(baseMensal?.total_base, 0);
  const hasBaseContratos = Array.isArray(baseMensal?.contratos) && baseMensal.contratos.length > 0;
  const baseContratosElegiveis = hasBaseContratos
    ? filtrarContratosElegiveisBase(baseMensal.contratos, contractsMap).length
    : 0;

  const totalBaseCalculada = hasBaseContratos
    ? baseContratosElegiveis
    : (storedBase > 0 ? storedBase : totalContratosVeteranos);

  const totalBaseFixa = overrideBase > 0 ? overrideBase : totalBaseCalculada;

  const percentualPacoteOficial = totalBaseFixa > 0
    ? roundTwoDecimals((totalEmDiaNaBase / totalBaseFixa) * 100)
    : 0;

  const itensNaBase = sorted.filter((item) => !item.foraDaBase);
  const mediaSimplesPercentualPacote = itensNaBase.length
    ? roundTwoDecimals(itensNaBase.reduce((sum, item) => sum + numeric(item.percentualPacote, 0), 0) / itensNaBase.length)
    : 0;

  const veteranosAtivos = sorted.filter((item) => !item.foraDaBase && !item.ehInativo);
  const mediaPercentualPresenca = veteranosAtivos.length
    ? roundTwoDecimals(veteranosAtivos.reduce((sum, item) => sum + numeric(item.porcentagemPresenca, 0), 0) / veteranosAtivos.length)
    : 0;

  return {
    sorted,
    summary: {
      totalFormacoes: total,
      totalContratosDistintos,
      totalBaseFixa,
      totalBaseCalculada,
      baseTravada: Boolean(baseMensal?.travada),
      origemBaseFixa: overrideBase > 0
        ? 'QUANTIDADE_MANUAL'
        : (baseMensal?.origem === 'QUANTIDADE_MANUAL' ? 'AUTO_PRIMEIRA_SYNC' : (baseMensal?.origem || 'DINAMICA_VETERANOS')),
      qtdManualOverride: overrideBase > 0 ? overrideBase : null,
      totalContratosVeteranos,
      totalEmDiaNaBase,
      totalDinamicaVeteranosEmDia,
      totalInglesVeteranos: 0,
      totalInglesDescontados,
      totalRoboticaDescontados,
      totalRenovacaoFuturaDescontados,
      totalDescontadosVeteranos,
      totalInativosVeteranos,
      totalVeteranosAtrasadosAtivos,
      totalVeteranosAtrasados: totalVeteranosAtrasadosAtivos + totalInativosVeteranos,
      totalAlunosNovos: totalContratosNovos,
      totalNovosIngles,
      totalRetencaoSala: veteranosAtivos.filter((item) => numeric(item.deltaRetencao, 0) > 0).length,
      totalPacotesConcluidos8Aulas: totalEmDiaNaBase,
      totalDentroOuAcimaEstimado: totalEmDiaNaBase,
      totalAbaixoOuMuitoAbaixo: totalVeteranosAtrasadosAtivos,
      totalSemAulaNoMes: totalSemAulaVeteranosAtivos + totalInativosVeteranos,
      percentualPacoteOficial,
      mediaPercentualPacote: percentualPacoteOficial,
      mediaSimplesPercentualPacote,
      mediaPercentualPresenca,
      regrasBaseVersao: REGRAS_BASE_VERSAO,
      ...(indicadoresEducadoresDBAcad ? { indicadoresEducadoresDBAcad } : {}),
    },
  };
}

async function mapLimit(items, limit, mapper) {
  const output = new Array(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = nextIndex++;
      if (index >= items.length) return;
      output[index] = await mapper(items[index], index);
    }
  });
  await Promise.all(workers);
  return output;
}

async function fetchFranchiseRelatorioFicha(session, franchiseId, month, year) {
  const { startDate, endDate } = monthDateBounds(month, year);
  const url = `ContratoCurso/ObterRelatorioFicha?codigoFranquia=${franchiseId}&codigoContrato=0&codigoAluno=0&codigoCurso=0&codigoMateria=0&dataInicial=${startDate}&dataFinal=${endDate}&situacaoContrato=0`;
  try {
    const rows = asArray(await moveEduGet(session, url, undefined, 6000));
    return rows;
  } catch (_error) {
    return [];
  }
}

async function fetchContractRelatorioFicha(session, franchiseId, contractId, month, year, timeout = 4500) {
  const { startDate, endDate } = monthDateBounds(month, year);
  const url = `ContratoCurso/ObterRelatorioFicha?codigoFranquia=${franchiseId}&codigoContrato=${contractId}&codigoAluno=0&codigoCurso=0&codigoMateria=0&dataInicial=${startDate}&dataFinal=${endDate}&situacaoContrato=0`;
  try {
    return asArray(await moveEduGet(session, url, undefined, timeout));
  } catch (_error) {
    return [];
  }
}

/**
 * Diagnóstico somente-leitura de um contrato específico (Etapa 1 do plano aprovado),
 * comparando lado a lado ObterRelatorioFicha, ObterLancamentoContrato e ObterPresencaFaltasPorContrato
 * sem gravar nem alterar nenhum dado no MongoDB.
 */
async function diagnoseContractLessons(session, franchiseId, contractId, month, year) {
  const franchise = session.franchises.find((item) => item.codigoFranquia === Number(franchiseId));
  if (!franchise) throw new Error('Esta franquia não está autorizada para o usuário MoveEdu conectado.');
  await resolveFranchiseApi(session, franchiseId);

  const query = new URLSearchParams({
    CodigoContrato: String(contractId),
    CodigoEmpresa: String(franchise.codigoEmpresa),
    CodigoFranquia: String(franchiseId),
  });

  const [screen, frequencies, fichaRows, lancamento] = await Promise.all([
    moveEduGet(session, `Contrato/PesquisarDadosTelaContrato?${query}`),
    moveEduGet(session, `PresencaFalta/ObterPresencaFaltasPorContrato?codigoContrato=${contractId}`).catch(() => []),
    fetchContractRelatorioFicha(session, franchiseId, contractId, month, year),
    moveEduGet(session, `LancamentoAvaliacao/ObterLancamentoContrato?codigoContrato=${contractId}&codigoFranquia=${franchiseId}&codigoEmpresa=${franchise.codigoEmpresa}`).catch(() => null),
  ]);

  const contractInfo = field(screen, 'Contrato') || field(field(screen, 'ContratoAvancado'), 'Contrato') || {};
  const student = field(screen, 'AlunoPessoa');
  const studentInfo = field(student, 'Pessoa') || field(student, 'Aluno') || {};
  const studentName = text(field(studentInfo, 'NomePessoaNomeFantasia'), `Contrato #${contractId}`);

  const baseItem = {
    contractId: Number(contractId),
    contractInfo,
    contractStatusDescription: field(field(field(screen, 'ContratoAvancado'), 'DadosContrato'), 'DescricaoStatus'),
    studentName,
    teacher: 'Diagnóstico',
    matriculationDate: field(contractInfo, 'DataInsert'),
    isNewStudent: dateInMonth(field(contractInfo, 'DataInsert'), month, year),
    courses: asArray(field(screen, 'Cursos')),
    subjects: asArray(field(screen, 'Materias')),
    schedules: asArray(field(screen, 'Agendamentos')),
    presences: asArray(frequencies),
    fichaRows: asArray(fichaRows),
  };

  const viaFicha = compilarContratoMoveEdu(baseItem, { usarFicha: true, month, year });
  const viaPresenca = compilarContratoMoveEdu(baseItem, { usarFicha: false, month, year });

  return {
    contrato: Number(contractId),
    aluno: studentName,
    mes: Number(month),
    ano: Number(year),
    totalRegistrosRelatorioFichaMes: asArray(fichaRows).filter((r) => dateInMonth(field(r, 'DataPresenca', 'DataConclusao'), month, year)).length,
    totalRegistrosFrequenciaMes: asArray(frequencies).filter((f) => dateInMonth(field(f, 'Data'), month, year)).length,
    possuiLancamentoContrato: Boolean(lancamento),
    simulacaoViaRelatorioFicha: viaFicha.compiledItems,
    simulacaoViaPresencaCorrigida: viaPresenca.compiledItems,
    amostraRelatorioFicha: asArray(fichaRows).slice(0, 15),
    amostraLancamentoContrato: lancamento,
  };
}

async function syncPackageSnapshot(session, franchiseId, month, year, options = {}) {
  const { previousSnapshot = null, baseMensal = null } = options;
  const franchise = session.franchises.find((item) => item.codigoFranquia === Number(franchiseId));
  if (!franchise) throw new Error('Esta franquia não está autorizada para o usuário MoveEdu conectado.');
  await resolveFranchiseApi(session, franchiseId);

  session._fichaModeByFranchise = session._fichaModeByFranchise || new Map();
  session._screenCache = session._screenCache || new Map();
  const SCREEN_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutos para dados cadastrais do contrato (Cursos, Matérias, Aluno)

  const cachedFichaMode = session._fichaModeByFranchise.get(Number(franchiseId));
  const batchFichaPromise = cachedFichaMode === 'per_contract' || cachedFichaMode === 'unsupported'
    ? Promise.resolve([])
    : fetchFranchiseRelatorioFicha(session, franchiseId, month, year);

  const [
    franchiseData,
    types,
    collaborators,
    catalog,
    listedContracts,
    dadosCursosAtuais,
    batchFichaRows,
  ] = await Promise.all([
    moveEduGet(session, `Franquia/ObterFranquia?codigoFranquia=${franchiseId}`, undefined, 15000),
    moveEduGet(session, `TipoContrato/ObterTiposContrato?codigoEmpresa=${franchise.codigoEmpresa}&novoRegistro=false`, undefined, 15000),
    moveEduGet(session, `Colaborador/ObterColaboradores?codigoFranquia=${franchiseId}&somenteColaboradoresAtivos=false`, undefined, 15000).catch(() => []),
    moveEduGet(session, `Materia/Listar?codigo=0&codigoTipoMateria=0&codigoParceiro=0&codigoExterno=0&nome=&sigla=&codigoFranquia=${franchiseId}&codigoEmpresa=${franchise.codigoEmpresa}&degustacao=`, undefined, 15000).catch(() => []),
    moveEduGet(session, `Contrato/Listar?codigoFranquia=${franchiseId}&codigoEmpresa=${franchise.codigoEmpresa}`, undefined, 20000).catch(() => []),
    moveEduGet(
      session,
      `ContratoCursoMateria/ObterDadosCursosAtuais?codigoFranquia=${franchiseId}&codigoEmpresa=${franchise.codigoEmpresa}&cancelados=false&inativos=true&concluidos=true&desistentes=true`,
      undefined,
      25000
    ).catch(() => []),
    batchFichaPromise,
  ]);

  const contractTypes = asArray(types).filter((item) => field(item, 'Codigo') != null);
  const nonTastingTypes = contractTypes.filter(
    (item) => !text(field(item, 'Descricao')).toLowerCase().includes('degusta')
  );
  const validTypes = nonTastingTypes.length ? nonTastingTypes : contractTypes;
  const typeDescByCode = new Map(
    contractTypes
      .map((item) => [Number(field(item, 'Codigo')), text(field(item, 'Descricao'))])
      .filter(([code]) => Number.isFinite(code) && code > 0)
  );
  const eligibleTypeSet = new Set(validTypes.map((item) => Number(field(item, 'Codigo'))).filter(Number.isFinite));
  const geradorReceitaSet = new Set(
    validTypes
      .filter((item) => field(item, 'GeradorReceita') === true || String(field(item, 'GeradorReceita')).toLowerCase() === 'true')
      .map((item) => Number(field(item, 'Codigo')))
      .filter(Number.isFinite)
  );
  const typeCodes = [...eligibleTypeSet];
  if (!typeCodes.length) throw new Error('MoveEdu não retornou tipos de contrato para esta franquia.');

  const activeContracts = asArray(await moveEduGet(
    session,
    `Contrato/ObterContratosAtivosPorTipo?codigoFranquia=${franchiseId}&codigosTipoContrato=${encodeURIComponent(typeCodes.join(','))}`,
    undefined,
    20000
  ).catch(() => []));

  // Consolidar contratos Ativos + Inativos/Desistentes ("ati") + Concluídos vigentes no mês
  const candidateContractMap = new Map();
  for (const contract of asArray(listedContracts)) {
    const id = Number(field(contract, 'Codigo', 'CodigoContrato') || 0);
    const st = numeric(field(contract, 'CodigoStatusContrato'), 1);
    if (id > 0 && st !== 3) {
      candidateContractMap.set(id, contract);
    }
  }
  for (const contract of activeContracts) {
    const id = Number(field(contract, 'Codigo', 'CodigoContrato') || 0);
    if (id > 0 && !candidateContractMap.has(id)) {
      candidateContractMap.set(id, contract);
    }
  }
  for (const row of asArray(dadosCursosAtuais)) {
    const id = Number(field(row, 'CodigoContrato') || 0);
    if (!id || candidateContractMap.has(id)) continue;
    const statusNorm = text(field(row, 'StatusContrato'))
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    if (statusNorm.includes('cancel')) continue;
    if (statusNorm.includes('conclu')) {
      const df = monthParts(field(row, 'DataFinal'));
      const validConcluded = df && (df.year > Number(year) || (df.year === Number(year) && df.month >= Number(month)));
      if (!validConcluded) continue;
    }
    candidateContractMap.set(id, { Codigo: id });
  }
  for (const fichaRow of asArray(batchFichaRows)) {
    const id = Number(field(fichaRow, 'CodigoContrato') || 0);
    if (id > 0 && !candidateContractMap.has(id)) {
      candidateContractMap.set(id, { Codigo: id });
    }
  }
  for (const baseContract of asArray(baseMensal?.contratos)) {
    const id = Number(baseContract?.contrato || 0);
    if (id > 0 && !candidateContractMap.has(id)) {
      candidateContractMap.set(id, { Codigo: id });
    }
  }
  const prevPhoneByContract = new Map();
  for (const prevItem of asArray(previousSnapshot?.pacotesCompilado)) {
    const id = Number(prevItem?.contrato || 0);
    if (id > 0) {
      if (!candidateContractMap.has(id)) {
        candidateContractMap.set(id, { Codigo: id });
      }
      if (prevItem?.telefoneAluno || prevItem?.telefoneResponsavel) {
        prevPhoneByContract.set(id, {
          telefoneAluno: text(prevItem.telefoneAluno),
          telefoneResponsavel: text(prevItem.telefoneResponsavel),
        });
      }
    }
  }

  const candidateContracts = [...candidateContractMap.values()];
  const collaboratorNames = new Map(asArray(collaborators).map((item) => [
    Number(field(item, 'CodigoColaborador', 'Codigo')),
    text(field(item, 'NomeColaborador')),
  ]));
  const freeSubjects = new Map(asArray(catalog).map((item) => [
    Number(field(item, 'Codigo')),
    String(field(item, 'Gratis') || '').toUpperCase() === 'S',
  ]));

  const fichaByContract = new Map();
  for (const row of asArray(batchFichaRows)) {
    const cId = Number(field(row, 'CodigoContrato') || 0);
    if (!cId) continue;
    if (!fichaByContract.has(cId)) fichaByContract.set(cId, []);
    fichaByContract.get(cId).push(row);
  }
  const hasBatchFicha = fichaByContract.size > 0;
  if (hasBatchFicha) {
    session._fichaModeByFranchise.set(Number(franchiseId), 'batch');
  }

  let shouldFetchPerContractFicha = cachedFichaMode === 'per_contract';
  if (!hasBatchFicha && !cachedFichaMode && candidateContracts.length > 0) {
    const probeId = Number(field(candidateContracts[0], 'Codigo') || 0);
    if (probeId > 0) {
      const probeRows = await fetchContractRelatorioFicha(session, franchiseId, probeId, month, year, 4000);
      if (probeRows.length > 0) {
        fichaByContract.set(probeId, probeRows);
        shouldFetchPerContractFicha = true;
        session._fichaModeByFranchise.set(Number(franchiseId), 'per_contract');
      } else {
        session._fichaModeByFranchise.set(Number(franchiseId), 'unsupported');
      }
    }
  }

  const now = new Date();
  const availability = availableLessons(month, year, now);
  const failedContractIds = new Set();

  const contractResults = await mapLimit(candidateContracts, 24, async (contract) => {
    const contractId = Number(field(contract, 'Codigo') || 0);
    if (!contractId) return null;
    try {
      // Para sincronização de aulas concluídas do DBAcad (QtdAulasConcluidas), consultar dados frescos da tela do contrato
      const query = new URLSearchParams({
        CodigoContrato: String(contractId),
        CodigoEmpresa: String(franchise.codigoEmpresa),
        CodigoFranquia: String(franchiseId),
      });
      const requests = [
        moveEduGet(session, `Contrato/PesquisarDadosTelaContrato?${query}`, undefined, 20000).then((data) => {
          if (data) session._screenCache.set(`${franchiseId}:${contractId}`, { data, at: Date.now() });
          return data;
        }),
        moveEduGet(session, `PresencaFalta/ObterPresencaFaltasPorContrato?codigoContrato=${contractId}`, undefined, 20000),
      ];
      if (shouldFetchPerContractFicha && !fichaByContract.has(contractId)) {
        requests.push(fetchContractRelatorioFicha(session, franchiseId, contractId, month, year, 6000));
      }
      const [screen, frequencies, perContractFicha] = await Promise.all(requests);
      if (!screen) return null;

      const contractInfo = field(screen, 'Contrato') || field(field(screen, 'ContratoAvancado'), 'Contrato') || contract;
      const tipoContrato = Number(field(contractInfo, 'CodigoTipoContrato') || 0);
      if (tipoContrato > 0 && eligibleTypeSet.size > 0 && !eligibleTypeSet.has(tipoContrato)) {
        return null;
      }
      const ehBolsista = tipoContrato > 0 && geradorReceitaSet.size > 0 && !geradorReceitaSet.has(tipoContrato);

      const matriculationDate = field(contractInfo, 'DataInsert');
      if (isDateAfterMonth(matriculationDate, month, year)) {
        return null;
      }

      const statusContratoCode = numeric(field(contractInfo, 'CodigoStatusContrato'), 1);
      // Contratos cancelados nunca entram na base nem no pacote
      if (statusContratoCode === 3) {
        return null;
      }

      // Contratos Concluídos (2) encerrados antes do mês alvo não entram; Inativos/Desistentes (4, 5) permanecem na base "ati"
      const dataFinalContrato = field(contractInfo, 'DataFinal');
      if (statusContratoCode === 2 && dataFinalContrato) {
        const finalParts = monthParts(dataFinalContrato);
        const endedBeforeTargetMonth = finalParts && (
          finalParts.year < Number(year) ||
          (finalParts.year === Number(year) && finalParts.month < Number(month))
        );
        if (endedBeforeTargetMonth) {
          return null;
        }
      }

      const dadosContratoAvancado = field(field(screen, 'ContratoAvancado'), 'DadosContrato') || {};
      const contractStatusDescription = field(dadosContratoAvancado, 'DescricaoStatus');
      const tipoContratoDescricao =
        typeDescByCode.get(tipoContrato) ||
        text(field(contractInfo, 'DescricaoTipoContrato', 'TipoContrato')) ||
        text(field(dadosContratoAvancado, 'DescricaoTipoContrato', 'TipoContrato'));
      const student = field(screen, 'AlunoPessoa');
      const studentInfo = field(student, 'Pessoa') || field(student, 'Aluno') || {};
      const prevPhones = prevPhoneByContract.get(contractId);
      const { telefoneAluno, telefoneResponsavel } = extractPhonesFromScreen(screen, prevPhones);
      const studentName = text(
        field(studentInfo, 'NomePessoaNomeFantasia') || field(dadosContratoAvancado, 'NomeAluno'),
        `Aluno #${field(contractInfo, 'CodigoAluno') || contractId}`
      );
      const teacherId = Number(field(contractInfo, 'CodigoColaboradorPedagogico') || 0);
      const teacher = collaboratorNames.get(teacherId) ||
        asArray(field(screen, 'ColaboradoresAtivos'))
          .map((item) => [Number(field(item, 'CodigoColaborador', 'Codigo')), text(field(item, 'NomeColaborador'))])
          .find(([id]) => id === teacherId)?.[1] ||
        'Sem educador';

      const enrollment = monthParts(matriculationDate);
      const isNewStudent = Boolean(enrollment && enrollment.month === Number(month) && enrollment.year === Number(year));

      if (shouldFetchPerContractFicha && Array.isArray(perContractFicha) && perContractFicha.length > 0) {
        fichaByContract.set(contractId, perContractFicha);
      }

      return {
        contractId,
        contractInfo,
        dadosContratoAvancado,
        tipoContratoDescricao,
        statusContratoCode,
        contractStatusDescription,
        ehBolsista,
        studentName,
        telefoneAluno,
        telefoneResponsavel,
        teacherId,
        teacher,
        matriculationDate,
        isNewStudent,
        courses: asArray(field(screen, 'Cursos')),
        subjects: asArray(field(screen, 'Materias')),
        schedules: asArray(field(screen, 'Agendamentos')),
        presences: asArray(frequencies),
        fichaRows: fichaByContract.get(contractId) || [],
      };
    } catch (_error) {
      failedContractIds.add(contractId);
      return null;
    }
  });

  const validResults = contractResults.filter(Boolean);
  if (candidateContracts.length > 0 && validResults.length === 0) {
    throw new Error('Falha ao consultar os contratos na API MoveEdu. O snapshot anterior foi preservado.');
  }

  // Decide em nível de franquia se ObterRelatorioFicha está retornando aulas concluídas no período
  let totalFichaInMonth = 0;
  for (const rows of fichaByContract.values()) {
    for (const r of rows) {
      if (dateInMonth(field(r, 'DataPresenca', 'DataConclusao', 'DataRealizacao', 'DataAula'), month, year)) {
        totalFichaInMonth += 1;
      }
    }
  }
  const usarFichaNaFranquia = totalFichaInMonth > 0;

  // Consulta indicadores reais do DBAcad por educador (ObterIndicadoresGestaoEducador)
  const activeTeacherEntries = Array.from(
    new Map(
      validResults
        .filter((it) => it.teacherId > 0 && !isInactiveStatus(it.statusContratoCode, it.contractStatusDescription))
        .map((it) => [it.teacherId, it.teacher])
    ).entries()
  ).slice(0, 15);

  const educatorIndicatorRows = await mapLimit(activeTeacherEntries, 6, async ([teacherId, teacherName]) => {
    try {
      const ind = await moveEduGet(
        session,
        `Contrato/ObterIndicadoresGestaoEducador?codigoFranquia=${franchiseId}&codigoColaborador=${teacherId}&mes=${month}&ano=${year}&grupoIndicadoresVisiveis=`,
        undefined,
        10000
      );
      if (!ind || typeof ind !== 'object') return null;
      const semMov = numeric(field(ind, 'semMovimentacaoAula'), 0);
      const umASete = numeric(field(ind, 'umSeteAulasConcluidas'), 0);
      const oito = numeric(field(ind, 'oitoAulasConcluidas'), 0);
      const acimaOito = numeric(field(ind, 'acimaOitoAulas'), 0);
      if (semMov === 0 && umASete === 0 && oito === 0 && acimaOito === 0) return null;
      return {
        codigoColaborador: teacherId,
        educador: teacherName,
        semMovimentacaoAula: semMov,
        umSeteAulasConcluidas: umASete,
        oitoAulasConcluidas: oito,
        acimaOitoAulas: acimaOito,
        totalOitoOuMais: oito + acimaOito,
      };
    } catch (_error) {
      return null;
    }
  });
  const validEducatorIndicators = educatorIndicatorRows.filter(Boolean);
  const indicadoresEducadoresDBAcad = validEducatorIndicators.length > 0
    ? Object.fromEntries(validEducatorIndicators.map((row) => [row.educador, row]))
    : null;

  const compiled = [];
  const detailed = [];
  const moveeduFaltas = [];
  const marcoAulasMateriasAtual = {};
  const marcoAulasFormacoesAtual = {};
  const contratosTodosAtiHoje = [];
  const contratosVeteranosAti = [];

  for (const item of validResults) {
    for (const frequency of item.presences) {
      if (!text(field(frequency, 'PresencaOuFalta')).toUpperCase().startsWith('F')) continue;
      const rawDate = field(frequency, 'Data');
      const parts = monthParts(rawDate);
      if (!parts || parts.month !== Number(month) || parts.year !== Number(year)) continue;
      const date = new Date(parts.year, parts.month - 1, parts.day, 12);
      const time = timeText(field(frequency, 'Hora'));
      const courseName = text(field(frequency, 'NomeCurso', 'Materia'), 'Curso não informado');
      const externalCode = field(frequency, 'Codigo');
      const stableKey = externalCode != null
        ? String(externalCode)
        : crypto.createHash('sha1').update(`${item.contractId}|${parts.year}-${parts.month}-${parts.day}|${time}|${courseName}`).digest('hex').slice(0, 16);
      const justified = ['S', 'SIM', 'TRUE', '1'].includes(String(field(frequency, 'Justificada') || '').trim().toUpperCase());
      const hasReplacement = Boolean(field(frequency, 'DataFaltaReposicao') || field(frequency, 'DataReposicao'));
      moveeduFaltas.push({
        id: `moveedu-${franchiseId}-${item.contractId}-${stableKey}`,
        origem: 'MOVEEDU',
        codigo_franquia: Number(franchiseId),
        codigo_contrato_curso: Number(field(frequency, 'CodigoContratoCurso') || (item.courses[0] && field(item.courses[0], 'Codigo')) || 0),
        nome: item.studentName,
        motivo: justified ? 'Falta justificada no MoveEdu' : 'Falta registrada no MoveEdu',
        obs: `Contrato #${item.contractId} · ${courseName}${hasReplacement ? ' · reposição vinculada no MoveEdu' : ''}`,
        data: `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`,
        hora: time.slice(0, 5),
        dia: WEEKDAYS[date.getDay()].toUpperCase(),
        status: hasReplacement ? 'REPOSICAO_CRIADA' : (justified ? 'JUSTIFICADA' : 'ABERTA'),
        precisa_reposicao: false,
        reposicao_id: null,
        contrato: String(item.contractId),
        created_at: isoDate(rawDate),
        updated_at: now.toISOString(),
      });
    }

    const { compiledItems, detailedItems, marcoMaterias, marcoFormacoes } = compilarContratoMoveEdu(item, {
      freeSubjects,
      fichaByContract,
      usarFicha: usarFichaNaFranquia,
      marcoAulasFormacoes: baseMensal?.marco_aulas_formacoes || null,
      marcoAulasMaterias: baseMensal?.marco_aulas_materias || null,
      month,
      year,
      now,
      availability,
    });
    Object.assign(marcoAulasMateriasAtual, marcoMaterias);
    Object.assign(marcoAulasFormacoesAtual, marcoFormacoes);

    // Registro da foto "status contém ati" (Ativos + Inativos/Desistentes), descontando contratos exclusivos de Inglês, Robótica e Renovação futura
    const statusDesc = text(item.contractStatusDescription, statusName(item.statusContratoCode));
    const ehAti = item.statusContratoCode === 1 || isInactiveStatus(item.statusContratoCode, statusDesc);
    const possuiFormacaoElegivelBase = compiledItems.some((c) => !c.ehDescontadoBase);
    if (ehAti && possuiFormacaoElegivelBase) {
      const resumoContratoAti = {
        contrato: Number(item.contractId),
        aluno: item.studentName,
        status: isInactiveStatus(item.statusContratoCode, statusDesc) ? 'Inativo/Desistente' : 'Ativo',
        eh_ingles: false,
        eh_robotica: false,
        eh_renovacao_futura: false,
        eh_descontado_base: false,
        eh_bolsista: Boolean(item.ehBolsista),
        telefone_aluno: item.telefoneAluno || '',
        telefone_responsavel: item.telefoneResponsavel || '',
      };
      contratosTodosAtiHoje.push(resumoContratoAti);
      if (!item.isNewStudent) {
        contratosVeteranosAti.push(resumoContratoAti);
      }
    }

    compiled.push(...compiledItems);
    detailed.push(...detailedItems);
  }

  // Regra de Integridade (Seção 6): nunca sobrescrever registros válidos com nulo caso ocorra falha transitória em contratos específicos
  if (failedContractIds.size > 0 && previousSnapshot?.pacotesCompilado?.length) {
    for (const prevItem of previousSnapshot.pacotesCompilado) {
      if (failedContractIds.has(Number(prevItem.contrato))) {
        compiled.push({
          ...normalizeLegacyCompiledItem(prevItem),
          preservadoDeSnapshotAnterior: true,
        });
      }
    }
    for (const prevDet of asArray(previousSnapshot.pacotesDetalhado)) {
      if (failedContractIds.has(Number(prevDet.contrato))) {
        detailed.push(prevDet);
      }
    }
  }

  const { sorted, summary } = summarizeCompiledPacotes(compiled, {
    baseMensal,
    indicadoresEducadoresDBAcad,
  });

  const usouMarcoDBAcad = sorted.some((item) => item.origemQtdAula === 'Evolução DBAcad (API)');
  const origemContagemAulas = usouMarcoDBAcad
    ? 'Evolução DBAcad (API)'
    : (usarFichaNaFranquia ? 'ObterRelatorioFicha' : 'PresencaFalta');

  return {
    codigoFranquia: Number(franchiseId),
    nomeFranquia: text(field(franchiseData, 'NomeFranquia'), franchise.nomeFranquia),
    mes: Number(month),
    ano: Number(year),
    numeroSemanaConsiderada: availability.week,
    qtdAulaDisponivelPadrao: availability.lessons,
    ehMesCorrente: availability.isCurrentMonth,
    ultimaSincronizacaoEm: new Date().toISOString(),
    origemContagemAulas,
    contratosPreservadosPorFalhaParcial: failedContractIds.size,
    resumo: summary,
    educadoresDisponiveis: [...new Set(sorted.map((item) => item.educador).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    pacotesCompilado: sorted,
    pacotesDetalhado: detailed,
    faltasMoveEdu: moveeduFaltas,
    dadosMarcoAtual: {
      regrasVersao: REGRAS_BASE_VERSAO,
      marcoAulasMaterias: marcoAulasMateriasAtual,
      marcoAulasFormacoes: marcoAulasFormacoesAtual,
      contratosTodosAtiHoje,
      contratosVeteranosAti,
      totalTodosAtiHoje: contratosTodosAtiHoje.length,
      totalAtivosHoje: contratosTodosAtiHoje.filter((c) => c.status === 'Ativo').length,
      totalInativosHoje: contratosTodosAtiHoje.filter((c) => c.status !== 'Ativo').length,
      totalVeteranosAti: contratosVeteranosAti.length,
      totalVeteranosAtivos: contratosVeteranosAti.filter((c) => c.status === 'Ativo').length,
      totalVeteranosInativos: contratosVeteranosAti.filter((c) => c.status !== 'Ativo').length,
    },
    totalContratosProcessados: validResults.length,
    fonte: 'MoveEdu',
    snapshotId: crypto.randomUUID(),
  };
}

function normalizeSnapshotForRead(snapshot, baseMensal = null) {
  if (!snapshot || typeof snapshot !== 'object') return snapshot;
  const effectiveBase = baseMensal || snapshot.baseMensal || null;
  const { sorted, summary } = summarizeCompiledPacotes(snapshot.pacotesCompilado || [], {
    baseMensal: effectiveBase,
    indicadoresEducadoresDBAcad: snapshot.resumo?.indicadoresEducadoresDBAcad || null,
  });
  return {
    ...snapshot,
    pacotesCompilado: sorted,
    baseMensalInfo: effectiveBase
      ? {
          travada: Boolean(effectiveBase.travada),
          origem: summary.origemBaseFixa || effectiveBase.origem || 'AUTO_PRIMEIRA_SYNC',
          totalBaseCalculada: summary.totalBaseCalculada ?? summary.totalContratosVeteranos,
          qtdManualOverride: numeric(effectiveBase.qtd_manual_override, 0) > 0
            ? numeric(effectiveBase.qtd_manual_override, 0)
            : null,
          totalBaseEfetiva: summary.totalBaseFixa,
          possuiMarcoDBAcad:
            Object.keys(effectiveBase.marco_aulas_formacoes || {}).length > 0 ||
            Object.keys(effectiveBase.marco_aulas_materias || {}).length > 0,
          fechadaEm: effectiveBase.fechada_em || effectiveBase.updated_at || null,
        }
      : {
          travada: false,
          origem: 'DINAMICA_VETERANOS',
          totalBaseCalculada: summary.totalContratosVeteranos,
          qtdManualOverride: null,
          totalBaseEfetiva: summary.totalBaseFixa,
          possuiMarcoDBAcad: false,
          fechadaEm: null,
        },
    resumo: {
      ...(snapshot.resumo || {}),
      ...summary,
    },
  };
}

module.exports = {
  DEFAULT_PACKAGE_LESSONS,
  REGRAS_BASE_VERSAO,
  loginMoveEdu,
  syncPackageSnapshot,
  diagnoseContractLessons,
  calcularMetricasPacote,
  calcularPorcentagemPresenca,
  extrairAulasRealizadasContratoCurso,
  compilarContratoMoveEdu,
  filtrarContratosElegiveisBase,
  summarizeCompiledPacotes,
  normalizeSnapshotForRead,
  availableLessons,
  field,
};
