const crypto = require('crypto');
const XLSX = require('xlsx');

const DEFAULT_BASE_URL = 'https://api.moveedu.com.br';
const API_VERSION = '2.0';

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

function normalizePlain(value = '') {
  return String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function statusContainsAtiv(status = '') {
  return normalizePlain(status).includes('ativ');
}

function isStatusInativo(status = '') {
  const norm = normalizePlain(status);
  return norm.includes('inativ') || norm.includes('desist') || norm.includes('suspens');
}

function isTextIngles(value = '') {
  const norm = normalizePlain(value);
  return /\bingles\b|\benglish\b|\bidioma|\bkids\b|\bteens\b/.test(norm);
}

function computeScheduleProfile({ qtdAgendamento = 0, diasAgendamento = '', horasAgendamento = '' }) {
  const diasList = String(diasAgendamento || '').split(',').map((s) => s.trim()).filter(Boolean);
  const horasList = String(horasAgendamento || '').split(',').map((s) => s.trim()).filter(Boolean);
  const qtdDias = diasList.length || (horasList.length > 0 ? 1 : 1);
  const agCount = numeric(qtdAgendamento, 0) > 0
    ? numeric(qtdAgendamento, 0)
    : (horasList.length > 0 ? horasList.length : 2);

  // Regra operacional: normalmente o aluno faz 2 aulas por ida à unidade (1 dia x 2h),
  // com ressalva de quem faz 1 aula por dia ou possui mais agendamentos (3+ horários/semana).
  const aulasPorDia = Math.max(1, Math.round(agCount / Math.max(1, qtdDias)));

  let tipoRotina = 'PADRAO_2_POR_DIA';
  let labelRotina = '2 aulas/dia (padrão)';
  if (agCount > 2) {
    tipoRotina = 'MAIS_AGENDAMENTOS';
    labelRotina = `${agCount} agend./sem (${aulasPorDia} aula${aulasPorDia > 1 ? 's' : ''}/dia)`;
  } else if (aulasPorDia === 1) {
    tipoRotina = 'UMA_AULA_POR_DIA';
    labelRotina = agCount === 1 ? '1 aula/dia (1x/sem)' : `1 aula/dia (${qtdDias}x/sem)`;
  }

  return {
    qtdAgendamentoEfetivo: agCount,
    qtdDiasSemana: qtdDias,
    aulasPorDia,
    tipoRotina,
    labelRotina,
  };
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

  const response = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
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
  const environment = normalizePlain(value || 'producao');
  if (environment === 'hml' || environment === 'homologacao') return 'https://api_hml.moveedu.com.br';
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

async function moveEduGet(session, relativePath, baseUrl) {
  return requestJson(apiUrl(session, relativePath, baseUrl), {
    accessKey: session.accessKey,
    password: session.password,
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
  if (typeof value === 'number' && Number.isFinite(value) && value > 20000) {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return { year: Number(parsed.y), month: Number(parsed.m), day: Number(parsed.d) };
    }
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) return { year: Number(isoMatch[1]), month: Number(isoMatch[2]), day: Number(isoMatch[3]) };
    const brMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (brMatch) return { year: Number(brMatch[3]), month: Number(brMatch[2]), day: Number(brMatch[1]) };
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() };
}

function dateInMonth(value, month, year) {
  const parts = monthParts(value);
  return Boolean(parts && parts.month === Number(month) && parts.year === Number(year));
}

function isEnrolledAfterMonth(parts, month, year) {
  if (!parts) return false;
  return parts.year > Number(year) || (parts.year === Number(year) && parts.month > Number(month));
}

function text(value, fallback = '') {
  if (value === undefined || value === null) return fallback;
  const str = String(value).trim();
  return str || fallback;
}

function numeric(value, fallback = 0) {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  const cleaned = String(value).replace(/%/g, '').replace(',', '.').trim();
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function isoDate(value) {
  const parts = monthParts(value);
  if (parts) {
    return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}T12:00:00.000Z`;
  }
  const date = value ? new Date(value) : new Date();
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

function timeText(value) {
  if (!value) return '00:00:00';
  const raw = String(value);
  const match = raw.match(/(\d{1,2}:\d{2}(?::\d{2})?)/);
  if (!match) return raw;
  return match[1].length === 5 ? `${match[1]}:00` : match[1];
}

function inferTurno(horasStr = '') {
  if (!horasStr) return '';
  const match = String(horasStr).match(/(\d{1,2}):\d{2}/);
  if (!match) return '';
  const hour = parseInt(match[1], 10);
  if (hour < 12) return 'Manhã';
  if (hour < 18) return 'Tarde';
  return 'Noite';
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

function availableLessons(month, year, now = new Date()) {
  if (Number(month) !== now.getMonth() + 1 || Number(year) !== now.getFullYear()) {
    return { week: 4, lessons: 8, isCurrentMonth: false };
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
  return { week, lessons: week * 2, isCurrentMonth: true };
}

function estimate(lessons, available) {
  if (!lessons) return 'Não realizou aula no mês';
  const capped = Math.min(8, lessons);
  const diff = capped - available;
  if (diff === 0) return 'Dentro do estimado';
  if (diff === 1) return 'Acima do estimado';
  if (diff === -1) return 'Abaixo do estimado';
  return diff > 1 ? 'Muito acima do estimado' : 'Muito abaixo do estimado';
}

function classifyMovimentacaoMes({ pertenceBaseFixa, isNewStudent, statusContrato, statusInicialBase }) {
  if (isNewStudent) return 'ALUNO_NOVO';
  if (!pertenceBaseFixa) return 'FORA_DA_BASE';

  const normAtual = normalizePlain(statusContrato);
  const normInicial = normalizePlain(statusInicialBase || statusContrato);

  if (normAtual.includes('conclu')) return 'MANTIDO_CONCLUIDO';
  if (normAtual.includes('cancel')) return 'MANTIDO_CANCELADO';
  if (isStatusInativo(statusContrato)) {
    return !isStatusInativo(normInicial) && normInicial.includes('ativ')
      ? 'FICOU_INATIVO'
      : 'BASE_INATIVO';
  }
  return 'BASE_ATIVO';
}

function buildBaseDocFromItems(items = [], { codigoFranquia, nomeFranquia = '', mes, ano, origem = 'MOVEEDU_DIA_1', arquivoOrigem = null, userId = null } = {}) {
  const contractMap = new Map();

  for (const item of items) {
    const contrato = Number(item.contrato || 0);
    if (!contrato) continue;
    const isNew = String(item.alunoNovo || item.aluno_novo || 'Não').toLowerCase() === 'sim';
    if (isNew) continue;
    const status = text(item.statusInicialBase || item.statusContrato || item.status_inicial || item.status_contrato, 'Ativo');
    if (!statusContainsAtiv(status)) continue;

    if (!contractMap.has(contrato)) {
      contractMap.set(contrato, {
        contrato,
        aluno: text(item.aluno, `Contrato #${contrato}`),
        educador: text(item.educador, 'Sem educador'),
        status_inicial: status,
        tipo_contrato: text(item.tipoContrato || item.tipo_contrato, 'Normal'),
        eh_ingles: Boolean(item.ehIngles || item.eh_ingles || isTextIngles(item.formacao) || isTextIngles(item.cursos)),
        data_cadastro: item.dataCadastro || item.data_cadastro || null,
        telefone_aluno: text(item.telefoneAluno || item.telefone_aluno),
        telefone_responsavel: text(item.telefoneResponsavel || item.telefone_responsavel),
        turno: text(item.turno) || inferTurno(item.horasAgendamento || ''),
      });
    }
  }

  const contratos = Array.from(contractMap.values()).sort((a, b) => a.aluno.localeCompare(b.aluno, 'pt-BR'));
  const totalInativosInicio = contratos.filter((c) => isStatusInativo(c.status_inicial)).length;
  const totalAtivosInicio = contratos.length - totalInativosInicio;

  return {
    codigo_franquia: Number(codigoFranquia),
    nomeFranquia: text(nomeFranquia, `Franquia #${codigoFranquia}`),
    mes: Number(mes),
    ano: Number(ano),
    travada: true,
    origem,
    arquivo_origem: arquivoOrigem,
    qtd_manual_override: null,
    total_base: contratos.length,
    total_ativos_inicio: totalAtivosInicio,
    total_inativos_inicio: totalInativosInicio,
    contratos,
    fechada_em: new Date().toISOString(),
    fechada_por: userId ? Number(userId) : null,
  };
}

function reconcileAndSummarizePacotes(rawCompiled = [], { baseMensal = null, franquiaConfig = null, month, year, availableCount, weekNumber } = {}) {
  const availability = availableCount != null && weekNumber != null
    ? { lessons: Number(availableCount), week: Number(weekNumber) }
    : availableLessons(month, year, new Date());

  const educadoresInglesSet = new Set(
    (Array.isArray(franquiaConfig?.educadoresIngles) ? franquiaConfig.educadoresIngles : []).map((e) => normalizePlain(e))
  );
  const contratosInglesSet = new Set(
    (Array.isArray(franquiaConfig?.contratosIngles) ? franquiaConfig.contratosIngles : []).map(Number)
  );
  const contratosExcluidosInglesSet = new Set(
    (Array.isArray(franquiaConfig?.contratosExcluidosIngles) ? franquiaConfig.contratosExcluidosIngles : []).map(Number)
  );

  const checkEhIngles = ({ contrato, educador, formacao, cursos, rawFlag, baseFlag }) => {
    if (contratosExcluidosInglesSet.has(Number(contrato))) return false;
    if (contratosInglesSet.has(Number(contrato))) return true;
    if (rawFlag || baseFlag) return true;
    if (educador && educadoresInglesSet.has(normalizePlain(educador))) return true;
    return isTextIngles(formacao) || isTextIngles(cursos);
  };

  const hasLockedBase = Boolean(baseMensal && baseMensal.travada !== false && Array.isArray(baseMensal.contratos) && baseMensal.contratos.length > 0);
  const baseMap = new Map(
    (Array.isArray(baseMensal?.contratos) ? baseMensal.contratos : []).map((entry) => [Number(entry.contrato), entry])
  );

  const presentContracts = new Set();
  const enriched = [];

  for (const raw of rawCompiled) {
    const contrato = Number(raw.contrato || 0);
    if (!contrato) continue;
    presentContracts.add(contrato);

    const baseEntry = baseMap.get(contrato);
    const isNewStudent = String(raw.alunoNovo || 'Não').toLowerCase() === 'sim';
    const currentStatus = text(raw.statusContrato, baseEntry?.status_inicial || 'Ativo');
    const initialStatus = text(baseEntry?.status_inicial || raw.statusInicialBase, currentStatus);
    const resolvedEducador = text(raw.educador, baseEntry?.educador || 'Sem educador') === 'Sem educador' && baseEntry?.educador
      ? baseEntry.educador
      : text(raw.educador, baseEntry?.educador || 'Sem educador');

    let pertenceBaseFixa;
    if (isNewStudent) {
      pertenceBaseFixa = false;
    } else if (hasLockedBase) {
      pertenceBaseFixa = baseMap.has(contrato);
    } else {
      const normCurrent = normalizePlain(currentStatus);
      pertenceBaseFixa = statusContainsAtiv(currentStatus) || normCurrent.includes('conclu') || normCurrent.includes('cancel');
    }

    const ehIngles = checkEhIngles({
      contrato,
      educador: resolvedEducador,
      formacao: raw.formacao,
      cursos: raw.cursos,
      rawFlag: raw.ehIngles,
      baseFlag: baseEntry?.eh_ingles,
    });

    const rawLessons = raw.qtdAulaRealizadaTotal != null
      ? Math.max(0, numeric(raw.qtdAulaRealizadaTotal, 0))
      : Math.max(0, numeric(raw.qtdAulaRealizada, 0));

    // Regra de Inglês: alunos com formações em inglês automaticamente já têm pacote 100% válido (8/8) na porcentagem final
    const pacoteValidoIngles = Boolean(ehIngles && pertenceBaseFixa);
    const qtdAulaPacote = pacoteValidoIngles ? 8 : Math.min(8, rawLessons);
    const qtdAulaExtra = pacoteValidoIngles
      ? Math.max(0, rawLessons - 8)
      : (raw.qtdAulaExtra != null && rawLessons <= 8 ? Math.max(0, numeric(raw.qtdAulaExtra, 0)) : Math.max(0, rawLessons - 8));
    const percentualPacote = pacoteValidoIngles ? 100 : Math.min(100, Math.round((qtdAulaPacote / 8) * 10000) / 100);
    const estimativa = pacoteValidoIngles
      ? 'Pacote válido (Inglês)'
      : (text(raw.estimativaConclusaoAulas) || estimate(qtdAulaPacote, availability.lessons));
    const movimentacaoMes = classifyMovimentacaoMes({
      pertenceBaseFixa,
      isNewStudent,
      statusContrato: currentStatus,
      statusInicialBase: initialStatus,
    });

    const presencasVal = numeric(raw.presencas, numeric(baseEntry?.presencas_comercial, 0));
    const faltasVal = numeric(raw.faltas, numeric(baseEntry?.faltas_comercial, 0));
    const reposicoesVal = numeric(raw.reposicoes, numeric(baseEntry?.reposicoes_comercial, 0));
    const totalConcluidas = pacoteValidoIngles ? Math.max(8, rawLessons) : (qtdAulaPacote + qtdAulaExtra);
    const deltaRetencao = pacoteValidoIngles ? 0 : Math.max(0, presencasVal - totalConcluidas);
    const faltasLiquidas = Math.max(0, faltasVal - reposicoesVal);

    const scheduleProfile = computeScheduleProfile({
      qtdAgendamento: raw.qtdAgendamento,
      diasAgendamento: raw.diasAgendamento,
      horasAgendamento: raw.horasAgendamento,
    });
    const aulasFaltantesPacote = Math.max(0, 8 - qtdAulaPacote);
    const idasRestantesPacote = aulasFaltantesPacote > 0
      ? Math.ceil(aulasFaltantesPacote / scheduleProfile.aulasPorDia)
      : 0;

    enriched.push({
      ...raw,
      contrato,
      contratoCurso: Number(raw.contratoCurso || contrato),
      aluno: text(raw.aluno, baseEntry?.aluno || `Contrato #${contrato}`),
      educador: resolvedEducador,
      statusContrato: currentStatus,
      statusInicialBase: initialStatus,
      tipoContrato: text(raw.tipoContrato, baseEntry?.tipo_contrato || 'Normal'),
      alunoNovo: isNewStudent ? 'Sim' : 'Não',
      pertenceBaseFixa,
      ehIngles,
      pacoteValidoIngles,
      ausenteGestaoPacotes: false,
      movimentacaoMes,
      qtdAulaRealizada: qtdAulaPacote,
      qtdAulaRealizadaTotal: totalConcluidas,
      qtdAulaExtra,
      percentualPacote,
      estimativaConclusaoAulas: estimativa,
      aulaSemanalRealizada: pacoteValidoIngles ? 'Sim' : text(raw.aulaSemanalRealizada, qtdAulaPacote > 0 ? 'Sim' : 'Não'),
      presencas: presencasVal,
      faltas: faltasVal,
      reposicoes: reposicoesVal,
      faltasLiquidas,
      porcentagemPresenca: numeric(raw.porcentagemPresenca, numeric(baseEntry?.pct_presenca_comercial, 0)),
      deltaRetencao,
      aulasPorDia: scheduleProfile.aulasPorDia,
      qtdDiasSemana: scheduleProfile.qtdDiasSemana,
      tipoRotina: scheduleProfile.tipoRotina,
      labelRotina: scheduleProfile.labelRotina,
      idasRestantesPacote,
      telefoneAluno: text(raw.telefoneAluno, baseEntry?.telefone_aluno || ''),
      telefoneResponsavel: text(raw.telefoneResponsavel, baseEntry?.telefone_responsavel || ''),
      turno: text(raw.turno, baseEntry?.turno || inferTurno(raw.horasAgendamento || '')),
    });
  }

  // Garantir que TODOS os contratos da Base Fixa Mensal permaneçam presentes até o fim do mês
  if (hasLockedBase) {
    for (const [contrato, baseEntry] of baseMap.entries()) {
      if (presentContracts.has(contrato)) continue;
      const enrollmentParts = monthParts(baseEntry.data_cadastro);
      const isNew = Boolean(enrollmentParts && enrollmentParts.month === Number(month) && enrollmentParts.year === Number(year));
      if (isNew || isEnrolledAfterMonth(enrollmentParts, month, year)) continue;

      const initialStatus = text(baseEntry.status_inicial, 'Ativo');
      const currentStatus = text(baseEntry.status_atual, initialStatus);
      const educadorBase = text(baseEntry.educador, 'Sem educador');
      const ehIngles = checkEhIngles({
        contrato,
        educador: educadorBase,
        formacao: baseEntry.formacao || '',
        cursos: '',
        rawFlag: false,
        baseFlag: baseEntry.eh_ingles,
      });
      const pacoteValidoIngles = Boolean(ehIngles);
      const presencasBase = numeric(baseEntry.presencas_comercial, 0);
      const faltasBase = numeric(baseEntry.faltas_comercial, 0);
      const reposicoesBase = numeric(baseEntry.reposicoes_comercial, 0);
      const pctPresBase = numeric(baseEntry.pct_presenca_comercial, 0);

      const movimentacaoMes = classifyMovimentacaoMes({
        pertenceBaseFixa: true,
        isNewStudent: false,
        statusContrato: currentStatus,
        statusInicialBase: initialStatus,
      });

      enriched.push({
        contratoCurso: contrato,
        contrato,
        statusContrato: currentStatus,
        statusInicialBase: initialStatus,
        tipoContrato: text(baseEntry.tipo_contrato, 'Normal'),
        educador: educadorBase,
        aluno: text(baseEntry.aluno, `Contrato #${contrato}`),
        alunoNovo: 'Não',
        pertenceBaseFixa: true,
        ehIngles,
        pacoteValidoIngles,
        ausenteGestaoPacotes: rawCompiled.length > 0,
        movimentacaoMes,
        percentualPacote: pacoteValidoIngles ? 100 : 0,
        qtdAulaRealizada: pacoteValidoIngles ? 8 : 0,
        qtdAulaRealizadaTotal: pacoteValidoIngles ? 8 : 0,
        qtdAulaExtra: 0,
        formacao: pacoteValidoIngles ? 'Formação Inglês (Pacote Válido)' : 'Fora da listagem do Gestão de Pacotes',
        codigoStatusFormacao: 0,
        statusFormacao: currentStatus,
        cursos: '',
        diasAgendamento: '',
        horasAgendamento: '',
        qtdAgendamento: 2,
        estimativaConclusaoAulas: pacoteValidoIngles ? 'Pacote válido (Inglês)' : 'Não realizou aula no mês',
        aulaSemanalRealizada: pacoteValidoIngles ? 'Sim' : 'Não',
        presencas: presencasBase,
        faltas: faltasBase,
        reposicoes: reposicoesBase,
        faltasLiquidas: Math.max(0, faltasBase - reposicoesBase),
        porcentagemPresenca: pctPresBase,
        deltaRetencao: pacoteValidoIngles ? 0 : Math.max(0, presencasBase),
        aulasPorDia: 2,
        qtdDiasSemana: 1,
        tipoRotina: 'PADRAO_2_POR_DIA',
        labelRotina: '2 aulas/dia (padrão)',
        idasRestantesPacote: pacoteValidoIngles ? 0 : 4,
        telefoneAluno: text(baseEntry.telefone_aluno),
        telefoneResponsavel: text(baseEntry.telefone_responsavel),
        turno: text(baseEntry.turno),
      });
    }
  }

  const sorted = enriched.sort((a, b) => a.aluno.localeCompare(b.aluno, 'pt-BR'));

  // Agregação oficial por Contrato único na Base Fixa
  const baseContractsMap = new Map();
  const newContractsSet = new Set();
  const outsideBaseSet = new Set();
  let aulasAlunosNovos = 0;

  for (const row of sorted) {
    if (row.alunoNovo === 'Sim') {
      newContractsSet.add(row.contrato);
      aulasAlunosNovos += numeric(row.qtdAulaRealizada, 0);
      continue;
    }
    if (!row.pertenceBaseFixa) {
      outsideBaseSet.add(row.contrato);
      continue;
    }

    const prev = baseContractsMap.get(row.contrato);
    if (!prev) {
      baseContractsMap.set(row.contrato, {
        contrato: row.contrato,
        aluno: row.aluno,
        educador: row.educador || 'Sem educador',
        statusInicialBase: row.statusInicialBase,
        statusContrato: row.statusContrato,
        movimentacaoMes: row.movimentacaoMes,
        ehIngles: Boolean(row.ehIngles),
        pacoteValidoIngles: Boolean(row.pacoteValidoIngles),
        ausenteGestaoPacotes: Boolean(row.ausenteGestaoPacotes),
        tipoRotina: row.tipoRotina,
        lessonsTotal: numeric(row.qtdAulaRealizadaTotal ?? row.qtdAulaRealizada, 0),
        presencas: numeric(row.presencas, 0),
        faltas: numeric(row.faltas, 0),
        porcentagemPresenca: numeric(row.porcentagemPresenca, 0),
        estimativaConclusaoAulas: row.estimativaConclusaoAulas,
        aulaSemanalRealizada: row.aulaSemanalRealizada,
      });
    } else {
      if (row.ehIngles) {
        prev.ehIngles = true;
        prev.pacoteValidoIngles = true;
      }
      prev.lessonsTotal = prev.pacoteValidoIngles
        ? Math.max(8, prev.lessonsTotal + numeric(row.qtdAulaRealizadaTotal ?? row.qtdAulaRealizada, 0))
        : prev.lessonsTotal + numeric(row.qtdAulaRealizadaTotal ?? row.qtdAulaRealizada, 0);
      prev.presencas += numeric(row.presencas, 0);
      prev.faltas += numeric(row.faltas, 0);
      prev.porcentagemPresenca = Math.max(prev.porcentagemPresenca, numeric(row.porcentagemPresenca, 0));
      if (row.aulaSemanalRealizada === 'Sim') prev.aulaSemanalRealizada = 'Sim';
      prev.estimativaConclusaoAulas = estimate(Math.min(8, prev.lessonsTotal), availability.lessons);
    }
  }

  const baseContracts = Array.from(baseContractsMap.values());
  const detectedBaseCount = baseContracts.length;
  const manualOverride = numeric(baseMensal?.qtd_manual_override, 0);
  const officialBaseCount = manualOverride > 0 ? manualOverride : detectedBaseCount;

  const totalAtivosInicio = baseContracts.filter((c) => !isStatusInativo(c.statusInicialBase)).length;
  const totalInativosInicio = baseContracts.filter((c) => isStatusInativo(c.statusInicialBase)).length;
  const totalAtivosAtuaisNaBase = baseContracts.filter((c) => c.movimentacaoMes === 'BASE_ATIVO').length;
  const totalInativosAtuaisNaBase = baseContracts.filter((c) => c.movimentacaoMes === 'BASE_INATIVO' || c.movimentacaoMes === 'FICOU_INATIVO').length;
  const totalConcluidosMantidos = baseContracts.filter((c) => c.movimentacaoMes === 'MANTIDO_CONCLUIDO').length;
  const totalCanceladosMantidos = baseContracts.filter((c) => c.movimentacaoMes === 'MANTIDO_CANCELADO').length;

  const totalAulasPacoteBase = baseContracts.reduce((sum, c) => sum + Math.min(8, c.lessonsTotal), 0);
  const totalAulasExtrasBase = baseContracts.reduce((sum, c) => sum + Math.max(0, c.lessonsTotal - 8), 0);
  const totalAulasMetaMes = officialBaseCount * 8;
  const totalAulasEsperadasSemana = officialBaseCount * availability.lessons;

  const percentualPacoteBase = totalAulasMetaMes > 0
    ? Math.min(100, Math.round((totalAulasPacoteBase / totalAulasMetaMes) * 10000) / 100)
    : 0;
  const percentualEsperadoSemana = Math.round((availability.lessons / 8) * 10000) / 100;

  const totalPacotesConcluidos8Aulas = baseContracts.filter((c) => c.lessonsTotal >= 8).length;
  const totalSemAulaNoMes = baseContracts.filter((c) => c.lessonsTotal === 0).length;
  const totalDentroOuAcimaEstimado = baseContracts.filter((c) =>
    ['Dentro do estimado', 'Acima do estimado', 'Muito acima do estimado'].includes(c.estimativaConclusaoAulas)
  ).length;
  const totalAbaixoOuMuitoAbaixo = baseContracts.filter((c) =>
    ['Abaixo do estimado', 'Muito abaixo do estimado'].includes(c.estimativaConclusaoAulas)
  ).length;
  const totalAtrasadosSemana = baseContracts.filter((c) =>
    c.lessonsTotal < availability.lessons && (
      c.aulaSemanalRealizada === 'Não' ||
      ['Abaixo do estimado', 'Muito abaixo do estimado', 'Não realizou aula no mês'].includes(c.estimativaConclusaoAulas)
    )
  ).length;
  const totalComRetencaoBase = baseContracts.filter((c) => !c.pacoteValidoIngles && c.presencas > c.lessonsTotal).length;
  const totalAulasRetidasBase = baseContracts.reduce((sum, c) => sum + (c.pacoteValidoIngles ? 0 : Math.max(0, c.presencas - c.lessonsTotal)), 0);
  const totalInglesBase = baseContracts.filter((c) => c.pacoteValidoIngles).length;
  const totalAusentesGestaoSemIngles = baseContracts.filter((c) => c.ausenteGestaoPacotes && !c.pacoteValidoIngles && !isStatusInativo(c.statusContrato)).length;
  const totalMaisAgendamentosBase = baseContracts.filter((c) => c.tipoRotina === 'MAIS_AGENDAMENTOS').length;
  const totalUmaAulaPorDiaBase = baseContracts.filter((c) => c.tipoRotina === 'UMA_AULA_POR_DIA').length;

  const mediaPercentualPresenca = detectedBaseCount > 0
    ? Math.round((baseContracts.reduce((sum, c) => sum + c.porcentagemPresenca, 0) / detectedBaseCount) * 100) / 100
    : 0;

  // Ranking por Educador (estritamente sobre a Base Fixa, exibindo alunos novos à parte)
  const educatorMap = new Map();
  const ensureEducator = (name) => {
    const key = text(name, 'Sem educador');
    if (!educatorMap.has(key)) {
      educatorMap.set(key, {
        educador: key,
        totalBase: 0,
        ativosBase: 0,
        inativosBase: 0,
        mantidosConcluidosCancelados: 0,
        concluidos8Aulas: 0,
        inglesValidos: 0,
        zerados: 0,
        atrasados: 0,
        retencaoAlunos: 0,
        aulasRetidas: 0,
        alunosNovos: 0,
        aulasRealizadasBase: 0,
        aulasMetaBase: 0,
        somaPresenca: 0,
      });
    }
    return educatorMap.get(key);
  };

  for (const c of baseContracts) {
    const ed = ensureEducator(c.educador);
    ed.totalBase += 1;
    ed.aulasMetaBase += 8;
    ed.aulasRealizadasBase += Math.min(8, c.lessonsTotal);
    ed.somaPresenca += c.porcentagemPresenca;
    if (c.pacoteValidoIngles) ed.inglesValidos += 1;
    if (!c.pacoteValidoIngles && c.presencas > c.lessonsTotal) {
      ed.retencaoAlunos += 1;
      ed.aulasRetidas += (c.presencas - c.lessonsTotal);
    }
    if (c.movimentacaoMes === 'BASE_ATIVO') ed.ativosBase += 1;
    if (c.movimentacaoMes === 'BASE_INATIVO' || c.movimentacaoMes === 'FICOU_INATIVO') ed.inativosBase += 1;
    if (c.movimentacaoMes === 'MANTIDO_CONCLUIDO' || c.movimentacaoMes === 'MANTIDO_CANCELADO') ed.mantidosConcluidosCancelados += 1;
    if (c.lessonsTotal >= 8) ed.concluidos8Aulas += 1;
    if (c.lessonsTotal === 0) ed.zerados += 1;
    if (c.lessonsTotal < availability.lessons && ['Abaixo do estimado', 'Muito abaixo do estimado', 'Não realizou aula no mês'].includes(c.estimativaConclusaoAulas)) {
      ed.atrasados += 1;
    }
  }

  for (const row of sorted) {
    if (row.alunoNovo === 'Sim') {
      const ed = ensureEducator(row.educador);
      ed.alunosNovos += 1;
    }
  }

  const porEducador = Array.from(educatorMap.values())
    .map((ed) => ({
      educador: ed.educador,
      totalBase: ed.totalBase,
      ativosBase: ed.ativosBase,
      inativosBase: ed.inativosBase,
      mantidosConcluidosCancelados: ed.mantidosConcluidosCancelados,
      concluidos8Aulas: ed.concluidos8Aulas,
      inglesValidos: ed.inglesValidos,
      zerados: ed.zerados,
      atrasados: ed.atrasados,
      retencaoAlunos: ed.retencaoAlunos,
      aulasRetidas: ed.aulasRetidas,
      alunosNovos: ed.alunosNovos,
      aulasRealizadasBase: ed.aulasRealizadasBase,
      aulasMetaBase: ed.aulasMetaBase,
      percentualPacote: ed.aulasMetaBase > 0 ? Math.min(100, Math.round((ed.aulasRealizadasBase / ed.aulasMetaBase) * 10000) / 100) : 0,
      mediaPresenca: ed.totalBase > 0 ? Math.round((ed.somaPresenca / ed.totalBase) * 100) / 100 : 0,
    }))
    .sort((a, b) => b.totalBase - a.totalBase || b.percentualPacote - a.percentualPacote);

  const summary = {
    totalFormacoes: sorted.length,
    totalContratosDistintos: new Set(sorted.map((item) => item.contrato)).size,
    // Métricas oficiais da Base Fixa Mensal
    baseTravada: hasLockedBase,
    origemBase: baseMensal?.origem || 'DINAMICA',
    fechadaEm: baseMensal?.fechada_em || null,
    qtdManualOverride: manualOverride > 0 ? manualOverride : null,
    totalBaseFixa: officialBaseCount,
    totalBaseDetectada: detectedBaseCount,
    totalAtivosInicio,
    totalInativosInicio,
    totalAtivosAtuaisNaBase,
    totalInativosAtuaisNaBase,
    totalConcluidosMantidos,
    totalCanceladosMantidos,
    totalMantidosSaidaMes: totalConcluidosMantidos + totalCanceladosMantidos,
    totalAulasPacoteBase,
    totalAulasExtrasBase,
    totalAulasMetaMes,
    totalAulasEsperadasSemana,
    saldoAulasSemana: totalAulasPacoteBase - totalAulasEsperadasSemana,
    faltamPara80Pct: Math.max(0, Math.ceil(totalAulasMetaMes * 0.8) - totalAulasPacoteBase),
    faltamPara100Pct: Math.max(0, totalAulasMetaMes - totalAulasPacoteBase),
    percentualPacoteBase,
    percentualEsperadoSemana,
    // Indicadores operacionais (sobre a Base Fixa)
    totalPacotesConcluidos8Aulas,
    totalDentroOuAcimaEstimado,
    totalAbaixoOuMuitoAbaixo,
    totalAtrasadosSemana,
    totalSemAulaNoMes,
    totalComRetencaoBase,
    totalAulasRetidasBase,
    totalInglesBase,
    totalAusentesGestaoSemIngles,
    totalMaisAgendamentosBase,
    totalUmaAulaPorDiaBase,
    mediaPercentualPacote: percentualPacoteBase,
    mediaPercentualPresenca,
    // Fora da base (informativo separado)
    totalAlunosNovos: newContractsSet.size,
    aulasAlunosNovos,
    totalForaDaBase: outsideBaseSet.size,
  };

  return {
    pacotesCompilado: sorted,
    resumo: summary,
    porEducador,
    educadoresDisponiveis: [...new Set(sorted.map((item) => item.educador).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
  };
}

function buildSnapshotFromBaseOnly(baseMensal, franquiaConfig = null) {
  const month = Number(baseMensal.mes);
  const year = Number(baseMensal.ano);
  const availability = availableLessons(month, year, new Date());
  const { pacotesCompilado, resumo, porEducador, educadoresDisponiveis } = reconcileAndSummarizePacotes([], {
    baseMensal,
    franquiaConfig,
    month,
    year,
    availableCount: availability.lessons,
    weekNumber: availability.week,
  });

  return {
    codigoFranquia: Number(baseMensal.codigo_franquia),
    nomeFranquia: text(baseMensal.nomeFranquia || baseMensal.nome_franquia, `Franquia #${baseMensal.codigo_franquia}`),
    mes: month,
    ano: year,
    numeroSemanaConsiderada: availability.week,
    qtdAulaDisponivelPadrao: availability.lessons,
    ehMesCorrente: availability.isCurrentMonth,
    ultimaSincronizacaoEm: null,
    resumo,
    porEducador,
    educadoresDisponiveis,
    pacotesCompilado,
    pacotesDetalhado: [],
    totalContratosProcessados: pacotesCompilado.length,
    fonte: 'Base Inicial (aguardando atualização de aulas)',
  };
}

function findCol(headers = [], aliases = []) {
  const normalized = headers.map((h) => normalizePlain(h));
  for (const alias of aliases) {
    const target = normalizePlain(alias);
    const exact = normalized.findIndex((h) => h === target);
    if (exact !== -1) return exact;
    const partial = normalized.findIndex((h) => h.includes(target));
    if (partial !== -1) return partial;
  }
  return -1;
}

function detectarTipoPlanilhaPacotes(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) return 'DESCONHECIDA';
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, blankrows: false });
  const headerIdx = rows.findIndex((r) => Array.isArray(r) && r.some((c) => normalizePlain(c).includes('contrato')));
  const headers = (rows[headerIdx !== -1 ? headerIdx : 0] || []).map((c) => String(c || '').trim());
  const hasGestaoCols = findCol(headers, ['qtd aula realizada', 'percentual pacote', '% pacote', 'aluno novo']) !== -1;
  if (hasGestaoCols) return 'GESTAO_PACOTES';
  if (findCol(headers, ['contrato', 'codigo contrato']) !== -1) return 'COMERCIAL_CONTRATO';
  return 'DESCONHECIDA';
}

function parsePlanilhaBaseComercial(buffer, { mes, ano, apenasContendoAtiv = true } = {}) {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw new Error('A planilha não contém nenhuma aba.');

  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, blankrows: false });
  if (!rows || !rows.length) throw new Error('A planilha enviada está vazia.');

  let nomeFranquiaDetectado = '';
  for (const row of rows.slice(0, 6)) {
    if (!Array.isArray(row)) continue;
    for (const cell of row) {
      const str = String(cell || '').trim();
      const schoolMatch = str.match(/nome\s*escola\s*:\s*(.+)/i);
      if (schoolMatch) {
        nomeFranquiaDetectado = schoolMatch[1].trim();
        break;
      }
    }
    if (nomeFranquiaDetectado) break;
  }

  let headerIdx = rows.findIndex((r) => Array.isArray(r) && r.some((c) => normalizePlain(c).includes('contrato')));
  if (headerIdx === -1) headerIdx = 0;
  const headers = (rows[headerIdx] || []).map((c) => String(c || '').trim());

  const colContrato = findCol(headers, ['contrato', 'codigo contrato', 'matricula']);
  const colAluno = findCol(headers, ['nome aluno', 'aluno', 'nome']);
  const colEducador = findCol(headers, ['educador', 'professor', 'instrutor']);
  const colStatus = findCol(headers, ['status contrato', 'status']);
  const colTipo = findCol(headers, ['tipo contrato', 'tipo']);
  const colDataCadastro = findCol(headers, ['data cadastro contrato', 'data cadastro', 'data matricula']);
  const colAlunoNovo = findCol(headers, ['aluno novo']);
  const colTelAluno = findCol(headers, ['telefone aluno', 'celular aluno', 'telefone', 'celular']);
  const colTelResp = findCol(headers, ['telefone responsavel', 'celular responsavel']);
  const colTurno = findCol(headers, ['turno']);
  const colPresencas = findCol(headers, ['presencas', 'presenca']);
  const colFaltas = findCol(headers, ['faltas', 'falta']);
  const colReposicoes = findCol(headers, ['reposicoes', 'reposicao']);
  const colPctPresenca = findCol(headers, ['% presenca', 'percentual presenca']);

  if (colContrato === -1) {
    throw new Error('Coluna "Contrato" não encontrada. Exporte a planilha em Comercial -> Contrato.');
  }

  const contractMap = new Map();
  let totalLidos = 0;
  let ignoradosAlunosNovos = 0;
  let ignoradosForaFiltroAtiv = 0;
  let ignoradosMesFuturo = 0;

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!Array.isArray(row) || !row.length) continue;

    const rawContrato = row[colContrato];
    const contratoStr = String(rawContrato ?? '').trim();
    if (!contratoStr || /^nome escola:/i.test(contratoStr) || /^total/i.test(contratoStr)) continue;

    const contrato = Number(contratoStr);
    if (!Number.isFinite(contrato) || contrato <= 0) continue;
    totalLidos += 1;

    const status = colStatus !== -1 ? text(row[colStatus], 'Ativo') : 'Ativo';
    const rawDataCadastro = colDataCadastro !== -1 ? row[colDataCadastro] : null;
    const cadastroParts = monthParts(rawDataCadastro);
    const explicitNovo = colAlunoNovo !== -1 && normalizePlain(row[colAlunoNovo]) === 'sim';
    const isNewInMonth = explicitNovo || Boolean(cadastroParts && cadastroParts.month === Number(mes) && cadastroParts.year === Number(ano));

    if (isEnrolledAfterMonth(cadastroParts, mes, ano)) {
      ignoradosMesFuturo += 1;
      continue;
    }
    if (isNewInMonth) {
      ignoradosAlunosNovos += 1;
      continue;
    }
    if (apenasContendoAtiv && !statusContainsAtiv(status)) {
      ignoradosForaFiltroAtiv += 1;
      continue;
    }

    if (!contractMap.has(contrato)) {
      contractMap.set(contrato, {
        contrato,
        aluno: colAluno !== -1 ? text(row[colAluno], `Contrato #${contrato}`) : `Contrato #${contrato}`,
        educador: colEducador !== -1 ? text(row[colEducador], 'Sem educador') : 'Sem educador',
        status_inicial: status,
        tipo_contrato: colTipo !== -1 ? text(row[colTipo], 'Normal') : 'Normal',
        data_cadastro: cadastroParts
          ? `${cadastroParts.year}-${String(cadastroParts.month).padStart(2, '0')}-${String(cadastroParts.day).padStart(2, '0')}`
          : null,
        telefone_aluno: colTelAluno !== -1 ? text(row[colTelAluno]) : '',
        telefone_responsavel: colTelResp !== -1 ? text(row[colTelResp]) : '',
        turno: colTurno !== -1 ? text(row[colTurno]) : '',
        presencas_comercial: colPresencas !== -1 ? numeric(row[colPresencas], 0) : 0,
        faltas_comercial: colFaltas !== -1 ? numeric(row[colFaltas], 0) : 0,
        reposicoes_comercial: colReposicoes !== -1 ? numeric(row[colReposicoes], 0) : 0,
        pct_presenca_comercial: colPctPresenca !== -1 ? numeric(row[colPctPresenca], 0) : 0,
      });
    }
  }

  const contratos = Array.from(contractMap.values()).sort((a, b) => a.aluno.localeCompare(b.aluno, 'pt-BR'));
  if (!contratos.length) {
    throw new Error('Nenhum contrato elegível foi encontrado na planilha para compor a Base Fixa.');
  }

  const totalInativosInicio = contratos.filter((c) => isStatusInativo(c.status_inicial)).length;
  const totalAtivosInicio = contratos.length - totalInativosInicio;

  return {
    nomeFranquiaDetectado,
    contratos,
    totalLidos,
    totalBase: contratos.length,
    totalAtivosInicio,
    totalInativosInicio,
    ignoradosAlunosNovos,
    ignoradosForaFiltroAtiv,
    ignoradosMesFuturo,
  };
}

function parsePlanilhaGestaoPacotes(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw new Error('A planilha não contém nenhuma aba.');

  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, blankrows: false });
  if (!rows || !rows.length) throw new Error('A planilha enviada está vazia.');

  let headerIdx = rows.findIndex((r) => Array.isArray(r) && r.some((c) => normalizePlain(c).includes('contrato')));
  if (headerIdx === -1) headerIdx = 0;
  const headers = (rows[headerIdx] || []).map((c) => String(c || '').trim());

  const colContrato = findCol(headers, ['contrato']);
  const colStatusContrato = findCol(headers, ['status contrato', 'status']);
  const colEducador = findCol(headers, ['educador']);
  const colAluno = findCol(headers, ['aluno', 'nome aluno']);
  const colAlunoNovo = findCol(headers, ['aluno novo']);
  const colPctPacote = findCol(headers, ['percentual pacote', '% pacote', 'pct pacote']);
  const colQtdAula = findCol(headers, ['qtd aula realizada', 'aulas realizadas']);
  const colQtdExtra = findCol(headers, ['qtd aula extra', 'aulas extras', 'aula extra']);
  const colQtdAgend = findCol(headers, ['qtd agendamento', 'qtd agendamentos']);
  const colFormacao = findCol(headers, ['formacao']);
  const colStatusFormacao = findCol(headers, ['status formacao']);
  const colCursos = findCol(headers, ['cursos', 'curso']);
  const colDias = findCol(headers, ['dias agendamento', 'dias agendamentos']);
  const colHoras = findCol(headers, ['horas agendamento', 'horarios agendamentos']);
  const colEstimativa = findCol(headers, ['estimativa conclusao aulas', 'estimativa']);
  const colSemanal = findCol(headers, ['aula semanal realizada', 'aula semanal']);
  const colPresencas = findCol(headers, ['presencas', 'presenca']);
  const colFaltas = findCol(headers, ['faltas', 'falta']);
  const colReposicoes = findCol(headers, ['reposicoes', 'reposicao']);
  const colPctPresenca = findCol(headers, ['% presenca', 'percentual presenca']);

  if (colContrato === -1 || colQtdAula === -1) {
    throw new Error('Planilha inválida para Gestão de Pacotes (esperado colunas "Contrato" e "Qtd Aula Realizada").');
  }

  const items = [];
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!Array.isArray(row) || !row.length) continue;
    const contrato = Number(String(row[colContrato] ?? '').trim());
    if (!Number.isFinite(contrato) || contrato <= 0) continue;

    const qtdAula = Math.max(0, numeric(row[colQtdAula], 0));
    const qtdExtra = colQtdExtra !== -1 ? Math.max(0, numeric(row[colQtdExtra], 0)) : Math.max(0, qtdAula - 8);

    items.push({
      contratoCurso: contrato * 10 + (items.filter((it) => it.contrato === contrato).length + 1),
      contrato,
      statusContrato: colStatusContrato !== -1 ? text(row[colStatusContrato], 'Ativo') : 'Ativo',
      educador: colEducador !== -1 ? text(row[colEducador], 'Sem educador') : 'Sem educador',
      aluno: colAluno !== -1 ? text(row[colAluno], `Contrato #${contrato}`) : `Contrato #${contrato}`,
      alunoNovo: colAlunoNovo !== -1 && normalizePlain(row[colAlunoNovo]) === 'sim' ? 'Sim' : 'Não',
      percentualPacote: colPctPacote !== -1 ? numeric(row[colPctPacote], Math.round((Math.min(8, qtdAula) / 8) * 10000) / 100) : Math.round((Math.min(8, qtdAula) / 8) * 10000) / 100,
      qtdAulaRealizada: Math.min(8, qtdAula),
      qtdAulaRealizadaTotal: qtdAula + (qtdAula <= 8 ? qtdExtra : 0),
      qtdAulaExtra: qtdExtra,
      qtdAgendamento: colQtdAgend !== -1 ? numeric(row[colQtdAgend], 0) : 0,
      formacao: colFormacao !== -1 ? text(row[colFormacao], 'Formação') : 'Formação',
      codigoStatusFormacao: 1,
      statusFormacao: colStatusFormacao !== -1 ? text(row[colStatusFormacao], 'Ativo') : 'Ativo',
      cursos: colCursos !== -1 ? text(row[colCursos]) : '',
      diasAgendamento: colDias !== -1 ? text(row[colDias]) : '',
      horasAgendamento: colHoras !== -1 ? text(row[colHoras]) : '',
      estimativaConclusaoAulas: colEstimativa !== -1 ? text(row[colEstimativa]) : '',
      aulaSemanalRealizada: colSemanal !== -1 ? text(row[colSemanal], qtdAula > 0 ? 'Sim' : 'Não') : (qtdAula > 0 ? 'Sim' : 'Não'),
      presencas: colPresencas !== -1 ? numeric(row[colPresencas], 0) : 0,
      faltas: colFaltas !== -1 ? numeric(row[colFaltas], 0) : 0,
      reposicoes: colReposicoes !== -1 ? numeric(row[colReposicoes], 0) : 0,
      porcentagemPresenca: colPctPresenca !== -1 ? numeric(row[colPctPresenca], 0) : 0,
    });
  }

  if (!items.length) {
    throw new Error('Nenhuma linha válida de Gestão de Pacotes foi encontrada na planilha.');
  }

  return items;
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

async function syncPackageSnapshot(session, franchiseId, month, year, options = {}) {
  const { baseMensal = null, franquiaConfig = null, onProgress = null } = options;
  const emitProgress = (payload) => {
    if (typeof onProgress === 'function') {
      try { onProgress(payload); } catch (_err) { /* ignore */ }
    }
  };

  const franchise = session.franchises.find((item) => item.codigoFranquia === Number(franchiseId));
  if (!franchise) throw new Error('Esta franquia não está autorizada para o usuário MoveEdu conectado.');

  emitProgress({ stage: 'starting', processed: 0, total: 0, percent: 5, message: 'Conectando à API da franquia no MoveEdu…' });
  await resolveFranchiseApi(session, franchiseId);

  const [franchiseData, types, collaborators, catalog, currentCoursesAllStatuses] = await Promise.all([
    moveEduGet(session, `Franquia/ObterFranquia?codigoFranquia=${franchiseId}`),
    moveEduGet(session, `TipoContrato/ObterTiposContrato?codigoEmpresa=${franchise.codigoEmpresa}&novoRegistro=false`),
    moveEduGet(session, `Colaborador/ObterColaboradores?codigoFranquia=${franchiseId}&somenteColaboradoresAtivos=false`).catch(() => []),
    moveEduGet(session, `Materia/Listar?codigo=0&codigoTipoMateria=0&codigoParceiro=0&codigoExterno=0&nome=&sigla=&codigoFranquia=${franchiseId}&codigoEmpresa=${franchise.codigoEmpresa}&degustacao=`).catch(() => []),
    moveEduGet(session, `ContratoCursoMateria/ObterDadosCursosAtuais?codigoFranquia=${franchiseId}&codigoEmpresa=${franchise.codigoEmpresa}&cancelados=true&inativos=true&concluidos=true&desistentes=true`).catch(() => []),
  ]);

  const contractTypes = asArray(types).filter((item) => field(item, 'Codigo') != null);
  let eligibleTypes = contractTypes.filter((item) => field(item, 'GeradorReceita') === true || String(field(item, 'GeradorReceita')).toLowerCase() === 'true');
  if (!eligibleTypes.length) eligibleTypes = contractTypes;
  const eligibleTypeSet = new Set(eligibleTypes.map((item) => Number(field(item, 'Codigo'))).filter(Number.isFinite));
  const typeCodes = [...eligibleTypeSet];
  if (!typeCodes.length) throw new Error('MoveEdu não retornou tipos de contrato para esta franquia.');

  emitProgress({ stage: 'listing', processed: 0, total: 0, percent: 12, message: 'Listando contratos ativos, inativos e da base fixa…' });

  const activeContracts = asArray(await moveEduGet(session,
    `Contrato/ObterContratosAtivosPorTipo?codigoFranquia=${franchiseId}&codigosTipoContrato=${encodeURIComponent(typeCodes.join(','))}`));

  // Unificar contratos: Ativos + Inativos (contendo "ativ") + Todos os contratos travados na Base Fixa do Mês (mesmo que tenham concluído/cancelado!)
  const candidateContracts = new Map();

  for (const contract of activeContracts) {
    const id = Number(field(contract, 'Codigo') || 0);
    if (id > 0) candidateContracts.set(id, { contract, fromBase: false });
  }

  // Adicionar contratos de ObterDadosCursosAtuais com status contendo "ativ" (Inativos) quando ainda não há base fechada
  const hasLockedBase = Boolean(baseMensal && baseMensal.travada !== false && Array.isArray(baseMensal.contratos) && baseMensal.contratos.length > 0);
  if (!hasLockedBase) {
    for (const row of asArray(currentCoursesAllStatuses)) {
      const id = Number(field(row, 'CodigoContrato') || 0);
      const st = text(field(row, 'StatusContrato'));
      if (id > 0 && !candidateContracts.has(id) && statusContainsAtiv(st)) {
        candidateContracts.set(id, { contract: { Codigo: id }, fromBase: false, fallbackRow: row });
      }
    }
  }

  // Garantir consulta de 100% dos contratos da Base Fixa Mensal (para capturar Concluídos e Cancelados durante o mês!)
  if (Array.isArray(baseMensal?.contratos)) {
    for (const baseEntry of baseMensal.contratos) {
      const id = Number(baseEntry?.contrato || 0);
      if (id > 0) {
        const existing = candidateContracts.get(id);
        candidateContracts.set(id, {
          contract: existing?.contract || { Codigo: id },
          fromBase: true,
          baseEntry,
        });
      }
    }
  }

  const candidateList = Array.from(candidateContracts.entries()).map(([contractId, meta]) => ({ contractId, ...meta }));
  const totalCandidates = candidateList.length;

  const collaboratorNames = new Map(asArray(collaborators).map((item) => [
    Number(field(item, 'CodigoColaborador', 'Codigo')),
    text(field(item, 'NomeColaborador')),
  ]));
  const freeSubjects = new Map(asArray(catalog).map((item) => [
    Number(field(item, 'Codigo')),
    String(field(item, 'Gratis') || '').toUpperCase() === 'S',
  ]));
  const now = new Date();
  const availability = availableLessons(month, year, now);
  const availableCount = availability.lessons;

  let processedCount = 0;
  emitProgress({
    stage: 'contracts',
    processed: 0,
    total: totalCandidates,
    percent: 15,
    message: `Consultando frequência de ${totalCandidates} contratos…`,
  });

  const contractResults = await mapLimit(candidateList, 8, async ({ contractId, contract, fromBase, baseEntry }) => {
    try {
      const query = new URLSearchParams({
        CodigoContrato: String(contractId),
        CodigoEmpresa: String(franchise.codigoEmpresa),
        CodigoFranquia: String(franchiseId),
      });
      const [screen, frequencies] = await Promise.all([
        moveEduGet(session, `Contrato/PesquisarDadosTelaContrato?${query}`).catch(() => null),
        moveEduGet(session, `PresencaFalta/ObterPresencaFaltasPorContrato?codigoContrato=${contractId}`).catch(() => []),
      ]);

      processedCount += 1;
      if (processedCount % 6 === 0 || processedCount === totalCandidates) {
        emitProgress({
          stage: 'contracts',
          processed: processedCount,
          total: totalCandidates,
          percent: Math.min(94, 15 + Math.round((processedCount / Math.max(1, totalCandidates)) * 78)),
          message: `Sincronizando contratos (${processedCount} de ${totalCandidates})…`,
        });
      }

      if (!screen && !fromBase) return null;

      const contractInfo = field(screen, 'Contrato') || field(field(screen, 'ContratoAvancado'), 'Contrato') || contract || {};
      const tipoContratoCode = Number(field(contractInfo, 'CodigoTipoContrato') || 0);
      if (!fromBase && tipoContratoCode > 0 && eligibleTypeSet.size > 0 && !eligibleTypeSet.has(tipoContratoCode)) {
        return null;
      }

      const contractStatusDescription = field(field(field(screen, 'ContratoAvancado'), 'DadosContrato'), 'DescricaoStatus');
      const student = field(screen, 'AlunoPessoa');
      const studentPessoa = field(student, 'Pessoa') || {};
      const studentInfo = Object.keys(studentPessoa).length ? studentPessoa : (field(student, 'Aluno') || {});
      const studentName = text(
        field(studentInfo, 'NomePessoaNomeFantasia') ||
        field(field(screen, 'ContratoAvancado'), 'DadosContrato')?.NomeAluno ||
        baseEntry?.aluno,
        `Aluno #${field(contractInfo, 'CodigoAluno') || contractId}`
      );
      const telefoneAluno = text(field(studentPessoa, 'TelefoneCelular', 'TelefoneResidencial'), baseEntry?.telefone_aluno || '');
      const teacherId = Number(field(contractInfo, 'CodigoColaboradorPedagogico') || 0);
      const teacher = collaboratorNames.get(teacherId) ||
        asArray(field(screen, 'ColaboradoresAtivos'))
          .map((item) => [Number(field(item, 'CodigoColaborador', 'Codigo')), text(field(item, 'NomeColaborador'))])
          .find(([id]) => id === teacherId)?.[1] ||
        baseEntry?.educador ||
        'Sem educador';

      const courses = asArray(field(screen, 'Cursos'));
      const subjects = asArray(field(screen, 'Materias'));
      const schedules = asArray(field(screen, 'Agendamentos'));
      const presences = asArray(frequencies);
      const matriculationDate = field(contractInfo, 'DataInsert') || baseEntry?.data_cadastro || null;
      const enrollment = monthParts(matriculationDate);

      if (!fromBase && isEnrolledAfterMonth(enrollment, month, year)) {
        return null;
      }

      const isNewStudent = Boolean(enrollment && enrollment.month === Number(month) && enrollment.year === Number(year));

      return {
        contractId,
        fromBase,
        baseEntry,
        contractInfo,
        contractStatusDescription,
        studentName,
        telefoneAluno,
        teacher,
        matriculationDate,
        isNewStudent,
        courses,
        subjects,
        schedules,
        presences,
      };
    } catch (_err) {
      processedCount += 1;
      return null;
    }
  });

  emitProgress({ stage: 'compiling', processed: totalCandidates, total: totalCandidates, percent: 96, message: 'Calculando indicadores da Base Fixa e por educador…' });

  const rawCompiled = [];
  const detailed = [];
  const moveeduFaltas = [];

  for (const item of contractResults.filter(Boolean)) {
    for (const frequency of item.presences) {
      if (!text(field(frequency, 'PresencaOuFalta')).toUpperCase().startsWith('F')) continue;
      const rawDate = field(frequency, 'Data');
      const parts = monthParts(rawDate);
      if (!parts || parts.month !== Number(month) || parts.year !== Number(year)) continue;
      const date = new Date(parts.year, parts.month - 1, parts.day, 12);
      const time = timeText(field(frequency, 'Hora'));
      const courseName = text(field(frequency, 'NomeCurso') || field(frequency, 'Materia'), 'Curso não informado');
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
  }

  for (const item of contractResults.filter(Boolean)) {
    const contractStatusCode = numeric(field(item.contractInfo, 'CodigoStatusContrato'), 1);
    const contractStatus = text(item.contractStatusDescription, item.baseEntry?.status_inicial || statusName(contractStatusCode));
    const firstContractCourseId = Number(field(item.courses[0], 'Codigo') || 0);
    let emittedForContract = false;

    for (const course of item.courses) {
      const contractCourseId = Number(field(course, 'Codigo') || 0);
      if (!contractCourseId) continue;
      const courseSubjects = item.subjects.filter((subject) => Number(field(subject, 'CodigoContratoCurso') || firstContractCourseId) === contractCourseId);
      const eligibleSubjects = courseSubjects.filter((subject) => {
        const subjectId = Number(field(subject, 'CodigoMateria') || 0);
        const degustacao = String(field(subject, 'Degustacao') || 'N').toUpperCase() === 'S';
        const free = freeSubjects.get(subjectId) === true;
        return !degustacao && !free;
      });
      if (!eligibleSubjects.length) continue;

      const courseName = text(field(course, 'NomeCurso'), 'Formação');
      const ehInglesCourse = isTextIngles(courseName) || eligibleSubjects.some((subject) => {
        const classification = normalizePlain(text(field(subject, 'Classificacao')));
        return classification === 'ingles' || isTextIngles(field(subject, 'NomeMateria'));
      });

      const courseSchedules = item.schedules.filter((schedule) => Number(field(schedule, 'CodigoContratoCurso') || firstContractCourseId) === contractCourseId);
      const courseFrequencies = item.presences.filter((presence) => Number(field(presence, 'CodigoContratoCurso') || firstContractCourseId) === contractCourseId);
      const classEntries = [];
      let syntheticId = item.contractId * 10000;
      for (const frequency of courseFrequencies) {
        const explicitCode = field(frequency, 'Codigo');
        const code = explicitCode != null ? Number(explicitCode) : ++syntheticId;
        const kind = text(field(frequency, 'PresencaOuFalta'), 'P').toUpperCase().startsWith('F') ? 'F' : 'P';
        const dateValue = field(frequency, 'Data');
        const hourStr = timeText(field(frequency, 'Hora'));
        const dateParts = monthParts(dateValue);
        const [hh = 0, mm = 0, ss = 0] = hourStr.split(':').map((n) => Number(n) || 0);
        const date = dateParts
          ? new Date(dateParts.year, dateParts.month - 1, dateParts.day, hh, mm, ss)
          : new Date(dateValue || 0);
        if (kind !== 'P') continue;

        const frequencyCourseName = text(field(frequency, 'NomeCurso') || field(frequency, 'Materia'));
        const subject = eligibleSubjects.find((candidate) => text(field(candidate, 'NomeMateria')).toLowerCase() === frequencyCourseName.toLowerCase()) ||
          [...eligibleSubjects].sort((a, b) => numeric(field(a, 'Ordem'), 1) - numeric(field(b, 'Ordem'), 1))[0];
        if (!subject || !dateInMonth(dateValue, month, year)) continue;
        const slotKey = `${dateParts ? `${dateParts.year}-${dateParts.month}-${dateParts.day}` : date.toDateString()}|${hourStr}`;
        if (classEntries.some((entry) => entry.subjectId === Number(field(subject, 'CodigoContratoCursoMateria')) && ((explicitCode != null && entry.code === code) || entry.slotKey === slotKey))) continue;
        const scheduleKind = text(field(frequency, 'Tipo')).toUpperCase();
        const frequencyDate = dateParts;
        const hasReplacement = courseSchedules.some((schedule) => {
          const replacement = monthParts(field(schedule, 'DataReposicao'));
          const extra = monthParts(field(schedule, 'DataAvulso'));
          return (replacement && replacement.year === frequencyDate?.year && replacement.month === frequencyDate?.month && replacement.day === frequencyDate?.day) ||
            (extra && extra.year === frequencyDate?.year && extra.month === frequencyDate?.month && extra.day === frequencyDate?.day);
        });
        const type = scheduleKind.startsWith('R') || courseSchedules.some((schedule) => {
          const rep = monthParts(field(schedule, 'DataReposicao'));
          return rep && rep.year === frequencyDate?.year && rep.month === frequencyDate?.month && rep.day === frequencyDate?.day;
        }) ? 'Reposição' : (hasReplacement ? 'Avulso' : 'Normal');
        classEntries.push({ subjectId: Number(field(subject, 'CodigoContratoCursoMateria')), subjectName: text(field(subject, 'NomeMateria')), date, code, slotKey, type });
      }

      const monthFrequencies = courseFrequencies.filter((frequency) => dateInMonth(field(frequency, 'Data'), month, year));
      const distinctCount = (predicate) => {
        return new Set(monthFrequencies.filter(predicate).map((frequency, idx) => {
          const explicit = field(frequency, 'Codigo');
          if (explicit != null) return `id:${explicit}`;
          const dp = monthParts(field(frequency, 'Data'));
          const hr = timeText(field(frequency, 'Hora'));
          return `${dp ? `${dp.year}-${dp.month}-${dp.day}` : idx}|${hr}|${text(field(frequency, 'PresencaOuFalta'))}`;
        })).size;
      };
      const attendance = distinctCount((frequency) => text(field(frequency, 'PresencaOuFalta'), 'P').toUpperCase().startsWith('P'));
      const absences = distinctCount((frequency) => text(field(frequency, 'PresencaOuFalta'), '').toUpperCase().startsWith('F'));
      const replacements = distinctCount((frequency) => text(field(frequency, 'PresencaOuFalta'), 'P').toUpperCase().startsWith('P') && text(field(frequency, 'Tipo'), '').toUpperCase().startsWith('R'));
      const fixedSchedules = courseSchedules.filter((schedule) => !field(schedule, 'DataReposicao') && !field(schedule, 'DataAvulso'));
      const days = [...new Set(fixedSchedules.map((schedule) => {
        const day = Number(field(schedule, 'DiaDaSemana'));
        return WEEKDAYS[day] || text(field(schedule, 'DiaDaSemanaTexto'));
      }).filter(Boolean))];
      const times = [...new Set(fixedSchedules.map((schedule) => timeText(field(schedule, 'HoraInicio'))))];
      const totalQtdAgendamento = fixedSchedules.reduce((sum, schedule) => sum + Math.max(1, numeric(field(schedule, 'QtdAula'), 1)), 0);

      const totalLessons = classEntries.length;
      const packageLessons = Math.min(8, totalLessons);
      let completionEstimate = estimate(packageLessons, availableCount);
      let weeklyClassCompleted = packageLessons ? 'Sim' : 'Não';

      if (availability.isCurrentMonth && ['Abaixo do estimado', 'Muito abaixo do estimado'].includes(completionEstimate)) {
        const weekDay = now.getDay();
        const currentTime = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
        const futureSchedule = courseSchedules.some((schedule) => {
          const dateRep = field(schedule, 'DataReposicao');
          const dateAvul = field(schedule, 'DataAvulso');
          const active = (!dateRep && !dateAvul) || (dateRep && new Date(dateRep) >= new Date(now.getFullYear(), now.getMonth(), now.getDate())) ||
            (dateAvul && new Date(dateAvul) >= new Date(now.getFullYear(), now.getMonth(), now.getDate()));
          const day = Number(field(schedule, 'DiaDaSemana'));
          const [h, m, s] = timeText(field(schedule, 'HoraFim')).split(':').map(Number);
          const hasNotPassed = weekDay < day || (weekDay === day && currentTime < h * 3600 + m * 60 + (s || 0));
          const daysAhead = (day - weekDay + 7) % 7;
          const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysAhead);
          return active && hasNotPassed && next.getMonth() === now.getMonth();
        });
        if (futureSchedule) {
          completionEstimate = estimate(packageLessons, (availability.week - 1) * 2);
          weeklyClassCompleted = 'Não';
        }
      }

      const denominator = attendance + Math.max(0, absences - replacements);
      const attendanceRate = attendance <= 0 || denominator <= 0 ? 0 : Math.min(100, Math.round((attendance / denominator) * 10000) / 100);
      const subjectNames = [...new Set(eligibleSubjects.map((subject) => text(field(subject, 'NomeMateria')).trim()).filter(Boolean))];
      const statusCode = numeric(field(course, 'CodigoStatus'), 1);

      emittedForContract = true;
      rawCompiled.push({
        contratoCurso: contractCourseId,
        contrato: item.contractId,
        statusContrato: contractStatus,
        educador: item.teacher,
        aluno: item.studentName,
        alunoNovo: item.isNewStudent ? 'Sim' : 'Não',
        ehIngles: ehInglesCourse,
        percentualPacote: ehInglesCourse && !item.isNewStudent ? 100 : Math.min(100, Math.round((packageLessons / 8) * 10000) / 100),
        qtdAulaRealizada: ehInglesCourse && !item.isNewStudent ? 8 : packageLessons,
        qtdAulaRealizadaTotal: ehInglesCourse && !item.isNewStudent ? Math.max(8, totalLessons) : totalLessons,
        qtdAulaExtra: Math.max(0, totalLessons - 8),
        formacao: courseName,
        codigoStatusFormacao: statusCode,
        statusFormacao: text(field(course, 'DescricaoStatus'), statusCode === 1 ? 'Ativo' : 'Concluído'),
        cursos: subjectNames.join(', '),
        diasAgendamento: days.join(', '),
        horasAgendamento: times.join(', '),
        qtdAgendamento: totalQtdAgendamento,
        estimativaConclusaoAulas: completionEstimate,
        aulaSemanalRealizada: weeklyClassCompleted,
        presencas: attendance,
        faltas: absences,
        reposicoes: replacements,
        porcentagemPresenca: attendanceRate,
        telefoneAluno: item.telefoneAluno,
        dataCadastro: item.matriculationDate ? isoDate(item.matriculationDate).slice(0, 10) : null,
      });

      const perSubject = new Map();
      for (const entry of classEntries.sort((a, b) => a.subjectName.localeCompare(b.subjectName, 'pt-BR') || a.date - b.date)) {
        const number = (perSubject.get(entry.subjectId) || 0) + 1;
        perSubject.set(entry.subjectId, number);
        detailed.push({
          contratoCurso: contractCourseId,
          contrato: item.contractId,
          aluno: item.studentName,
          curso: entry.subjectName,
          aula: number,
          dataRegistro: isoDate(entry.date),
          dataMatricula: isoDate(item.matriculationDate),
          origem: 'Frequência MoveEdu',
          tipoAula: entry.type,
        });
      }
    }

    // Se o contrato veio da Base Fixa ou de Inativos mas não teve formação elegível listada em Cursos,
    // preservamos a linha com as frequências do mês para que ele NUNCA saia da contagem!
    if (!emittedForContract && (item.fromBase || statusContainsAtiv(contractStatus)) && !item.isNewStudent) {
      const monthFrequencies = item.presences.filter((frequency) => dateInMonth(field(frequency, 'Data'), month, year));
      const presencas = monthFrequencies.filter((f) => text(field(f, 'PresencaOuFalta'), 'P').toUpperCase().startsWith('P')).length;
      const faltas = monthFrequencies.filter((f) => text(field(f, 'PresencaOuFalta'), '').toUpperCase().startsWith('F')).length;
      const reposicoes = monthFrequencies.filter((f) => text(field(f, 'Tipo'), '').toUpperCase().startsWith('R')).length;
      const packageLessons = Math.min(8, presencas);

      rawCompiled.push({
        contratoCurso: item.contractId,
        contrato: item.contractId,
        statusContrato: contractStatus,
        educador: item.teacher,
        aluno: item.studentName,
        alunoNovo: 'Não',
        percentualPacote: Math.min(100, Math.round((packageLessons / 8) * 10000) / 100),
        qtdAulaRealizada: packageLessons,
        qtdAulaRealizadaTotal: presencas,
        qtdAulaExtra: Math.max(0, presencas - 8),
        formacao: text(item.courses[0] && field(item.courses[0], 'NomeCurso'), 'Contrato da Base'),
        codigoStatusFormacao: contractStatusCode,
        statusFormacao: contractStatus,
        cursos: '',
        diasAgendamento: '',
        horasAgendamento: '',
        qtdAgendamento: 0,
        estimativaConclusaoAulas: estimate(packageLessons, availableCount),
        aulaSemanalRealizada: packageLessons > 0 ? 'Sim' : 'Não',
        presencas,
        faltas,
        reposicoes,
        porcentagemPresenca: presencas + faltas > 0 ? Math.min(100, Math.round((presencas / (presencas + Math.max(0, faltas - reposicoes))) * 10000) / 100) : 0,
        telefoneAluno: item.telefoneAluno,
        dataCadastro: item.matriculationDate ? isoDate(item.matriculationDate).slice(0, 10) : null,
      });
    }
  }

  const nomeFranquia = text(field(franchiseData, 'NomeFranquia'), franchise.nomeFranquia);

  // Se ainda não havia Base Fixa salva para este mês, congela automaticamente a partir dos contratos com "ativ" (Ativos + Inativos)
  const effectiveBase = hasLockedBase
    ? baseMensal
    : buildBaseDocFromItems(rawCompiled, {
        codigoFranquia: Number(franchiseId),
        nomeFranquia,
        mes: Number(month),
        ano: Number(year),
        origem: 'AUTO_PRIMEIRA_SYNC',
      });

  const { pacotesCompilado, resumo, porEducador, educadoresDisponiveis } = reconcileAndSummarizePacotes(rawCompiled, {
    baseMensal: effectiveBase,
    franquiaConfig,
    month: Number(month),
    year: Number(year),
    availableCount,
    weekNumber: availability.week,
  });

  emitProgress({ stage: 'done', processed: totalCandidates, total: totalCandidates, percent: 100, message: 'Sincronização concluída!' });

  return {
    codigoFranquia: Number(franchiseId),
    nomeFranquia,
    mes: Number(month),
    ano: Number(year),
    numeroSemanaConsiderada: availability.week,
    qtdAulaDisponivelPadrao: availableCount,
    ehMesCorrente: availability.isCurrentMonth,
    ultimaSincronizacaoEm: new Date().toISOString(),
    resumo,
    porEducador,
    educadoresDisponiveis,
    pacotesCompilado,
    pacotesDetalhado: detailed,
    faltasMoveEdu: moveeduFaltas,
    baseGeradaAutomaticamente: !hasLockedBase ? effectiveBase : null,
    totalContratosProcessados: contractResults.filter(Boolean).length,
    fonte: 'MoveEdu (Frequência)',
    fonteAulas: 'FREQUENCIA_API',
    snapshotId: crypto.randomUUID(),
  };
}

module.exports = {
  loginMoveEdu,
  syncPackageSnapshot,
  availableLessons,
  statusContainsAtiv,
  reconcileAndSummarizePacotes,
  buildBaseDocFromItems,
  buildSnapshotFromBaseOnly,
  detectarTipoPlanilhaPacotes,
  parsePlanilhaBaseComercial,
  parsePlanilhaGestaoPacotes,
  field,
};
