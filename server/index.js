const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const express = require('express');
const http = require('http');
const os = require('os');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { Server } = require('socket.io');
const {
  addActivity,
  computeStats,
  createFalta,
  createNote,
  createReposicoesFromFaltas,
  createReposicao,
  createUser,
  deleteFalta,
  deleteNote,
  deleteReposicao,
  deleteRefreshToken,
  deleteRefreshTokensByUserId,
  getFaltaById,
  getRefreshToken,
  getPacoteAulaSnapshot,
  getPacoteBaseMensal,
  getPacoteFranquiaConfig,
  getRecentActivity,
  getReposicaoById,
  listKnownPacoteFranchises,
  saveRefreshToken,
  saveMoveEduFranchises,
  saveMoveEduFaltasSnapshot,
  savePacoteAulaSnapshot,
  savePacoteBaseMensal,
  savePacoteFranquiaConfig,
  deletePacoteBaseMensal,
  getUserByEmail,
  getUserById,
  getNoteById,
  initializeDatabase,
  listAuditoria,
  listFaltas,
  listNotes,
  listReposicoes,
  listUsers,
  normalizeText,
  sanitizeUser,
  saveAuditoriaBatch,
  syncFaltasFromAuditoria,
  updateFalta,
  updateNote,
  updateReposicao,
  updateUser,
} = require('./db');
const {
  loginMoveEdu,
  syncPackageSnapshot,
  availableLessons,
  reconcileAndSummarizePacotes,
  buildBaseDocFromItems,
  buildSnapshotFromBaseOnly,
  detectarTipoPlanilhaPacotes,
  parsePlanilhaBaseComercial,
  parsePlanilhaGestaoPacotes,
} = require('./moveedu');

const multer = require('multer');
const XLSX = require('xlsx');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

const app = express();
const server = http.createServer(app);

const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT || 3001);
const JWT_SECRET = process.env.JWT_SECRET || 'reposys-dev-secret-change-me';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '12h';
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'reposys-dev-refresh-secret-change-me';
const JWT_REFRESH_EXPIRES_IN = process.env.JWT_REFRESH_EXPIRES_IN || '30d';
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || process.env.ALLOWED_ORIGINS || '*';
const NODE_ENV = process.env.NODE_ENV || 'development';
const moveEduSessions = new Map();

function buildAllowedOrigins() {
  if (FRONTEND_ORIGIN === '*') return '*';

  const configured = FRONTEND_ORIGIN.split(',')
    .map((value) => value.trim())
    .filter(Boolean);

  if (NODE_ENV !== 'development') {
    return configured;
  }

  return Array.from(new Set([
    ...configured,
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:3001',
    'http://127.0.0.1:3001',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:4173',
    'http://127.0.0.1:4173',
  ]));
}

const ALLOWED_ORIGINS = buildAllowedOrigins();

function isAllowedDevelopmentOrigin(origin) {
  if (NODE_ENV !== 'development' || !origin) return false;

  try {
    const parsed = new URL(origin);
    if (!['http:', 'https:'].includes(parsed.protocol)) return false;

    return /^(localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})$/.test(parsed.hostname);
  } catch (_error) {
    return false;
  }
}

const corsOptions = {
  origin(origin, callback) {
    if (ALLOWED_ORIGINS === '*') {
      callback(null, true);
      return;
    }

    if (!origin || ALLOWED_ORIGINS.includes(origin) || isAllowedDevelopmentOrigin(origin)) {
      callback(null, true);
      return;
    }

    callback(new Error(`Origem não permitida pelo CORS: ${origin}`));
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
};

const io = new Server(server, {
  cors: corsOptions,
});

app.use(cors(corsOptions));
app.use(express.json());

function signToken(user) {
  return jwt.sign(
    { sub: user.id, role: user.role, email: user.email, nome: user.nome },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );
}

function signRefreshToken(user) {
  return jwt.sign(
    { sub: user.id, type: 'refresh' },
    JWT_REFRESH_SECRET,
    { expiresIn: JWT_REFRESH_EXPIRES_IN }
  );
}

function parseExpiresAt(token) {
  const decoded = jwt.decode(token);
  if (!decoded?.exp) return null;
  return new Date(decoded.exp * 1000).toISOString();
}

function getConfiguredAdminSummary() {
  const email = process.env.ADMIN_EMAIL || 'admin@example.com';
  const password = process.env.ADMIN_PASSWORD ? '[definida via ambiente]' : '[defina ADMIN_PASSWORD no server/.env]';
  return `${email} / ${password}`;
}

function getTokenFromHeader(header = '') {
  if (!header.startsWith('Bearer ')) return null;
  return header.slice(7);
}

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

const authRequired = asyncHandler(async (req, res, next) => {
  const token = getTokenFromHeader(req.headers.authorization);
  if (!token) {
    return res.status(401).json({ error: 'Token ausente' });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = await getUserById(payload.sub);
    if (!user) {
      return res.status(401).json({ error: 'Usuário inválido ou inativo' });
    }

    req.user = sanitizeUser(user);
    next();
  } catch (_error) {
    return res.status(401).json({ error: 'Token inválido' });
  }
});

function requireRoles(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Não autenticado' });
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Sem permissão para esta ação' });
    }
    next();
  };
}

function canManageNote(user, note) {
  if (!user || !note) return false;
  return user.role === 'admin' || Number(note.created_by) === Number(user.id);
}

function getNetworkUrls(port) {
  const interfaces = os.networkInterfaces();
  const urls = new Set();

  Object.values(interfaces).forEach((entries = []) => {
    entries.forEach((entry) => {
      if (!entry || entry.internal || entry.family !== 'IPv4') return;
      urls.add(`http://${entry.address}:${port}`);
    });
  });

  return Array.from(urls).sort();
}

io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error('Token ausente'));

    const payload = jwt.verify(token, JWT_SECRET);
    const user = await getUserById(payload.sub);
    if (!user) return next(new Error('Usuário inválido'));

    socket.user = sanitizeUser(user);
    next();
  } catch (_error) {
    next(new Error('Não autorizado'));
  }
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, database: 'mongodb' });
});

app.post('/api/auth/login', asyncHandler(async (req, res) => {
  const email = normalizeText(req.body.email).toLowerCase();
  const password = String(req.body.password || '');

  if (!email || !password) {
    return res.status(400).json({ error: 'Email e senha são obrigatórios' });
  }

  const user = await getUserByEmail(email);
  if (!user || !user.ativo) {
    return res.status(401).json({ error: 'Credenciais inválidas' });
  }

  const isValid = bcrypt.compareSync(password, user.password_hash);
  if (!isValid) {
    return res.status(401).json({ error: 'Credenciais inválidas' });
  }

  const safeUser = sanitizeUser(user);
  const token = signToken(safeUser);
  const refreshToken = signRefreshToken(safeUser);
  await deleteRefreshTokensByUserId(safeUser.id);
  await saveRefreshToken({
    token: refreshToken,
    userId: safeUser.id,
    expiresAt: parseExpiresAt(refreshToken),
  });
  const activity = await addActivity('LOGIN', `Login realizado por ${safeUser.nome}`, { role: safeUser.role }, safeUser.id);
  io.emit('activity', activity);
  res.json({ token, refreshToken, user: safeUser });
}));

app.post('/api/auth/moveedu/login', asyncHandler(async (req, res) => {
  const username = normalizeText(req.body.username).toUpperCase();
  const password = String(req.body.password || '');
  if (!username || !password) return res.status(400).json({ error: 'Usuário MoveEdu e senha são obrigatórios' });

  let session;
  try {
    session = await loginMoveEdu(username, password, req.body.ambiente);
  } catch (error) {
    return res.status(401).json({ error: error.message || 'Não foi possível autenticar no MoveEdu.' });
  }

  const email = `${username.toLowerCase()}@moveedu.local`;
  const role = username === 'G100853' ? 'admin' : 'viewer';
  let user = await getUserByEmail(email);
  if (!user) {
    user = await createUser({
      nome: session.nome,
      email,
      password: crypto.randomBytes(36).toString('hex'),
      role,
      ativo: true,
    });
  } else {
    await updateUser(user.id, { nome: session.nome, role, ativo: true });
    user = await getUserByEmail(email);
  }

  await saveMoveEduFranchises(user.id, session.franchises);
  moveEduSessions.set(Number(user.id), session);

  const safeUser = sanitizeUser(user);
  const token = signToken(safeUser);
  const refreshToken = signRefreshToken(safeUser);
  await deleteRefreshTokensByUserId(safeUser.id);
  await saveRefreshToken({ token: refreshToken, userId: safeUser.id, expiresAt: parseExpiresAt(refreshToken) });
  const activity = await addActivity('LOGIN', `Login MoveEdu realizado por ${username}`, { role, provider: 'moveedu' }, safeUser.id);
  io.emit('activity', activity);
  res.json({ token, refreshToken, user: safeUser, franquias: session.franchises, autenticadoMoveEdu: true });
}));

app.get('/api/auth/me', authRequired, (req, res) => {
  res.json(req.user);
});

app.get('/api/pacotes-aula/franquias', authRequired, asyncHandler(async (req, res) => {
  const user = await getUserById(req.user.id);
  const userFranchises = Array.isArray(user?.moveedu_franchises) ? user.moveedu_franchises : [];
  if (req.user.role === 'admin' || req.user.role === 'manager') {
    const known = await listKnownPacoteFranchises(userFranchises);
    if (known.length > 0) return res.json(known);
    return res.json([{ codigoFranquia: 1, codigoEmpresa: 1, nomeFranquia: 'Unidade Principal' }]);
  }
  res.json(userFranchises);
}));

function serializeBaseMensalMeta(baseMensal) {
  if (!baseMensal) return null;
  return {
    codigoFranquia: Number(baseMensal.codigo_franquia),
    nomeFranquia: baseMensal.nomeFranquia || baseMensal.nome_franquia || '',
    mes: Number(baseMensal.mes),
    ano: Number(baseMensal.ano),
    travada: baseMensal.travada !== false,
    origem: baseMensal.origem || 'DINAMICA',
    arquivoOrigem: baseMensal.arquivo_origem || null,
    qtdManualOverride: baseMensal.qtd_manual_override ? Number(baseMensal.qtd_manual_override) : null,
    totalBase: Number(baseMensal.qtd_manual_override || baseMensal.total_base || (baseMensal.contratos?.length ?? 0)),
    totalContratosLista: Array.isArray(baseMensal.contratos) ? baseMensal.contratos.length : 0,
    totalAtivosInicio: Number(baseMensal.total_ativos_inicio || 0),
    totalInativosInicio: Number(baseMensal.total_inativos_inicio || 0),
    fechadaEm: baseMensal.fechada_em || baseMensal.updated_at || null,
  };
}

function hydratePacoteSnapshot(snapshot, baseMensal, mes, ano, franquiaConfig = null) {
  if (!snapshot && !baseMensal) return null;
  if (!snapshot && baseMensal) {
    const fromBase = buildSnapshotFromBaseOnly(baseMensal, franquiaConfig);
    return {
      ...fromBase,
      baseMensal: serializeBaseMensalMeta(baseMensal),
      franquiaConfig: franquiaConfig || { educadoresIngles: [], contratosIngles: [], contratosExcluidosIngles: [] },
    };
  }

  const availability = availableLessons(mes, ano, new Date());
  const reconciled = reconcileAndSummarizePacotes(snapshot.pacotesCompilado || [], {
    baseMensal,
    franquiaConfig,
    month: mes,
    year: ano,
    availableCount: snapshot.qtdAulaDisponivelPadrao ?? availability.lessons,
    weekNumber: snapshot.numeroSemanaConsiderada ?? availability.week,
  });

  return {
    ...snapshot,
    pacotesCompilado: reconciled.pacotesCompilado,
    resumo: reconciled.resumo,
    porEducador: reconciled.porEducador,
    educadoresDisponiveis: reconciled.educadoresDisponiveis,
    baseMensal: serializeBaseMensalMeta(baseMensal),
    franquiaConfig: franquiaConfig || { educadoresIngles: [], contratosIngles: [], contratosExcluidosIngles: [] },
  };
}

async function assertPacoteFranchiseAccess(req, codigoFranquia) {
  if (req.user.role === 'admin' || req.user.role === 'manager') return true;
  const user = await getUserById(req.user.id);
  const allowed = Array.isArray(user?.moveedu_franchises)
    ? user.moveedu_franchises.map((item) => Number(item.codigoFranquia))
    : [];
  return allowed.includes(Number(codigoFranquia));
}

app.get('/api/pacotes-aula', authRequired, asyncHandler(async (req, res) => {
  const codigoFranquia = Number(req.query.codigoFranquia);
  const mes = Number(req.query.mes);
  const ano = Number(req.query.ano);
  if (!Number.isInteger(codigoFranquia) || codigoFranquia <= 0 || !Number.isInteger(mes) || mes < 1 || mes > 12 || !Number.isInteger(ano) || ano < 2000 || ano > 2100) {
    return res.status(400).json({ error: 'Informe franquia, mês e ano válidos.' });
  }
  if (!(await assertPacoteFranchiseAccess(req, codigoFranquia))) {
    return res.status(403).json({ error: 'Sem acesso a esta franquia.' });
  }

  const [snapshot, baseMensal, franquiaConfig] = await Promise.all([
    getPacoteAulaSnapshot(codigoFranquia, mes, ano),
    getPacoteBaseMensal(codigoFranquia, mes, ano),
    getPacoteFranquiaConfig(codigoFranquia),
  ]);

  res.json(hydratePacoteSnapshot(snapshot, baseMensal, mes, ano, franquiaConfig));
}));

app.post('/api/pacotes-aula/atualizar', authRequired, requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const codigoFranquia = Number(req.body.codigoFranquia);
  const mes = Number(req.body.mes);
  const ano = Number(req.body.ano);
  if (!Number.isInteger(codigoFranquia) || codigoFranquia <= 0 || !Number.isInteger(mes) || mes < 1 || mes > 12 || !Number.isInteger(ano) || ano < 2000 || ano > 2100) {
    return res.status(400).json({ error: 'Informe franquia, mês e ano válidos.' });
  }
  const session = moveEduSessions.get(Number(req.user.id));
  if (!session) return res.status(409).json({ error: 'A sessão MoveEdu expirou. Entre novamente com seu usuário MoveEdu para atualizar ou importe a planilha.' });

  const [existingSnapshot, initialBase, franquiaConfig] = await Promise.all([
    getPacoteAulaSnapshot(codigoFranquia, mes, ano),
    getPacoteBaseMensal(codigoFranquia, mes, ano),
    getPacoteFranquiaConfig(codigoFranquia),
  ]);
  let baseMensal = initialBase;

  const synchronized = await syncPackageSnapshot(session, codigoFranquia, mes, ano, {
    baseMensal,
    franquiaConfig,
    onProgress: (progress) => {
      io.emit('pacotes:sync-progress', {
        codigoFranquia,
        mes,
        ano,
        ...progress,
      });
    },
  });

  if (synchronized.baseGeradaAutomaticamente) {
    baseMensal = await savePacoteBaseMensal({
      ...synchronized.baseGeradaAutomaticamente,
      fechada_por: req.user.id,
    });
  }

  const moveEduFaltas = synchronized.faltasMoveEdu || [];
  let snapshot = { ...synchronized };
  delete snapshot.faltasMoveEdu;
  delete snapshot.baseGeradaAutomaticamente;

  // Se o mês já possui Aulas Concluídas oficiais importadas do Gestão de Pacotes,
  // preserva a contagem oficial de aulas concluídas e usa a API MoveEdu apenas para complementar status, telefones e faltas!
  if (existingSnapshot?.fonteAulas === 'GESTAO_PACOTES' && req.body.forcarSobrescreverAulas !== true) {
    const prevByContrato = new Map(
      (existingSnapshot.pacotesCompilado || []).map((row) => [Number(row.contrato), row])
    );
    const mergedRaw = (snapshot.pacotesCompilado || []).map((row) => {
      const prev = prevByContrato.get(Number(row.contrato));
      if (!prev) return row;
      return {
        ...row,
        qtdAulaRealizada: prev.qtdAulaRealizada,
        qtdAulaRealizadaTotal: prev.qtdAulaRealizadaTotal ?? prev.qtdAulaRealizada,
        qtdAulaExtra: prev.qtdAulaExtra,
        percentualPacote: prev.percentualPacote,
        estimativaConclusaoAulas: prev.estimativaConclusaoAulas,
        aulaSemanalRealizada: prev.aulaSemanalRealizada,
      };
    });
    const reconciled = reconcileAndSummarizePacotes(mergedRaw, {
      baseMensal,
      franquiaConfig,
      month: mes,
      year: ano,
      availableCount: snapshot.qtdAulaDisponivelPadrao,
      weekNumber: snapshot.numeroSemanaConsiderada,
    });
    snapshot = {
      ...snapshot,
      pacotesCompilado: reconciled.pacotesCompilado,
      resumo: reconciled.resumo,
      porEducador: reconciled.porEducador,
      educadoresDisponiveis: reconciled.educadoresDisponiveis,
      fonte: 'Gestão de Pacotes + Complemento MoveEdu',
      fonteAulas: 'GESTAO_PACOTES',
    };
  }

  await saveMoveEduFaltasSnapshot(codigoFranquia, moveEduFaltas, snapshot.ultimaSincronizacaoEm, mes, ano);
  await savePacoteAulaSnapshot(snapshot);
  io.emit('falta:updated', { origem: 'MOVEEDU', codigoFranquia, total: moveEduFaltas.length });
  io.emit('pacotes:updated', { codigoFranquia, mes, ano, totalBaseFixa: snapshot.resumo?.totalBaseFixa });

  const activity = await addActivity('MOVEEDU_SYNC', `Pacotes de aula atualizados para a franquia ${codigoFranquia}`, {
    codigoFranquia,
    mes,
    ano,
    totalBaseFixa: snapshot.resumo?.totalBaseFixa,
    percentualPacoteBase: snapshot.resumo?.percentualPacoteBase,
  }, req.user.id);
  io.emit('activity', activity);

  res.json(hydratePacoteSnapshot(snapshot, baseMensal, mes, ano, franquiaConfig));
}));

app.post('/api/pacotes-aula/base/importar', authRequired, requireRoles('admin', 'manager'), upload.any(), asyncHandler(async (req, res) => {
  const uploadedFiles = req.files || (req.file ? [req.file] : []);
  if (!uploadedFiles.length) {
    return res.status(400).json({ error: 'Selecione a planilha de Comercial -> Contrato (.xls ou .xlsx).' });
  }

  const codigoFranquia = Number(req.body.codigoFranquia || 1);
  const mes = Number(req.body.mes);
  const ano = Number(req.body.ano);
  const apenasContendoAtiv = String(req.body.apenasContendoAtiv ?? 'true').toLowerCase() !== 'false';

  if (!Number.isInteger(codigoFranquia) || codigoFranquia <= 0 || !Number.isInteger(mes) || mes < 1 || mes > 12 || !Number.isInteger(ano) || ano < 2000 || ano > 2100) {
    return res.status(400).json({ error: 'Informe franquia, mês e ano válidos.' });
  }

  const file = uploadedFiles[0];
  let parsed;
  try {
    parsed = parsePlanilhaBaseComercial(file.buffer, { mes, ano, apenasContendoAtiv });
  } catch (error) {
    return res.status(400).json({ error: error.message || 'Falha ao ler a planilha de Base Inicial.' });
  }

  const [existingSnapshot, franquiaConfig] = await Promise.all([
    getPacoteAulaSnapshot(codigoFranquia, mes, ano),
    getPacoteFranquiaConfig(codigoFranquia),
  ]);
  const nomeFranquia = normalizeText(req.body.nomeFranquia) || parsed.nomeFranquiaDetectado || existingSnapshot?.nomeFranquia || `Franquia #${codigoFranquia}`;

  const baseMensal = await savePacoteBaseMensal({
    codigo_franquia: codigoFranquia,
    nomeFranquia,
    mes,
    ano,
    travada: true,
    origem: 'PLANILHA_COMERCIAL',
    arquivo_origem: file.originalname,
    qtd_manual_override: null,
    total_base: parsed.totalBase,
    total_ativos_inicio: parsed.totalAtivosInicio,
    total_inativos_inicio: parsed.totalInativosInicio,
    contratos: parsed.contratos,
    fechada_em: new Date().toISOString(),
    fechada_por: req.user.id,
  });

  let updatedSnapshot = existingSnapshot;
  if (existingSnapshot) {
    const hydrated = hydratePacoteSnapshot({ ...existingSnapshot, nomeFranquia }, baseMensal, mes, ano, franquiaConfig);
    const toPersist = { ...hydrated };
    delete toPersist.baseMensal;
    delete toPersist.franquiaConfig;
    await savePacoteAulaSnapshot(toPersist);
    updatedSnapshot = toPersist;
  }

  io.emit('pacotes:updated', { codigoFranquia, mes, ano, totalBaseFixa: parsed.totalBase });
  const activity = await addActivity('PACOTES_BASE', `Base fixa de ${mes}/${ano} travada via planilha (${parsed.totalBase} contratos: ${parsed.totalAtivosInicio} ativos + ${parsed.totalInativosInicio} inativos)`, {
    codigoFranquia,
    mes,
    ano,
    arquivo: file.originalname,
    totalBase: parsed.totalBase,
  }, req.user.id);
  io.emit('activity', activity);

  res.json({
    message: `Base fixa travada com ${parsed.totalBase} contratos (${parsed.totalAtivosInicio} ativos e ${parsed.totalInativosInicio} inativos).`,
    importStats: {
      arquivo: file.originalname,
      totalLidos: parsed.totalLidos,
      totalBase: parsed.totalBase,
      totalAtivosInicio: parsed.totalAtivosInicio,
      totalInativosInicio: parsed.totalInativosInicio,
      ignoradosAlunosNovos: parsed.ignoradosAlunosNovos,
      ignoradosForaFiltroAtiv: parsed.ignoradosForaFiltroAtiv,
    },
    snapshot: hydratePacoteSnapshot(updatedSnapshot, baseMensal, mes, ano, franquiaConfig),
  });
}));

app.post('/api/pacotes-aula/importar-gestao', authRequired, requireRoles('admin', 'manager'), upload.any(), asyncHandler(async (req, res) => {
  const uploadedFiles = req.files || (req.file ? [req.file] : []);
  if (!uploadedFiles.length) {
    return res.status(400).json({ error: 'Selecione a planilha do Gestão de Pacotes (.xlsx ou .xls).' });
  }

  const codigoFranquia = Number(req.body.codigoFranquia || 1);
  const mes = Number(req.body.mes);
  const ano = Number(req.body.ano);
  if (!Number.isInteger(codigoFranquia) || codigoFranquia <= 0 || !Number.isInteger(mes) || mes < 1 || mes > 12 || !Number.isInteger(ano) || ano < 2000 || ano > 2100) {
    return res.status(400).json({ error: 'Informe franquia, mês e ano válidos.' });
  }

  const [existingSnapshot, initialBaseGestao, franquiaConfig] = await Promise.all([
    getPacoteAulaSnapshot(codigoFranquia, mes, ano),
    getPacoteBaseMensal(codigoFranquia, mes, ano),
    getPacoteFranquiaConfig(codigoFranquia),
  ]);
  let baseMensal = initialBaseGestao;
  let nomeFranquia = normalizeText(req.body.nomeFranquia) || existingSnapshot?.nomeFranquia || baseMensal?.nomeFranquia || `Franquia #${codigoFranquia}`;

  let commercialFile = null;
  let gestaoFile = null;

  for (const file of uploadedFiles) {
    const tipo = detectarTipoPlanilhaPacotes(file.buffer);
    if (tipo === 'GESTAO_PACOTES') gestaoFile = file;
    else if (tipo === 'COMERCIAL_CONTRATO') commercialFile = file;
  }

  // Se enviou também (ou apenas) a planilha Comercial -> Contrato, trava/atualiza a Base Fixa ("ativ")
  if (commercialFile) {
    try {
      const parsedBase = parsePlanilhaBaseComercial(commercialFile.buffer, { mes, ano, apenasContendoAtiv: true });
      if (parsedBase.nomeFranquiaDetectado) nomeFranquia = parsedBase.nomeFranquiaDetectado;
      baseMensal = await savePacoteBaseMensal({
        codigo_franquia: codigoFranquia,
        nomeFranquia,
        mes,
        ano,
        travada: true,
        origem: 'PLANILHA_COMERCIAL',
        arquivo_origem: commercialFile.originalname,
        qtd_manual_override: null,
        total_base: parsedBase.totalBase,
        total_ativos_inicio: parsedBase.totalAtivosInicio,
        total_inativos_inicio: parsedBase.totalInativosInicio,
        contratos: parsedBase.contratos,
        fechada_em: new Date().toISOString(),
        fechada_por: req.user.id,
      });
    } catch (error) {
      if (!gestaoFile) {
        return res.status(400).json({ error: error.message || 'Não foi possível ler a planilha enviada.' });
      }
    }
  }

  if (!gestaoFile) {
    if (commercialFile && baseMensal) {
      return res.json(hydratePacoteSnapshot(existingSnapshot, baseMensal, mes, ano));
    }
    return res.status(400).json({
      error: 'A planilha enviada não contém as colunas do Gestão de Pacotes ("Qtd Aula Realizada" / "Percentual Pacote"). Exporte em Pedagógico -> Gestão de Pacotes.',
    });
  }

  let rawItems;
  try {
    rawItems = parsePlanilhaGestaoPacotes(gestaoFile.buffer);
  } catch (error) {
    return res.status(400).json({ error: error.message || 'Não foi possível processar a planilha de Gestão de Pacotes.' });
  }

  // Preservar telefones e status de contratos que já constavam na cópia anterior
  if (existingSnapshot?.pacotesCompilado?.length) {
    const prevByContrato = new Map(
      existingSnapshot.pacotesCompilado.map((row) => [Number(row.contrato), row])
    );
    rawItems = rawItems.map((item) => {
      const prev = prevByContrato.get(Number(item.contrato));
      if (!prev) return item;
      return {
        ...item,
        telefoneAluno: item.telefoneAluno || prev.telefoneAluno || '',
        telefoneResponsavel: item.telefoneResponsavel || prev.telefoneResponsavel || '',
        turno: item.turno || prev.turno || '',
      };
    });
  }

  if (!baseMensal) {
    const autoBase = buildBaseDocFromItems(rawItems, {
      codigoFranquia,
      nomeFranquia,
      mes,
      ano,
      origem: 'PLANILHA_GESTAO_PACOTES',
      arquivoOrigem: gestaoFile.originalname,
      userId: req.user.id,
    });
    baseMensal = await savePacoteBaseMensal(autoBase);
  }

  const availability = availableLessons(mes, ano, new Date());
  const reconciled = reconcileAndSummarizePacotes(rawItems, {
    baseMensal,
    franquiaConfig,
    month: mes,
    year: ano,
    availableCount: availability.lessons,
    weekNumber: availability.week,
  });

  const snapshot = {
    codigoFranquia,
    nomeFranquia,
    mes,
    ano,
    numeroSemanaConsiderada: availability.week,
    qtdAulaDisponivelPadrao: availability.lessons,
    ehMesCorrente: availability.isCurrentMonth,
    ultimaSincronizacaoEm: new Date().toISOString(),
    resumo: reconciled.resumo,
    porEducador: reconciled.porEducador,
    educadoresDisponiveis: reconciled.educadoresDisponiveis,
    pacotesCompilado: reconciled.pacotesCompilado,
    pacotesDetalhado: existingSnapshot?.pacotesDetalhado || [],
    totalContratosProcessados: reconciled.pacotesCompilado.length,
    fonte: `Gestão de Pacotes (${gestaoFile.originalname})`,
    fonteAulas: 'GESTAO_PACOTES',
    snapshotId: crypto.randomUUID(),
  };

  await savePacoteAulaSnapshot(snapshot);
  io.emit('pacotes:updated', { codigoFranquia, mes, ano, totalBaseFixa: snapshot.resumo?.totalBaseFixa });

  const activity = await addActivity('PACOTES_IMPORT', `Aulas concluídas atualizadas via Gestão de Pacotes para ${mes}/${ano} (${rawItems.length} registros)`, {
    codigoFranquia,
    mes,
    ano,
    arquivo: gestaoFile.originalname,
  }, req.user.id);
  io.emit('activity', activity);

  res.json(hydratePacoteSnapshot(snapshot, baseMensal, mes, ano, franquiaConfig));
}));

app.post('/api/pacotes-aula/base/fechar-moveedu', authRequired, requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const codigoFranquia = Number(req.body.codigoFranquia);
  const mes = Number(req.body.mes);
  const ano = Number(req.body.ano);
  if (!Number.isInteger(codigoFranquia) || codigoFranquia <= 0 || !Number.isInteger(mes) || mes < 1 || mes > 12 || !Number.isInteger(ano) || ano < 2000 || ano > 2100) {
    return res.status(400).json({ error: 'Informe franquia, mês e ano válidos.' });
  }

  const [snapshot, franquiaConfig] = await Promise.all([
    getPacoteAulaSnapshot(codigoFranquia, mes, ano),
    getPacoteFranquiaConfig(codigoFranquia),
  ]);
  if (!snapshot || !Array.isArray(snapshot.pacotesCompilado) || !snapshot.pacotesCompilado.length) {
    return res.status(400).json({ error: 'Atualize os dados pelo MoveEdu ou importe uma planilha antes de travar a base.' });
  }

  const built = buildBaseDocFromItems(snapshot.pacotesCompilado, {
    codigoFranquia,
    nomeFranquia: snapshot.nomeFranquia,
    mes,
    ano,
    origem: 'MOVEEDU_DIA_1',
    userId: req.user.id,
  });
  const baseMensal = await savePacoteBaseMensal(built);
  const hydrated = hydratePacoteSnapshot(snapshot, baseMensal, mes, ano, franquiaConfig);
  const toPersist = { ...hydrated };
  delete toPersist.baseMensal;
  delete toPersist.franquiaConfig;
  await savePacoteAulaSnapshot(toPersist);

  io.emit('pacotes:updated', { codigoFranquia, mes, ano, totalBaseFixa: baseMensal.total_base });
  res.json(hydrated);
}));

app.put('/api/pacotes-aula/base', authRequired, requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const codigoFranquia = Number(req.body.codigoFranquia);
  const mes = Number(req.body.mes);
  const ano = Number(req.body.ano);
  if (!Number.isInteger(codigoFranquia) || codigoFranquia <= 0 || !Number.isInteger(mes) || mes < 1 || mes > 12 || !Number.isInteger(ano) || ano < 2000 || ano > 2100) {
    return res.status(400).json({ error: 'Informe franquia, mês e ano válidos.' });
  }

  const [snapshot, currentBase, franquiaConfig] = await Promise.all([
    getPacoteAulaSnapshot(codigoFranquia, mes, ano),
    getPacoteBaseMensal(codigoFranquia, mes, ano),
    getPacoteFranquiaConfig(codigoFranquia),
  ]);

  const rawManual = req.body.qtdManualOverride;
  const qtdManualOverride = rawManual === null || rawManual === '' || rawManual === undefined
    ? null
    : Math.max(1, Math.round(Number(rawManual)));

  if (qtdManualOverride !== null && !Number.isFinite(qtdManualOverride)) {
    return res.status(400).json({ error: 'Informe uma quantidade numérica válida para a base.' });
  }

  let baseDoc = currentBase;
  if (!baseDoc) {
    baseDoc = buildBaseDocFromItems(snapshot?.pacotesCompilado || [], {
      codigoFranquia,
      nomeFranquia: normalizeText(req.body.nomeFranquia) || snapshot?.nomeFranquia || `Franquia #${codigoFranquia}`,
      mes,
      ano,
      origem: qtdManualOverride ? 'QUANTIDADE_MANUAL' : 'MOVEEDU_DIA_1',
      userId: req.user.id,
    });
  }

  const nextBase = await savePacoteBaseMensal({
    ...baseDoc,
    travada: req.body.travada !== undefined ? Boolean(req.body.travada) : true,
    origem: qtdManualOverride ? 'QUANTIDADE_MANUAL' : baseDoc.origem,
    qtd_manual_override: qtdManualOverride,
    total_base: qtdManualOverride || (Array.isArray(baseDoc.contratos) ? baseDoc.contratos.length : 0),
    fechada_por: req.user.id,
  });

  if (snapshot) {
    const hydrated = hydratePacoteSnapshot(snapshot, nextBase, mes, ano, franquiaConfig);
    const toPersist = { ...hydrated };
    delete toPersist.baseMensal;
    delete toPersist.franquiaConfig;
    await savePacoteAulaSnapshot(toPersist);
    return res.json(hydrated);
  }

  res.json(hydratePacoteSnapshot(null, nextBase, mes, ano, franquiaConfig));
}));

app.delete('/api/pacotes-aula/base', authRequired, requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const codigoFranquia = Number(req.query.codigoFranquia);
  const mes = Number(req.query.mes);
  const ano = Number(req.query.ano);
  if (!Number.isInteger(codigoFranquia) || codigoFranquia <= 0 || !Number.isInteger(mes) || mes < 1 || mes > 12 || !Number.isInteger(ano) || ano < 2000 || ano > 2100) {
    return res.status(400).json({ error: 'Informe franquia, mês e ano válidos.' });
  }

  await deletePacoteBaseMensal(codigoFranquia, mes, ano);
  const [snapshot, franquiaConfig] = await Promise.all([
    getPacoteAulaSnapshot(codigoFranquia, mes, ano),
    getPacoteFranquiaConfig(codigoFranquia),
  ]);
  if (snapshot) {
    const hydrated = hydratePacoteSnapshot(snapshot, null, mes, ano, franquiaConfig);
    const toPersist = { ...hydrated };
    delete toPersist.baseMensal;
    delete toPersist.franquiaConfig;
    await savePacoteAulaSnapshot(toPersist);
    return res.json(hydrated);
  }
  res.json(null);
}));

app.put('/api/pacotes-aula/config-ingles', authRequired, requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const codigoFranquia = Number(req.body.codigoFranquia || 1);
  const mes = Number(req.body.mes);
  const ano = Number(req.body.ano);
  if (!Number.isInteger(codigoFranquia) || codigoFranquia <= 0) {
    return res.status(400).json({ error: 'Informe uma franquia válida.' });
  }

  const current = await getPacoteFranquiaConfig(codigoFranquia);
  let educadoresIngles = req.body.educadoresIngles !== undefined ? req.body.educadoresIngles : current.educadoresIngles;
  let contratosIngles = req.body.contratosIngles !== undefined ? req.body.contratosIngles : current.contratosIngles;
  let contratosExcluidosIngles = req.body.contratosExcluidosIngles !== undefined ? req.body.contratosExcluidosIngles : current.contratosExcluidosIngles;

  // Atalho de toggle individual de contrato
  if (req.body.toggleContrato !== undefined) {
    const targetContrato = Number(req.body.toggleContrato);
    const forceIngles = Boolean(req.body.ehIngles);
    if (forceIngles) {
      contratosIngles = [...contratosIngles, targetContrato];
      contratosExcluidosIngles = contratosExcluidosIngles.filter((c) => Number(c) !== targetContrato);
    } else {
      contratosIngles = contratosIngles.filter((c) => Number(c) !== targetContrato);
      contratosExcluidosIngles = [...contratosExcluidosIngles, targetContrato];
    }
  }

  const savedConfig = await savePacoteFranquiaConfig(codigoFranquia, {
    educadoresIngles,
    contratosIngles,
    contratosExcluidosIngles,
  });

  if (Number.isInteger(mes) && mes >= 1 && mes <= 12 && Number.isInteger(ano) && ano >= 2000 && ano <= 2100) {
    const [snapshot, baseMensal] = await Promise.all([
      getPacoteAulaSnapshot(codigoFranquia, mes, ano),
      getPacoteBaseMensal(codigoFranquia, mes, ano),
    ]);
    const hydrated = hydratePacoteSnapshot(snapshot, baseMensal, mes, ano, savedConfig);
    if (snapshot && hydrated) {
      const toPersist = { ...hydrated };
      delete toPersist.baseMensal;
      delete toPersist.franquiaConfig;
      await savePacoteAulaSnapshot(toPersist);
    }
    io.emit('pacotes:updated', { codigoFranquia, mes, ano });
    return res.json(hydrated);
  }

  res.json({ franquiaConfig: savedConfig });
}));

app.post('/api/auth/refresh', asyncHandler(async (req, res) => {
  const refreshToken = String(req.body.refreshToken || '');
  if (!refreshToken) {
    return res.status(401).json({ error: 'Refresh token ausente' });
  }

  let payload;
  try {
    payload = jwt.verify(refreshToken, JWT_REFRESH_SECRET);
  } catch (_error) {
    await deleteRefreshToken(refreshToken);
    return res.status(401).json({ error: 'Refresh token inválido' });
  }

  if (payload.type !== 'refresh') {
    await deleteRefreshToken(refreshToken);
    return res.status(401).json({ error: 'Refresh token inválido' });
  }

  const storedToken = await getRefreshToken(refreshToken);
  if (!storedToken) {
    return res.status(401).json({ error: 'Refresh token inválido' });
  }

  const user = await getUserById(payload.sub);
  if (!user) {
    await deleteRefreshTokensByUserId(payload.sub);
    return res.status(401).json({ error: 'Usuário inválido ou inativo' });
  }

  const safeUser = sanitizeUser(user);
  const nextToken = signToken(safeUser);
  const nextRefreshToken = signRefreshToken(safeUser);

  await deleteRefreshToken(refreshToken);
  await saveRefreshToken({
    token: nextRefreshToken,
    userId: safeUser.id,
    expiresAt: parseExpiresAt(nextRefreshToken),
  });

  res.json({
    token: nextToken,
    refreshToken: nextRefreshToken,
    user: safeUser,
  });
}));

app.post('/api/auth/logout', asyncHandler(async (req, res) => {
  const refreshToken = String(req.body.refreshToken || '');
  if (refreshToken) {
    await deleteRefreshToken(refreshToken);
  }
  res.json({ success: true });
}));

app.get('/api/users', authRequired, requireRoles('admin'), asyncHandler(async (_req, res) => {
  const users = await listUsers();
  res.json(users.map(sanitizeUser));
}));

app.post('/api/users', authRequired, requireRoles('admin'), asyncHandler(async (req, res) => {
  const nome = normalizeText(req.body.nome);
  const email = normalizeText(req.body.email).toLowerCase();
  const password = String(req.body.password || '');
  const role = normalizeText(req.body.role, 'viewer');
  const ativo = req.body.ativo === false ? false : true;

  if (!nome || !email || !password) {
    return res.status(400).json({ error: 'Nome, email e senha são obrigatórios' });
  }

  if (!['admin', 'manager', 'viewer'].includes(role)) {
    return res.status(400).json({ error: 'Perfil inválido' });
  }

  const existing = await getUserByEmail(email);
  if (existing) {
    return res.status(409).json({ error: 'Já existe usuário com este email' });
  }

  const created = await createUser({ nome, email, password, role, ativo });
  const activity = await addActivity('USER_CREATE', `Usuário ${nome} criado`, { role, email }, req.user.id);
  io.emit('activity', activity);
  res.status(201).json(sanitizeUser(created));
}));

app.put('/api/users/:id', authRequired, requireRoles('admin'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const users = await listUsers();
  const user = users.find((item) => Number(item.id) === id);
  if (!user) {
    return res.status(404).json({ error: 'Usuário não encontrado' });
  }

  const nome = normalizeText(req.body.nome, user.nome);
  const email = normalizeText(req.body.email, user.email).toLowerCase();
  const role = normalizeText(req.body.role, user.role);
  const ativo = typeof req.body.ativo === 'boolean' ? req.body.ativo : user.ativo;
  const password = String(req.body.password || '');

  if (!['admin', 'manager', 'viewer'].includes(role)) {
    return res.status(400).json({ error: 'Perfil inválido' });
  }

  const duplicate = await getUserByEmail(email);
  if (duplicate && Number(duplicate.id) !== id) {
    return res.status(409).json({ error: 'Já existe usuário com este email' });
  }

  const willStayAdmin = role === 'admin' && Boolean(ativo);
  const activeAdminCount = users.filter((item) => item.role === 'admin' && item.ativo).length;
  if (user.role === 'admin' && user.ativo && !willStayAdmin && activeAdminCount <= 1) {
    return res.status(400).json({ error: 'É preciso manter pelo menos um administrador ativo.' });
  }

  const updated = await updateUser(id, {
    nome,
    email,
    role,
    ativo,
    ...(password ? { password } : {}),
  });

  const activity = await addActivity('USER_UPDATE', `Usuário ${nome} atualizado`, { role, ativo: Boolean(ativo) }, req.user.id);
  io.emit('activity', activity);
  res.json(sanitizeUser(updated));
}));

app.get('/api/notes', authRequired, asyncHandler(async (req, res) => {
  const search = normalizeText(req.query.search).toLowerCase();
  const rows = await listNotes({ user: req.user, search });
  res.json(rows);
}));

app.post('/api/notes', authRequired, asyncHandler(async (req, res) => {
  const content = normalizeText(req.body.content);
  const title = normalizeText(req.body.title);
  const color = normalizeText(req.body.color, 'sun').toLowerCase();
  const scope = normalizeText(req.body.scope, 'personal').toLowerCase();
  const pinned = Boolean(req.body.pinned);
  const allowedColors = ['sun', 'mint', 'sky', 'lavender', 'rose', 'slate', 'cobalt', 'terracotta'];
  const adminOnlyColors = ['cobalt', 'terracotta'];

  if (!content) {
    return res.status(400).json({ error: 'O conteúdo da anotação é obrigatório' });
  }

  if (!allowedColors.includes(color)) {
    return res.status(400).json({ error: 'Cor de anotação inválida' });
  }

  if (adminOnlyColors.includes(color) && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Apenas administradores podem usar essa cor de anotação' });
  }

  if (!['personal', 'general'].includes(scope)) {
    return res.status(400).json({ error: 'Visibilidade da anotação inválida' });
  }

  const created = await createNote({
    title,
    content,
    color,
    scope,
    pinned,
    userId: req.user.id,
  });

  const activity = await addActivity(
    'NOTE_CREATE',
    `Nova anotação criada${title ? `: ${title}` : ''}`,
    { noteId: created.id, scope },
    req.user.id
  );
  io.emit('activity', activity);
  io.emit('note:created', created);
  res.status(201).json(created);
}));

app.put('/api/notes/:id', authRequired, asyncHandler(async (req, res) => {
  const existing = await getNoteById(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Anotação não encontrada' });
  if (!canManageNote(req.user, existing)) {
    return res.status(403).json({ error: 'Sem permissão para editar esta anotação' });
  }

  const title = normalizeText(req.body.title, existing.title);
  const content = normalizeText(req.body.content, existing.content);
  const color = normalizeText(req.body.color, existing.color).toLowerCase();
  const scope = normalizeText(req.body.scope, existing.scope || 'personal').toLowerCase();
  const pinned = typeof req.body.pinned === 'boolean' ? req.body.pinned : Boolean(existing.pinned);
  const allowedColors = ['sun', 'mint', 'sky', 'lavender', 'rose', 'slate', 'cobalt', 'terracotta'];
  const adminOnlyColors = ['cobalt', 'terracotta'];

  if (!content) {
    return res.status(400).json({ error: 'O conteúdo da anotação é obrigatório' });
  }

  if (!allowedColors.includes(color)) {
    return res.status(400).json({ error: 'Cor de anotação inválida' });
  }

  if (adminOnlyColors.includes(color) && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Apenas administradores podem usar essa cor de anotação' });
  }

  if (!['personal', 'general'].includes(scope)) {
    return res.status(400).json({ error: 'Visibilidade da anotação inválida' });
  }

  const updated = await updateNote(req.params.id, {
    title,
    content,
    color,
    scope,
    pinned,
    updated_by: Number(req.user.id),
  });

  const activity = await addActivity(
    'NOTE_UPDATE',
    `Anotação atualizada${title ? `: ${title}` : ''}`,
    { noteId: updated.id, scope },
    req.user.id
  );
  io.emit('activity', activity);
  io.emit('note:updated', updated);
  res.json(updated);
}));

app.delete('/api/notes/:id', authRequired, asyncHandler(async (req, res) => {
  const existing = await getNoteById(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Anotação não encontrada' });
  if (!canManageNote(req.user, existing)) {
    return res.status(403).json({ error: 'Sem permissão para excluir esta anotação' });
  }

  await deleteNote(req.params.id);
  const activity = await addActivity(
    'NOTE_DELETE',
    `Anotação removida${existing.title ? `: ${existing.title}` : ''}`,
    { noteId: existing.id },
    req.user.id
  );
  io.emit('activity', activity);
  io.emit('note:deleted', { id: existing.id });
  res.json({ success: true });
}));

app.get('/api/reposicoes', authRequired, asyncHandler(async (req, res) => {
  const rows = await listReposicoes({
    search: normalizeText(req.query.search),
    status: normalizeText(req.query.status),
    dia: normalizeText(req.query.dia),
    categoria: normalizeText(req.query.categoria),
  });
  res.json(rows);
}));

app.get('/api/reposicoes/:id', authRequired, asyncHandler(async (req, res) => {
  const item = await getReposicaoById(req.params.id);
  if (!item) return res.status(404).json({ error: 'Não encontrado' });
  res.json(item);
}));

app.get('/api/faltas', authRequired, asyncHandler(async (req, res) => {
  const user = await getUserById(req.user.id);
  const moveEduFranchiseIds = Array.isArray(user?.moveedu_franchises)
    ? user.moveedu_franchises.map((item) => Number(item.codigoFranquia))
    : (req.user.role === 'admin' ? null : []);
  const rows = await listFaltas({
    search: normalizeText(req.query.search),
    status: normalizeText(req.query.status),
    dia: normalizeText(req.query.dia),
    mes: Number(req.query.mes),
    ano: Number(req.query.ano),
    precisaReposicao: normalizeText(req.query.precisaReposicao).toLowerCase() === 'true',
  }, moveEduFranchiseIds);
  res.json(rows);
}));

app.get('/api/faltas/:id', authRequired, asyncHandler(async (req, res) => {
  const item = await getFaltaById(req.params.id);
  if (!item) return res.status(404).json({ error: 'Falta nÃ£o encontrada' });
  res.json(item);
}));

app.post('/api/faltas', authRequired, requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const nome = normalizeText(req.body.nome);
  if (!nome) return res.status(400).json({ error: 'Nome do aluno Ã© obrigatÃ³rio' });

  const item = await createFalta({
    nome,
    motivo: normalizeText(req.body.motivo),
    obs: normalizeText(req.body.obs),
    data: normalizeText(req.body.data),
    hora: normalizeText(req.body.hora),
    dia: normalizeText(req.body.dia, 'SEGUNDA'),
    status: normalizeText(req.body.status, 'ABERTA'),
    precisaReposicao: Boolean(req.body.precisaReposicao),
    reposicaoId: req.body.reposicaoId ?? null,
    userId: req.user.id,
  });

  const activity = await addActivity('FALTA_CREATE', `Nova falta lancada: ${item.nome}`, item, req.user.id);
  io.emit('activity', activity);
  io.emit('falta:created', item);
  res.status(201).json(item);
}));

app.put('/api/faltas/:id', authRequired, requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await getFaltaById(id);
  if (!existing) return res.status(404).json({ error: 'Falta nÃ£o encontrada' });

  const updated = await updateFalta(id, {
    nome: normalizeText(req.body.nome, existing.nome),
    motivo: normalizeText(req.body.motivo, existing.motivo),
    obs: normalizeText(req.body.obs, existing.obs),
    data: normalizeText(req.body.data, existing.data),
    hora: normalizeText(req.body.hora, existing.hora),
    dia: normalizeText(req.body.dia, existing.dia),
    status: normalizeText(req.body.status, existing.status),
    precisa_reposicao: typeof req.body.precisaReposicao === 'boolean' ? req.body.precisaReposicao : Boolean(existing.precisa_reposicao),
    reposicao_id: req.body.reposicaoId ?? existing.reposicao_id ?? null,
    updated_by: Number(req.user.id),
  });

  const activity = await addActivity('FALTA_UPDATE', `Falta atualizada: ${updated.nome}`, { old: existing, new: updated }, req.user.id);
  io.emit('activity', activity);
  io.emit('falta:updated', updated);
  res.json(updated);
}));

app.delete('/api/faltas/:id', authRequired, requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await getFaltaById(id);
  if (!existing) return res.status(404).json({ error: 'Falta nÃ£o encontrada' });

  await deleteFalta(id);
  const activity = await addActivity('FALTA_DELETE', `Falta removida: ${existing.nome}`, existing, req.user.id);
  io.emit('activity', activity);
  io.emit('falta:deleted', { id });
  res.json({ success: true });
}));

app.post('/api/faltas/create-reposicoes', authRequired, requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const faltaIds = Array.isArray(req.body.faltaIds) ? req.body.faltaIds : [];
  if (faltaIds.length === 0) {
    return res.status(400).json({ error: 'Selecione pelo menos uma falta' });
  }

  const reposicao = req.body.reposicao && typeof req.body.reposicao === 'object' ? req.body.reposicao : {};
  const created = await createReposicoesFromFaltas(faltaIds, req.user.id, reposicao);
  if (created.length === 0) {
    return res.status(400).json({ error: 'Nenhuma reposicao foi criada com as faltas selecionadas' });
  }

  const updatedFaltas = [];
  for (const entry of created) {
    const faltaAtualizada = await getFaltaById(entry.faltaId);
    if (faltaAtualizada) {
      updatedFaltas.push(faltaAtualizada);
      io.emit('falta:updated', faltaAtualizada);
    }

    const reposicaoActivity = await addActivity(
      'CREATE',
      `Reposicao criada a partir da falta: ${entry.reposicao.nome}`,
      entry.reposicao,
      req.user.id
    );
    io.emit('activity', reposicaoActivity);
    io.emit('reposicao:created', entry.reposicao);
  }

  const activity = await addActivity(
    'FALTA_REPOSICAO_CREATE',
    `${created.length} reposicao(oes) criadas a partir de faltas`,
    { faltaIds, reposicaoIds: created.map((entry) => entry.reposicao.id) },
    req.user.id
  );
  io.emit('activity', activity);

  res.status(201).json({
    createdCount: created.length,
    faltas: updatedFaltas,
    reposicoes: created.map((entry) => entry.reposicao),
  });
}));

app.post('/api/reposicoes', authRequired, requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const nome = normalizeText(req.body.nome);
  if (!nome) return res.status(400).json({ error: 'Nome do aluno é obrigatório' });

  const item = await createReposicao({
    nome,
    obs: normalizeText(req.body.obs),
    horario: normalizeText(req.body.horario),
    status: normalizeText(req.body.status, 'PENDENTE'),
    categoria: normalizeText(req.body.categoria, 'GERAL'),
    dia: normalizeText(req.body.dia, 'SEGUNDA'),
    userId: req.user.id,
  });

  const activity = await addActivity('CREATE', `Nova reposição criada: ${item.nome}`, item, req.user.id);
  io.emit('activity', activity);
  io.emit('reposicao:created', item);
  res.status(201).json(item);
}));

app.put('/api/reposicoes/:id', authRequired, requireRoles('admin', 'manager'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await getReposicaoById(id);
  if (!existing) return res.status(404).json({ error: 'Não encontrado' });

  const updated = await updateReposicao(id, {
    nome: normalizeText(req.body.nome, existing.nome),
    obs: normalizeText(req.body.obs, existing.obs),
    horario: normalizeText(req.body.horario, existing.horario),
    status: normalizeText(req.body.status, existing.status),
    categoria: normalizeText(req.body.categoria, existing.categoria),
    dia: normalizeText(req.body.dia, existing.dia),
    updated_by: Number(req.user.id),
  });

  const activity = await addActivity('UPDATE', `Reposição atualizada: ${updated.nome}`, { old: existing, new: updated }, req.user.id);
  io.emit('activity', activity);
  io.emit('reposicao:updated', updated);
  res.json(updated);
}));

app.delete('/api/reposicoes/:id', authRequired, requireRoles('admin'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await getReposicaoById(id);
  if (!existing) return res.status(404).json({ error: 'Não encontrado' });

  await deleteReposicao(id);
  const activity = await addActivity('DELETE', `Reposição removida: ${existing.nome}`, existing, req.user.id);
  io.emit('activity', activity);
  io.emit('reposicao:deleted', { id });
  res.json({ success: true });
}));

app.get('/api/stats', authRequired, asyncHandler(async (_req, res) => {
  res.json(await computeStats());
}));

app.get('/api/activity', authRequired, asyncHandler(async (_req, res) => {
  res.json(await getRecentActivity(50));
}));

function normalizeHeaderKey(key = '') {
  return String(key || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function findColIndex(headers = [], aliases = []) {
  const normalizedHeaders = headers.map(normalizeHeaderKey);
  for (const alias of aliases) {
    const cleanAlias = normalizeHeaderKey(alias);
    const idx = normalizedHeaders.findIndex(
      (h) => h === cleanAlias || h.includes(cleanAlias)
    );
    if (idx !== -1) return idx;
  }
  return -1;
}

function parseNumericValue(val, fallback = 0) {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'number') return isNaN(val) ? fallback : val;
  const cleaned = String(val).replace(/%/g, '').replace(',', '.').trim();
  const num = parseFloat(cleaned);
  return isNaN(num) ? fallback : num;
}

function inferTurnoFromHours(horasStr = '') {
  if (!horasStr) return 'Tarde';
  const match = String(horasStr).match(/(\d{1,2}):\d{2}/);
  if (!match) return 'Tarde';
  const h = parseInt(match[1], 10);
  if (h < 12) return 'Manhã';
  if (h < 18) return 'Tarde';
  return 'Noite';
}

function parseAndClassifyPlanilha(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    throw new Error('A planilha não contém nenhuma aba.');
  }

  const sheet = workbook.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });

  if (!rawRows || rawRows.length === 0) {
    throw new Error('A planilha está vazia.');
  }

  let headerIdx = rawRows.findIndex((r) =>
    Array.isArray(r) && r.some((c) => normalizeHeaderKey(c).includes('contrato'))
  );
  if (headerIdx === -1) headerIdx = 0;

  const headers = (rawRows[headerIdx] || []).map((h) => String(h || '').trim());

  const colContrato = findColIndex(headers, ['contrato', 'codigo', 'matricula']);
  const colAluno = findColIndex(headers, ['aluno', 'nome aluno', 'nome']);
  const colEducador = findColIndex(headers, ['educador', 'professor', 'instrutor']);
  const colPresencas = findColIndex(headers, ['presencas', 'presenca']);
  const colFaltas = findColIndex(headers, ['faltas', 'falta']);
  const colReposicoes = findColIndex(headers, ['reposicoes', 'reposicao']);
  const colQtdAulaRealizada = findColIndex(headers, ['qtd aula realizada', 'aulas realizadas', 'aula realizada', 'qtd aulas realizadas']);
  const colEstimativa = findColIndex(headers, ['estimativa conclusao aulas', 'estimativa conclusao', 'estimativa']);
  const colAulaSemanal = findColIndex(headers, ['aula semanal realizada', 'aula semanal']);
  const colPercentPresenca = findColIndex(headers, ['% presenca', 'percentual presenca', 'presenca %', '% pres']);
  const colDiasAgendamento = findColIndex(headers, ['dias agendamento', 'dia agendamento', 'dias', 'dia']);
  const colHorasAgendamento = findColIndex(headers, ['horas agendamento', 'hora agendamento', 'horario', 'horas']);
  const colTelefoneAluno = findColIndex(headers, ['telefone aluno', 'telefone', 'celular aluno', 'celular', 'whatsapp aluno', 'whatsapp']);
  const colTelefoneResp = findColIndex(headers, ['telefone responsavel', 'celular responsavel', 'whatsapp responsavel']);
  const colTurno = findColIndex(headers, ['turno']);
  const colStatusContrato = findColIndex(headers, ['status contrato', 'status']);
  const colAlunoNovo = findColIndex(headers, ['aluno novo']);
  const colPercentualPacote = findColIndex(headers, ['percentual pacote', '% pacote']);
  const colQtdAulaExtra = findColIndex(headers, ['qtd aula extra', 'aula extra']);
  const colQtdAgendamento = findColIndex(headers, ['qtd agendamento', 'agendamentos']);
  const colFormacao = findColIndex(headers, ['formacao']);
  const colStatusFormacao = findColIndex(headers, ['status formacao']);
  const colCursos = findColIndex(headers, ['cursos', 'curso']);

  if (colContrato === -1 && colAluno === -1) {
    throw new Error('Não foi possível identificar as colunas obrigatórias (Contrato ou Aluno).');
  }

  const items = [];

  for (let i = headerIdx + 1; i < rawRows.length; i++) {
    const row = rawRows[i];
    if (!row || !Array.isArray(row) || row.length === 0) continue;

    const rawContrato = colContrato !== -1 ? row[colContrato] : null;
    const rawAluno = colAluno !== -1 ? row[colAluno] : null;

    if (!rawContrato && !rawAluno) continue;

    const contratoStr = normalizeText(rawContrato);
    const alunoStr = normalizeText(rawAluno);

    if (contratoStr.toLowerCase().startsWith('nome escola:') || contratoStr.toLowerCase().startsWith('total:')) {
      continue;
    }
    if (!alunoStr && isNaN(Number(contratoStr))) {
      continue;
    }

    const educador = colEducador !== -1 ? normalizeText(row[colEducador]) : '';
    const presencas = colPresencas !== -1 ? parseNumericValue(row[colPresencas], 0) : 0;
    const faltas = colFaltas !== -1 ? parseNumericValue(row[colFaltas], 0) : 0;
    const reposicoes = colReposicoes !== -1 ? parseNumericValue(row[colReposicoes], 0) : 0;
    const qtdAulaRealizada = colQtdAulaRealizada !== -1 ? parseNumericValue(row[colQtdAulaRealizada], 0) : 0;
    const estimativaConclusao = colEstimativa !== -1 ? normalizeText(row[colEstimativa]) : '';
    const aulaSemanal = colAulaSemanal !== -1 ? normalizeText(row[colAulaSemanal]) : '';
    const percentPresenca = colPercentPresenca !== -1 ? parseNumericValue(row[colPercentPresenca], 0) : 0;
    const diasAgendamento = colDiasAgendamento !== -1 ? normalizeText(row[colDiasAgendamento]) : '';
    const horasAgendamento = colHorasAgendamento !== -1 ? normalizeText(row[colHorasAgendamento]) : '';
    const telefoneAluno = colTelefoneAluno !== -1 ? normalizeText(row[colTelefoneAluno]) : '';
    const telefoneResp = colTelefoneResp !== -1 ? normalizeText(row[colTelefoneResp]) : '';
    let turno = colTurno !== -1 ? normalizeText(row[colTurno]) : '';
    if (!turno && horasAgendamento) {
      turno = inferTurnoFromHours(horasAgendamento);
    }

    // 1. Faltas Líquidas
    const faltasLiquidas = Math.max(0, faltas - reposicoes);

    // 2. Diferencial de Retenção Didática (Falsa Presença)
    const deltaRetencao = presencas - qtdAulaRealizada;

    // 3. Classificação do Aluno
    const normEstimativa = normalizeHeaderKey(estimativaConclusao);
    const normSemanal = normalizeHeaderKey(aulaSemanal);

    const isCritico = percentPresenca === 0 || normEstimativa === 'nao realizou aula no mes';
    const isAlertaFrequencia = percentPresenca < 75 && faltasLiquidas > 0;
    const isAtrasoCurricular = normEstimativa === 'abaixo do estimado' || normEstimativa === 'muito abaixo do estimado';
    const isRetencaoSala = deltaRetencao > 0;
    const isPendenciaSemanal = normSemanal === 'nao';

    let classificacao = 'EM_DIA';
    if (isCritico) {
      classificacao = 'CRITICO';
    } else if (isAlertaFrequencia) {
      classificacao = 'ALERTA_FREQUENCIA';
    } else if (isAtrasoCurricular) {
      classificacao = 'ATRASO_CURRICULAR';
    } else if (isRetencaoSala) {
      classificacao = 'RETENCAO_SALA';
    } else if (isPendenciaSemanal) {
      classificacao = 'PENDENCIA_SEMANAL';
    } else {
      classificacao = 'EM_DIA';
    }

    items.push({
      contrato: contratoStr || String(items.length + 1),
      aluno: alunoStr || 'Aluno sem nome',
      educador,
      status_contrato: colStatusContrato !== -1 ? normalizeText(row[colStatusContrato], 'Ativo') : 'Ativo',
      aluno_novo: colAlunoNovo !== -1 ? normalizeText(row[colAlunoNovo], 'Não') : 'Não',
      percentual_pacote: colPercentualPacote !== -1 ? parseNumericValue(row[colPercentualPacote], 0) : 0,
      qtd_aula_realizada: qtdAulaRealizada,
      qtd_aula_extra: colQtdAulaExtra !== -1 ? parseNumericValue(row[colQtdAulaExtra], 0) : 0,
      qtd_agendamento: colQtdAgendamento !== -1 ? parseNumericValue(row[colQtdAgendamento], 0) : 0,
      formacao: colFormacao !== -1 ? normalizeText(row[colFormacao]) : '',
      status_formacao: colStatusFormacao !== -1 ? normalizeText(row[colStatusFormacao]) : '',
      cursos: colCursos !== -1 ? normalizeText(row[colCursos]) : '',
      dias_agendamento: diasAgendamento,
      horas_agendamento: horasAgendamento,
      estimativa_conclusao: estimativaConclusao,
      aula_semanal_realizada: aulaSemanal,
      presencas,
      faltas,
      reposicoes,
      percentual_presenca: percentPresenca,
      faltas_liquidas: faltasLiquidas,
      delta_retencao: deltaRetencao,
      classificacao,
      risco_critico: isCritico,
      alerta_frequencia: isAlertaFrequencia,
      atraso_curricular: isAtrasoCurricular,
      retencao_sala: isRetencaoSala,
      pendencia_semanal: isPendenciaSemanal,
      em_dia: classificacao === 'EM_DIA',
      telefone_aluno: telefoneAluno,
      telefone_responsavel: telefoneResp,
      turno,
    });
  }

  return items;
}

app.post('/api/importacao/planilha', authRequired, requireRoles('admin', 'manager'), upload.any(), asyncHandler(async (req, res) => {
  const uploadedFiles = req.files || (req.file ? [req.file] : []);
  if (!uploadedFiles || uploadedFiles.length === 0) {
    return res.status(400).json({ error: 'Nenhum arquivo enviado. Selecione uma ou duas planilhas (.xlsx ou .xls).' });
  }

  // Parse all uploaded files
  const fileResults = [];
  const parseErrors = [];

  for (const file of uploadedFiles) {
    try {
      const parsedItems = parseAndClassifyPlanilha(file.buffer);
      if (parsedItems && parsedItems.length > 0) {
        fileResults.push({ name: file.originalname, items: parsedItems });
      }
    } catch (err) {
      parseErrors.push(`${file.originalname}: ${err.message}`);
    }
  }

  if (fileResults.length === 0) {
    return res.status(400).json({
      error: `Não foi possível extrair dados válidos dos arquivos enviados. ${parseErrors.join(' | ')}`,
    });
  }

  // Cruzar dados entre as planilhas enviadas usando Contrato como chave
  const mergedMap = new Map();

  for (const result of fileResults) {
    for (const item of result.items) {
      const contrato = String(item.contrato || '').trim();
      if (!contrato) continue;

      if (!mergedMap.has(contrato)) {
        mergedMap.set(contrato, { ...item });
      } else {
        const prev = mergedMap.get(contrato);
        const merged = {
          ...prev,
          ...item,
          aluno: (item.aluno && item.aluno !== 'Aluno sem nome') ? item.aluno : prev.aluno,
          educador: item.educador || prev.educador,
          dias_agendamento: item.dias_agendamento || prev.dias_agendamento,
          horas_agendamento: item.horas_agendamento || prev.horas_agendamento,
          estimativa_conclusao: item.estimativa_conclusao || prev.estimativa_conclusao,
          aula_semanal_realizada: item.aula_semanal_realizada || prev.aula_semanal_realizada,
          formacao: item.formacao || prev.formacao,
          status_formacao: item.status_formacao || prev.status_formacao,
          cursos: item.cursos || prev.cursos,
          telefone_aluno: item.telefone_aluno || prev.telefone_aluno,
          telefone_responsavel: item.telefone_responsavel || prev.telefone_responsavel,
          turno: item.turno || prev.turno,
          qtd_aula_realizada: Math.max(item.qtd_aula_realizada || 0, prev.qtd_aula_realizada || 0),
          presencas: Math.max(item.presencas || 0, prev.presencas || 0),
          faltas: Math.max(item.faltas || 0, prev.faltas || 0),
          reposicoes: Math.max(item.reposicoes || 0, prev.reposicoes || 0),
          percentual_presenca: item.percentual_presenca || prev.percentual_presenca,
        };

        // Recalcular regras analíticas no registro cruzado
        const faltasLiquidas = Math.max(0, merged.faltas - merged.reposicoes);
        const deltaRetencao = merged.presencas - merged.qtd_aula_realizada;
        const normEstimativa = normalizeHeaderKey(merged.estimativa_conclusao);
        const normSemanal = normalizeHeaderKey(merged.aula_semanal_realizada);

        const isCritico = merged.percentual_presenca === 0 || normEstimativa === 'nao realizou aula no mes';
        const isAlertaFrequencia = merged.percentual_presenca < 75 && faltasLiquidas > 0;
        const isAtrasoCurricular = normEstimativa === 'abaixo do estimado' || normEstimativa === 'muito abaixo do estimado';
        const isRetencaoSala = deltaRetencao > 0;
        const isPendenciaSemanal = normSemanal === 'nao';

        let classificacao = 'EM_DIA';
        if (isCritico) classificacao = 'CRITICO';
        else if (isAlertaFrequencia) classificacao = 'ALERTA_FREQUENCIA';
        else if (isAtrasoCurricular) classificacao = 'ATRASO_CURRICULAR';
        else if (isRetencaoSala) classificacao = 'RETENCAO_SALA';
        else if (isPendenciaSemanal) classificacao = 'PENDENCIA_SEMANAL';

        merged.faltas_liquidas = faltasLiquidas;
        merged.delta_retencao = deltaRetencao;
        merged.classificacao = classificacao;
        merged.risco_critico = isCritico;
        merged.alerta_frequencia = isAlertaFrequencia;
        merged.atraso_curricular = isAtrasoCurricular;
        merged.retencao_sala = isRetencaoSala;
        merged.pendencia_semanal = isPendenciaSemanal;
        merged.em_dia = classificacao === 'EM_DIA';

        mergedMap.set(contrato, merged);
      }
    }
  }

  const items = Array.from(mergedMap.values());

  // 1. Salvar lote na collection de auditoria (upsert cruzado)
  await saveAuditoriaBatch(items, req.user.id);

  // 2. Sincronizar faltas pendentes
  const faltasCriadas = await syncFaltasFromAuditoria(req.user.id);

  // 3. Montar resumo de retorno
  const total = items.length;
  const emDia = items.filter((d) => d.classificacao === 'EM_DIA').length;
  const faltasPendentes = items.filter((d) => d.faltas_liquidas > 0).length;
  const retencaoSala = items.filter((d) => d.delta_retencao > 0).length;
  const criticos = items.filter((d) => d.classificacao === 'CRITICO').length;
  const atrasoCurricular = items.filter((d) => d.classificacao === 'ATRASO_CURRICULAR').length;
  const alertaFrequencia = items.filter((d) => d.classificacao === 'ALERTA_FREQUENCIA').length;
  const pendenciaSemanal = items.filter((d) => d.classificacao === 'PENDENCIA_SEMANAL').length;
  const comTelefone = items.filter((d) => Boolean(d.telefone_aluno || d.telefone_responsavel)).length;

  const summary = {
    total,
    emDia,
    faltasPendentes,
    retencaoSala,
    criticos,
    atrasoCurricular,
    alertaFrequencia,
    pendenciaSemanal,
    comTelefone,
    faltasCriadasCount: faltasCriadas.length,
    planilhasProcessadas: fileResults.map((f) => f.name),
  };

  // 4. Emitir eventos Socket.IO
  io.emit('auditoria:imported', summary);
  for (const falta of faltasCriadas) {
    io.emit('falta:created', falta);
  }

  // 5. Registrar atividade
  const fileNames = fileResults.map((f) => f.name).join(' + ');
  const activity = await addActivity(
    'AUDITORIA_IMPORT',
    `Cruzamento de dados concluído: ${total} contratos processados a partir de ${fileResults.length} planilha(s) [${fileNames}]. ${comTelefone} com telefone e ${faltasCriadas.length} faltas sincronizadas.`,
    { fileNames, summary },
    req.user.id
  );
  io.emit('activity', activity);

  res.json({
    success: true,
    message: fileResults.length > 1
      ? `Cruzamento de ${fileResults.length} planilhas concluído com sucesso! ${total} contratos unificados (${comTelefone} com telefones sincronizados).`
      : `Planilha importada com sucesso. ${total} contratos processados e ${faltasCriadas.length} faltas sincronizadas.`,
    summary,
  });
}));

app.get('/api/importacao/relatorio', authRequired, asyncHandler(async (req, res) => {
  const data = await listAuditoria(req.query);
  res.json(data);
}));

io.on('connection', (socket) => {
  socket.emit('connected', {
    message: 'Conectado ao servidor de reposições',
    user: socket.user,
  });

  socket.on('disconnect', () => {
    // no-op
  });
});

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: 'Erro interno do servidor' });
});

async function start() {
  await initializeDatabase();

  server.listen(PORT, HOST, async () => {
    console.log(`Servidor rodando em http://${HOST}:${PORT}`);
    console.log(`Acesso local: http://localhost:${PORT}`);
    const networkUrls = getNetworkUrls(PORT);
    if (networkUrls.length > 0) {
      console.log(`Acesso na rede local: ${networkUrls.join(' | ')}`);
    }
    console.log(`Admin configurado: ${getConfiguredAdminSummary()}`);
    const activity = await addActivity('SYSTEM', 'Servidor iniciado');
    io.emit('activity', activity);
  });
}

start().catch((error) => {
  console.error('Falha ao iniciar o servidor:', error);
  process.exit(1);
});
