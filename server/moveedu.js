const crypto = require('crypto');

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
  if (typeof value === 'string') {
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() };
}

function dateInMonth(value, month, year) {
  const parts = monthParts(value);
  return Boolean(parts && parts.month === Number(month) && parts.year === Number(year));
}

function text(value, fallback = '') {
  return value === undefined || value === null ? fallback : String(value);
}

function numeric(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function isoDate(value) {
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

const WEEKDAYS = ['Domingo', 'Segunda-Feira', 'Terça-Feira', 'Quarta-Feira', 'Quinta-Feira', 'Sexta-Feira', 'Sábado'];

function statusName(code) {
  return ({ 1: 'Ativo', 2: 'Concluído', 3: 'Cancelado' })[Number(code)] || 'Inativo/Desistente';
}

function availableLessons(month, year, now) {
  if (Number(month) !== now.getMonth() + 1 || Number(year) !== now.getFullYear()) return 8;
  let first = new Date(now.getFullYear(), now.getMonth(), 1);
  let monday = (8 - first.getDay()) % 7;
  first.setDate(first.getDate() + monday);
  if (now.getDate() <= first.getDate()) {
    first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    monday = (8 - first.getDay()) % 7;
    first.setDate(first.getDate() + monday);
  }
  const week = Math.max(1, Math.min(4, Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - first) / 604800000) + 1));
  return { week, lessons: week * 2 };
}

function estimate(lessons, available) {
  if (!lessons) return 'Não realizou aula no mês';
  const diff = lessons - available;
  if (diff === 0) return 'Dentro do estimado';
  if (diff === 1) return 'Acima do estimado';
  if (diff === -1) return 'Abaixo do estimado';
  return diff > 1 ? 'Muito acima do estimado' : 'Muito abaixo do estimado';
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

async function syncPackageSnapshot(session, franchiseId, month, year) {
  const franchise = session.franchises.find((item) => item.codigoFranquia === Number(franchiseId));
  if (!franchise) throw new Error('Esta franquia não está autorizada para o usuário MoveEdu conectado.');
  await resolveFranchiseApi(session, franchiseId);

  const [franchiseData, types, collaborators, catalog] = await Promise.all([
    moveEduGet(session, `Franquia/ObterFranquia?codigoFranquia=${franchiseId}`),
    moveEduGet(session, `TipoContrato/ObterTiposContrato?codigoEmpresa=${franchise.codigoEmpresa}&novoRegistro=false`),
    moveEduGet(session, `Colaborador/ObterColaboradores?codigoFranquia=${franchiseId}&somenteColaboradoresAtivos=false`).catch(() => []),
    moveEduGet(session, `Materia/Listar?codigo=0&codigoTipoMateria=0&codigoParceiro=0&codigoExterno=0&nome=&sigla=&codigoFranquia=${franchiseId}&codigoEmpresa=${franchise.codigoEmpresa}&degustacao=`).catch(() => []),
  ]);

  const contractTypes = asArray(types).filter((item) => field(item, 'Codigo') != null);
  let eligibleTypes = contractTypes.filter((item) => field(item, 'GeradorReceita') === true || String(field(item, 'GeradorReceita')).toLowerCase() === 'true');
  if (!eligibleTypes.length) eligibleTypes = contractTypes;
  const typeCodes = eligibleTypes.map((item) => Number(field(item, 'Codigo'))).filter(Number.isFinite);
  if (!typeCodes.length) throw new Error('MoveEdu não retornou tipos de contrato para esta franquia.');

  const contracts = asArray(await moveEduGet(session,
    `Contrato/ObterContratosAtivosPorTipo?codigoFranquia=${franchiseId}&codigosTipoContrato=${encodeURIComponent(typeCodes.join(','))}`));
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
  const availableCount = typeof availability === 'number' ? availability : availability.lessons;

  const contractResults = await mapLimit(contracts, 8, async (contract) => {
    const contractId = Number(field(contract, 'Codigo') || 0);
    if (!contractId) return null;
    const query = new URLSearchParams({ CodigoContrato: String(contractId), CodigoEmpresa: String(franchise.codigoEmpresa), CodigoFranquia: String(franchiseId) });
    const [screen, frequencies] = await Promise.all([
      moveEduGet(session, `Contrato/PesquisarDadosTelaContrato?${query}`),
      moveEduGet(session, `PresencaFalta/ObterPresencaFaltasPorContrato?codigoContrato=${contractId}`),
    ]);
    const contractInfo = field(screen, 'Contrato') || field(field(screen, 'ContratoAvancado'), 'Contrato') || contract;
    const contractStatusDescription = field(field(field(screen, 'ContratoAvancado'), 'DadosContrato'), 'DescricaoStatus');
    const student = field(screen, 'AlunoPessoa');
    const studentInfo = field(student, 'Pessoa') || field(student, 'Aluno') || {};
    const studentName = text(field(studentInfo, 'NomePessoaNomeFantasia') || field(field(screen, 'ContratoAvancado'), 'DadosContrato')?.NomeAluno, `Aluno #${field(contractInfo, 'CodigoAluno') || ''}`);
    const teacherId = Number(field(contractInfo, 'CodigoColaboradorPedagogico') || 0);
    const teacher = collaboratorNames.get(teacherId) || asArray(field(screen, 'ColaboradoresAtivos')).map((item) => [Number(field(item, 'CodigoColaborador', 'Codigo')), text(field(item, 'NomeColaborador'))]).find(([id]) => id === teacherId)?.[1] || 'Sem educador';
    const courses = asArray(field(screen, 'Cursos'));
    const subjects = asArray(field(screen, 'Materias'));
    const schedules = asArray(field(screen, 'Agendamentos'));
    const presences = asArray(frequencies);
    const matriculationDate = field(contractInfo, 'DataInsert');
    const enrollment = monthParts(matriculationDate);
    const isNewStudent = enrollment?.month === Number(month) && enrollment?.year === Number(year);
    const ccIds = new Set(courses.map((item) => Number(field(item, 'Codigo') || 0)));

    return {
      contractId,
      contractInfo,
      contractStatusDescription,
      studentName,
      teacher,
      matriculationDate,
      isNewStudent,
      courses,
      subjects,
      schedules,
      presences,
      ccIds,
    };
  });

  const compiled = [];
  const detailed = [];
  const moveeduFaltas = [];
  for (const item of contractResults.filter(Boolean)) {
    for (const frequency of item.presences) {
      if (!text(field(frequency, 'PresencaOuFalta')).trim().toUpperCase().startsWith('F')) continue;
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
    const contractStatus = text(item.contractStatusDescription, statusName(contractStatusCode));
    const firstContractCourseId = Number(field(item.courses[0], 'Codigo') || 0);
    for (const course of item.courses) {
      const contractCourseId = Number(field(course, 'Codigo') || 0);
      if (!contractCourseId) continue;
      const courseSubjects = item.subjects.filter((subject) => Number(field(subject, 'CodigoContratoCurso') || firstContractCourseId) === contractCourseId);
      const eligibleSubjects = courseSubjects.filter((subject) => {
        const subjectId = Number(field(subject, 'CodigoMateria') || 0);
        const free = freeSubjects.get(subjectId) === true;
        const classification = text(field(subject, 'Classificacao')).trim().toLowerCase();
        return !free && classification !== 'ingles';
      });
      if (!eligibleSubjects.length) continue;

      const courseSchedules = item.schedules.filter((schedule) => Number(field(schedule, 'CodigoContratoCurso') || firstContractCourseId) === contractCourseId);
      const courseFrequencies = item.presences.filter((presence) => Number(field(presence, 'CodigoContratoCurso') || firstContractCourseId) === contractCourseId);
      const classEntries = [];
      let syntheticId = item.contractId * 10000;
      for (const frequency of courseFrequencies) {
        const code = Number(field(frequency, 'Codigo') || ++syntheticId);
        const kind = text(field(frequency, 'PresencaOuFalta'), 'P').toUpperCase().startsWith('F') ? 'F' : 'P';
        const dateValue = field(frequency, 'Data');
        const date = new Date(dateValue || 0);
        const key = `${code}`;
        if (kind !== 'P') continue;

        const frequencyCourseName = text(field(frequency, 'NomeCurso'));
        const subject = eligibleSubjects.find((candidate) => text(field(candidate, 'NomeMateria')).toLowerCase() === frequencyCourseName.toLowerCase()) ||
          [...eligibleSubjects].sort((a, b) => numeric(field(a, 'Ordem'), 1) - numeric(field(b, 'Ordem'), 1))[0];
        if (!subject || !dateInMonth(dateValue, month, year)) continue;
        if (classEntries.some((entry) => entry.subjectId === Number(field(subject, 'CodigoContratoCursoMateria')) && (entry.code === code || (entry.date.toDateString() === date.toDateString() && entry.date.getTime() === date.getTime())))) continue;
        const scheduleKind = text(field(frequency, 'Tipo')).toUpperCase();
        const frequencyDate = monthParts(dateValue);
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
        classEntries.push({ subjectId: Number(field(subject, 'CodigoContratoCursoMateria')), subjectName: text(field(subject, 'NomeMateria')), date, code, type });
      }

      const monthFrequencies = courseFrequencies.filter((frequency) => dateInMonth(field(frequency, 'Data'), month, year));
      const distinctCount = (predicate) => {
        let generatedId = item.contractId * 10000;
        return new Set(monthFrequencies.filter(predicate).map((frequency) => Number(field(frequency, 'Codigo') || ++generatedId))).size;
      };
      const attendance = distinctCount((frequency) => text(field(frequency, 'PresencaOuFalta'), 'P').toUpperCase().startsWith('P'));
      const absences = distinctCount((frequency) => text(field(frequency, 'PresencaOuFalta'), '').toUpperCase().startsWith('F'));
      const replacements = distinctCount((frequency) => text(field(frequency, 'Tipo'), '').toUpperCase().startsWith('R'));
      const fixedSchedules = courseSchedules.filter((schedule) => !field(schedule, 'DataReposicao') && !field(schedule, 'DataAvulso'));
      const days = [...new Set(fixedSchedules.map((schedule) => {
        const day = Number(field(schedule, 'DiaDaSemana'));
        return WEEKDAYS[day] || text(field(schedule, 'DiaDaSemanaTexto'));
      }).filter(Boolean))];
      const times = [...new Set(fixedSchedules.map((schedule) => timeText(field(schedule, 'HoraInicio'))))];
      const lessons = classEntries.length;
      let completionEstimate = estimate(lessons, availableCount);
      let weeklyClassCompleted = lessons ? 'Sim' : 'Não';

      if (availability && typeof availability === 'object' && ['Abaixo do estimado', 'Muito abaixo do estimado'].includes(completionEstimate)) {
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
          completionEstimate = estimate(lessons, (availability.week - 1) * 2);
          weeklyClassCompleted = 'Não';
        }
      }

      const denominator = attendance + (absences - replacements);
      const attendanceRate = attendance <= 0 || denominator <= 0 ? 0 : Math.min(100, Math.round((attendance / denominator) * 10000) / 100);
      const courseName = text(field(course, 'NomeCurso'), 'Formação');
      const subjectNames = [...new Set(eligibleSubjects.map((subject) => text(field(subject, 'NomeMateria')).trim()).filter(Boolean))];
      const statusCode = numeric(field(course, 'CodigoStatus'), 1);
      compiled.push({
        contratoCurso: contractCourseId,
        contrato: item.contractId,
        statusContrato: contractStatus,
        educador: item.teacher,
        aluno: item.studentName,
        alunoNovo: item.isNewStudent ? 'Sim' : 'Não',
        percentualPacote: Math.min(100, Math.round((lessons / 8) * 10000) / 100),
        qtdAulaRealizada: lessons,
        qtdAulaExtra: Math.max(0, lessons - 8),
        formacao: courseName,
        codigoStatusFormacao: statusCode,
        statusFormacao: text(field(course, 'DescricaoStatus'), statusCode === 1 ? 'Ativo' : 'Concluído'),
        cursos: subjectNames.join(', '),
        diasAgendamento: days.join(', '),
        horasAgendamento: times.join(', '),
        qtdAgendamento: new Set(fixedSchedules.map((schedule) => Number(field(schedule, 'CodigoAgendamentoAluno') || 0))).size,
        estimativaConclusaoAulas: completionEstimate,
        aulaSemanalRealizada: weeklyClassCompleted,
        presencas: attendance,
        faltas: absences,
        reposicoes: replacements,
        porcentagemPresenca: attendanceRate,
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
  }

  const sorted = compiled.sort((a, b) => a.aluno.localeCompare(b.aluno, 'pt-BR'));
  const total = sorted.length;
  const summary = {
    totalFormacoes: total,
    totalContratosDistintos: new Set(sorted.map((item) => item.contrato)).size,
    totalAlunosNovos: sorted.filter((item) => item.alunoNovo === 'Sim').length,
    totalPacotesConcluidos8Aulas: sorted.filter((item) => item.qtdAulaRealizada >= 8).length,
    totalDentroOuAcimaEstimado: sorted.filter((item) => ['Dentro do estimado', 'Acima do estimado', 'Muito acima do estimado'].includes(item.estimativaConclusaoAulas)).length,
    totalAbaixoOuMuitoAbaixo: sorted.filter((item) => ['Abaixo do estimado', 'Muito abaixo do estimado'].includes(item.estimativaConclusaoAulas)).length,
    totalSemAulaNoMes: sorted.filter((item) => item.estimativaConclusaoAulas === 'Não realizou aula no mês').length,
    mediaPercentualPacote: total ? Math.round(sorted.reduce((sum, item) => sum + item.percentualPacote, 0) / total * 100) / 100 : 0,
    mediaPercentualPresenca: total ? Math.round(sorted.reduce((sum, item) => sum + item.porcentagemPresenca, 0) / total * 100) / 100 : 0,
  };

  return {
    codigoFranquia: Number(franchiseId),
    nomeFranquia: text(field(franchiseData, 'NomeFranquia'), franchise.nomeFranquia),
    mes: Number(month),
    ano: Number(year),
    numeroSemanaConsiderada: typeof availability === 'number' ? 4 : availability.week,
    qtdAulaDisponivelPadrao: availableCount,
    ehMesCorrente: Number(month) === now.getMonth() + 1 && Number(year) === now.getFullYear(),
    ultimaSincronizacaoEm: new Date().toISOString(),
    resumo: summary,
    educadoresDisponiveis: [...new Set(sorted.map((item) => item.educador).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    pacotesCompilado: sorted,
    pacotesDetalhado: detailed,
    faltasMoveEdu: moveeduFaltas,
    totalContratosProcessados: contractResults.filter(Boolean).length,
    fonte: 'MoveEdu',
    snapshotId: crypto.randomUUID(),
  };
}

module.exports = { loginMoveEdu, syncPackageSnapshot, field };
