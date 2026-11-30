const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const { MongoClient } = require('mongodb');

const DB_FILE = path.join(__dirname, 'app.db');
const LEGACY_DATA_FILE = path.join(__dirname, 'data.json');

const MONGODB_URI = process.env.MONGODB_URI;
const MONGODB_DB_NAME = process.env.MONGODB_DB_NAME || 'reposicoes';
const BCRYPT_ROUNDS = Number(process.env.BCRYPT_ROUNDS || 10);
const RESET_DB_ON_START = normalizeText(process.env.RESET_DB_ON_START).toLowerCase();
const IMPORT_LEGACY_SQLITE = normalizeText(process.env.IMPORT_LEGACY_SQLITE, 'false').toLowerCase() === 'true';
const IMPORT_LEGACY_JSON = normalizeText(process.env.IMPORT_LEGACY_JSON, 'false').toLowerCase() === 'true';

let client;
let database;

function normalizeText(value, fallback = '') {
  if (value === null || value === undefined) return fallback;
  return String(value).trim();
}

function sanitizeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    nome: row.nome,
    email: row.email,
    role: row.role,
    ativo: Boolean(row.ativo),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function connectToDatabase() {
  if (!MONGODB_URI) {
    throw new Error('MONGODB_URI não definida. Configure server/.env antes de iniciar o backend.');
  }

  if (database) return database;

  client = new MongoClient(MONGODB_URI);
  await client.connect();
  database = client.db(MONGODB_DB_NAME);
  return database;
}

async function closeDatabase() {
  if (client) {
    await client.close();
    client = null;
    database = null;
  }
}

function getDb() {
  if (!database) {
    throw new Error('Banco de dados ainda não inicializado.');
  }

  return database;
}

function getCollections() {
  const db = getDb();
  return {
    users: db.collection('users'),
    reposicoes: db.collection('reposicoes'),
    faltas: db.collection('faltas'),
    activityLogs: db.collection('activity_logs'),
    notes: db.collection('notes'),
    refreshTokens: db.collection('refresh_tokens'),
    counters: db.collection('counters'),
    appMeta: db.collection('app_meta'),
    auditoriaAlunos: db.collection('auditoria_alunos'),
    pacotesAula: db.collection('pacotes_aula'),
    pacotesBaseMensal: db.collection('pacotes_base_mensal'),
    moveEduFaltas: db.collection('moveedu_faltas'),
  };
}

async function ensureIndexes() {
  const { users, reposicoes, faltas, activityLogs, notes, auditoriaAlunos } = getCollections();

  await ensureIndex(users, { id: 1 }, { unique: true, partialFilterExpression: { id: { $type: 'number' } } });
  await ensureIndex(users, { email: 1 }, { unique: true, partialFilterExpression: { email: { $type: 'string' } } });
  await ensureIndex(reposicoes, { id: 1 }, { unique: true, partialFilterExpression: { id: { $type: 'number' } } });
  await ensureIndex(reposicoes, { nome: 1 });
  await ensureIndex(reposicoes, { status: 1 });
  await ensureIndex(reposicoes, { dia: 1 });
  await ensureIndex(reposicoes, { categoria: 1 });
  await ensureIndex(faltas, { id: 1 }, { unique: true, partialFilterExpression: { id: { $type: 'number' } } });
  await ensureIndex(faltas, { nome: 1 });
  await ensureIndex(faltas, { status: 1 });
  await ensureIndex(faltas, { dia: 1 });
  await ensureIndex(faltas, { precisa_reposicao: 1 });
  await ensureIndex(faltas, { contrato: 1 });
  await ensureIndex(activityLogs, { created_at: -1 });
  await ensureIndex(notes, { id: 1 }, { unique: true, partialFilterExpression: { id: { $type: 'string' } } });
  await ensureIndex(notes, { updated_at: -1 });
  await ensureIndex(getCollections().refreshTokens, { token: 1 }, { unique: true });
  await ensureIndex(getCollections().refreshTokens, { user_id: 1 });
  await ensureIndex(auditoriaAlunos, { contrato: 1 }, { unique: true });
  await ensureIndex(auditoriaAlunos, { educador: 1 });
  await ensureIndex(auditoriaAlunos, { classificacao: 1 });
  await ensureIndex(auditoriaAlunos, { turno: 1 });
  await ensureIndex(auditoriaAlunos, { updated_at: -1 });
  await ensureIndex(getCollections().pacotesAula, { codigo_franquia: 1, ano: 1, mes: 1 }, { unique: true });
  await ensureIndex(getCollections().pacotesBaseMensal, { codigo_franquia: 1, ano: 1, mes: 1 }, { unique: true });
  await ensureIndex(getCollections().moveEduFaltas, { codigo_franquia: 1 }, { unique: true });
}

async function ensureIndex(collection, key, options = {}) {
  let indexes = [];

  try {
    indexes = await collection.indexes();
  } catch (error) {
    if (error?.code !== 26 && error?.codeName !== 'NamespaceNotFound') {
      throw error;
    }
  }

  const requestedName = options.name || buildIndexName(key);
  const existing = indexes.find((index) => index.name === requestedName);

  if (existing) {
    const sameKey = JSON.stringify(existing.key) === JSON.stringify(key);
    const wantsUnique = Boolean(options.unique);
    const hasUnique = Boolean(existing.unique);

    if (sameKey && (!wantsUnique || hasUnique)) {
      return existing.name;
    }
  }

  try {
    return await collection.createIndex(key, options);
  } catch (error) {
    if (error?.code === 86 || error?.codeName === 'IndexKeySpecsConflict') {
      return requestedName;
    }
    throw error;
  }
}

function buildIndexName(key) {
  return Object.entries(key)
    .map(([field, direction]) => `${field}_${direction}`)
    .join('_');
}

async function getMetaValue(key) {
  const { appMeta } = getCollections();
  const entry = await appMeta.findOne({ key });
  return entry?.value;
}

async function setMetaValue(key, value) {
  const { appMeta } = getCollections();
  await appMeta.updateOne(
    { key },
    { $set: { key, value } },
    { upsert: true }
  );
}

async function resetDatabaseIfRequested() {
  if (!['true', 'once'].includes(RESET_DB_ON_START)) return;

  const alreadyReset = await getMetaValue('db_reset_once_completed');
  if (RESET_DB_ON_START === 'once' && alreadyReset === 'true') return;

  const db = getDb();
  const collectionNames = ['users', 'reposicoes', 'faltas', 'activity_logs', 'notes', 'refresh_tokens', 'counters', 'app_meta', 'auditoria_alunos', 'pacotes_aula', 'moveedu_faltas'];

  for (const name of collectionNames) {
    try {
      await db.collection(name).deleteMany({});
    } catch (_error) {
      // Collection may not exist yet.
    }
  }

  await db.collection('counters').updateOne(
    { _id: 'users' },
    { $set: { value: 0 } },
    { upsert: true }
  );
  await db.collection('counters').updateOne(
    { _id: 'reposicoes' },
    { $set: { value: 0 } },
    { upsert: true }
  );
  await db.collection('counters').updateOne(
    { _id: 'faltas' },
    { $set: { value: 0 } },
    { upsert: true }
  );
  await db.collection('app_meta').updateOne(
    { key: 'db_reset_once_completed' },
    { $set: { key: 'db_reset_once_completed', value: 'true' } },
    { upsert: true }
  );
}

async function initializeCounter(name, currentValue = 0) {
  const { counters } = getCollections();
  await counters.updateOne(
    { _id: name },
    { $setOnInsert: { value: currentValue } },
    { upsert: true }
  );
}

async function getNextSequence(name) {
  const { counters } = getCollections();
  const result = await counters.findOneAndUpdate(
    { _id: name },
    { $inc: { value: 1 } },
    { upsert: true, returnDocument: 'after' }
  );

  if (typeof result?.value?.value === 'number') {
    return result.value.value;
  }

  if (typeof result?.value === 'number') {
    return result.value;
  }

  if (typeof result?.value?.valueOf?.() === 'number') {
    return result.value.valueOf();
  }

  if (typeof result?.value === 'object' && typeof result?.value?.value === 'number') {
    return result.value.value;
  }

  if (typeof result?.value === 'undefined' && typeof result?.value?.value === 'undefined' && typeof result?.value !== 'number') {
    const counter = await counters.findOne({ _id: name });
    if (typeof counter?.value === 'number') {
      return counter.value;
    }
  }

  if (typeof result?.value === 'object' && typeof result?.value?.value !== 'undefined') {
    return Number(result.value.value);
  }

  if (typeof result?.value !== 'undefined') {
    return Number(result.value);
  }

  const counter = await counters.findOne({ _id: name });
  return Number(counter?.value || 1);
}

async function updateCounterToAtLeast(name, candidate) {
  const { counters } = getCollections();
  await counters.updateOne(
    { _id: name },
    [
      {
        $set: {
          value: {
            $cond: [{ $lt: ['$value', candidate] }, candidate, '$value'],
          },
        },
      },
    ],
    { upsert: true }
  );
}

async function backfillMissingNumericIds(collectionName) {
  const collection = getDb().collection(collectionName);
  const docs = await collection
    .find({
      $or: [
        { id: { $exists: false } },
        { id: null },
        { id: { $not: { $type: 'number' } } },
      ],
    })
    .sort({ created_at: 1, _id: 1 })
    .toArray();

  if (docs.length === 0) return;

  const validIds = await collection.distinct('id', { id: { $type: 'number' } });
  let nextId = validIds.reduce((max, value) => Math.max(max, Number(value) || 0), 0);

  for (const doc of docs) {
    nextId += 1;
    await collection.updateOne(
      { _id: doc._id },
      { $set: { id: nextId } }
    );
  }

  await updateCounterToAtLeast(collectionName, nextId);
}

async function repairLegacyDocuments() {
  await backfillMissingNumericIds('users');
  await backfillMissingNumericIds('reposicoes');
  await backfillMissingNumericIds('faltas');
}

function mapLegacyUser(row) {
  return {
    id: Number(row.id),
    nome: normalizeText(row.nome, 'Administrador'),
    email: normalizeText(row.email).toLowerCase(),
    password_hash: row.password_hash,
    role: normalizeText(row.role, 'viewer'),
    ativo: Boolean(row.ativo),
    created_at: row.created_at || new Date().toISOString(),
    updated_at: row.updated_at || new Date().toISOString(),
  };
}

function mapLegacyReposicao(row) {
  return {
    id: Number(row.id),
    nome: normalizeText(row.nome, 'Sem nome'),
    obs: normalizeText(row.obs),
    horario: normalizeText(row.horario),
    status: normalizeText(row.status, 'PENDENTE'),
    categoria: normalizeText(row.categoria, 'GERAL'),
    dia: normalizeText(row.dia, 'SEGUNDA'),
    created_by: row.created_by ?? null,
    updated_by: row.updated_by ?? null,
    created_at: row.created_at || new Date().toISOString(),
    updated_at: row.updated_at || new Date().toISOString(),
  };
}

function mapLegacyActivity(row) {
  return {
    id: row.id || randomUUID(),
    type: normalizeText(row.type, 'SYSTEM'),
    message: normalizeText(row.message),
    data: (() => {
      try {
        return row.data ? JSON.parse(row.data) : {};
      } catch {
        return {};
      }
    })(),
    user_id: row.user_id ?? null,
    created_at: row.created_at || new Date().toISOString(),
  };
}

function mapLegacyNote(row) {
  return {
    id: row.id || randomUUID(),
    title: normalizeText(row.title),
    content: normalizeText(row.content),
    color: normalizeText(row.color, 'sun').toLowerCase(),
    scope: normalizeText(row.scope, 'personal').toLowerCase(),
    pinned: Boolean(row.pinned),
    created_by: row.created_by,
    updated_by: row.updated_by,
    created_at: row.created_at || new Date().toISOString(),
    updated_at: row.updated_at || new Date().toISOString(),
  };
}

async function migrateLegacySqliteIfNeeded() {
  if (!IMPORT_LEGACY_SQLITE) return;
  const migrated = await getMetaValue('legacy_sqlite_migrated');
  if (migrated === 'true') return;
  if (!fs.existsSync(DB_FILE)) return;

  const { users, reposicoes, activityLogs, notes } = getCollections();
  const [userCount, reposicaoCount, activityCount, noteCount] = await Promise.all([
    users.countDocuments(),
    reposicoes.countDocuments(),
    activityLogs.countDocuments(),
    notes.countDocuments(),
  ]);

  if (userCount > 0 || reposicaoCount > 0 || activityCount > 0 || noteCount > 0) {
    await setMetaValue('legacy_sqlite_migrated', 'true');
    return;
  }

  const legacyDb = new Database(DB_FILE, { readonly: true });
  try {
    const legacyUsers = legacyDb.prepare('SELECT * FROM users').all().map(mapLegacyUser);
    const legacyReposicoes = legacyDb.prepare('SELECT * FROM reposicoes').all().map(mapLegacyReposicao);
    const legacyActivity = legacyDb.prepare('SELECT * FROM activity_logs').all().map(mapLegacyActivity);
    const noteTableInfo = legacyDb.prepare("SELECT name FROM pragma_table_info('notes')").all();
    const hasScopeColumn = noteTableInfo.some((column) => column.name === 'scope');
    const legacyNotes = legacyDb.prepare(`
      SELECT id, title, content, color, ${hasScopeColumn ? 'scope' : "'personal' AS scope"}, pinned,
             created_by, updated_by, created_at, updated_at
      FROM notes
    `).all().map(mapLegacyNote);

    if (legacyUsers.length > 0) await users.insertMany(legacyUsers);
    if (legacyReposicoes.length > 0) await reposicoes.insertMany(legacyReposicoes);
    if (legacyActivity.length > 0) await activityLogs.insertMany(legacyActivity);
    if (legacyNotes.length > 0) await notes.insertMany(legacyNotes);

    const maxUserId = legacyUsers.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0);
    const maxReposicaoId = legacyReposicoes.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0);
    await updateCounterToAtLeast('users', maxUserId);
    await updateCounterToAtLeast('reposicoes', maxReposicaoId);
    await setMetaValue('legacy_sqlite_migrated', 'true');
  } finally {
    legacyDb.close();
  }
}

async function ensureConfiguredAdmin() {
  const { users } = getCollections();
  const now = new Date().toISOString();
  const adminEmail = (process.env.ADMIN_EMAIL || 'marcosmv022@gmail.com').toLowerCase();
  const existing = await users.findOne({ email: adminEmail });

  if (existing) {
    const nextUpdate = {
      nome: process.env.ADMIN_NAME || existing.nome || 'Marcos',
      password_hash: bcrypt.hashSync(process.env.ADMIN_PASSWORD || 'Casamv022@', BCRYPT_ROUNDS),
      role: 'admin',
      ativo: true,
      updated_at: now,
    };

    if (typeof existing.id !== 'number') {
      nextUpdate.id = await getNextSequence('users');
    } else {
      await updateCounterToAtLeast('users', existing.id);
    }

    await users.updateOne({ _id: existing._id }, { $set: nextUpdate });
    return;
  }

  const adminId = await getNextSequence('users');
  await users.insertOne({
    id: adminId,
    nome: process.env.ADMIN_NAME || 'Marcos',
    email: adminEmail,
    password_hash: bcrypt.hashSync(process.env.ADMIN_PASSWORD || 'Casamv022@', BCRYPT_ROUNDS),
    role: 'admin',
    ativo: true,
    created_at: now,
    updated_at: now,
  });
}

async function seedReposicoesFromJson() {
  if (!IMPORT_LEGACY_JSON) return;
  const seededMeta = await getMetaValue('legacy_reposicoes_seeded');
  if (seededMeta === 'true') return;

  const { reposicoes } = getCollections();
  const count = await reposicoes.countDocuments();

  if (count > 0 || !fs.existsSync(LEGACY_DATA_FILE)) {
    await setMetaValue('legacy_reposicoes_seeded', 'true');
    return;
  }

  const raw = JSON.parse(fs.readFileSync(LEGACY_DATA_FILE, 'utf-8'));
  const now = new Date().toISOString();
  const items = raw.map((item) => ({
    id: Number(item.id),
    nome: normalizeText(item.nome, 'Sem nome'),
    obs: normalizeText(item.obs),
    horario: normalizeText(item.horario),
    status: normalizeText(item.status, 'PENDENTE'),
    categoria: normalizeText(item.categoria, 'GERAL'),
    dia: normalizeText(item.dia, 'SEGUNDA'),
    created_by: null,
    updated_by: null,
    created_at: now,
    updated_at: now,
  }));

  if (items.length > 0) {
    await reposicoes.insertMany(items);
    const maxReposicaoId = items.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0);
    await updateCounterToAtLeast('reposicoes', maxReposicaoId);
  }

  await setMetaValue('legacy_reposicoes_seeded', 'true');
}

async function initializeDatabase() {
  await connectToDatabase();
  await resetDatabaseIfRequested();
  await initializeCounter('users', 0);
  await initializeCounter('reposicoes', 0);
  await initializeCounter('faltas', 0);
  await repairLegacyDocuments();
  await ensureIndexes();
  await migrateLegacySqliteIfNeeded();
  await ensureConfiguredAdmin();
  await seedReposicoesFromJson();
}

async function getUserById(id) {
  const { users } = getCollections();
  return users.findOne({ id: Number(id), ativo: true });
}

async function getUserByEmail(email) {
  const { users } = getCollections();
  return users.findOne({ email: normalizeText(email).toLowerCase() });
}

async function listUsers() {
  const { users } = getCollections();
  const rows = await users.find({}).toArray();
  return rows.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' }));
}

async function createUser({ nome, email, password, role, ativo }) {
  const { users } = getCollections();
  const id = await getNextSequence('users');
  const now = new Date().toISOString();
  const user = {
    id,
    nome,
    email,
    password_hash: bcrypt.hashSync(password, BCRYPT_ROUNDS),
    role,
    ativo: Boolean(ativo),
    created_at: now,
    updated_at: now,
  };

  await users.insertOne(user);
  return user;
}

async function updateUser(id, updates) {
  const { users } = getCollections();
  const next = {
    ...updates,
    updated_at: new Date().toISOString(),
  };

  if (next.password) {
    next.password_hash = bcrypt.hashSync(next.password, BCRYPT_ROUNDS);
    delete next.password;
  }

  await users.updateOne({ id: Number(id) }, { $set: next });
  return users.findOne({ id: Number(id) });
}

async function saveMoveEduFranchises(userId, franchises) {
  const { users } = getCollections();
  await users.updateOne(
    { id: Number(userId) },
    { $set: { moveedu_franchises: franchises, updated_at: new Date().toISOString() } }
  );
}

async function getPacoteBaseMensal(codigoFranquia, mes, ano) {
  const { pacotesBaseMensal } = getCollections();
  return pacotesBaseMensal.findOne({
    codigo_franquia: Number(codigoFranquia),
    mes: Number(mes),
    ano: Number(ano),
  });
}

async function savePacoteBaseMensal(baseDoc) {
  if (!baseDoc || typeof baseDoc !== 'object') {
    throw new Error('Documento de base mensal inválido.');
  }
  const codigoFranquia = Number(baseDoc.codigo_franquia ?? baseDoc.codigoFranquia);
  const mes = Number(baseDoc.mes);
  const ano = Number(baseDoc.ano);
  if (!Number.isInteger(codigoFranquia) || codigoFranquia <= 0 || !Number.isInteger(mes) || !Number.isInteger(ano)) {
    throw new Error('Franquia, mês e ano válidos são obrigatórios para salvar a base mensal.');
  }

  const { pacotesBaseMensal } = getCollections();
  const payload = {
    ...baseDoc,
    codigo_franquia: codigoFranquia,
    mes,
    ano,
    updated_at: new Date().toISOString(),
  };
  delete payload._id;

  await pacotesBaseMensal.replaceOne(
    { codigo_franquia: codigoFranquia, ano, mes },
    payload,
    { upsert: true }
  );
  return getPacoteBaseMensal(codigoFranquia, mes, ano);
}

async function updatePacoteBaseOverride(codigoFranquia, mes, ano, qtdManualOverride, userId = null) {
  const { pacotesBaseMensal } = getCollections();
  const existing = await getPacoteBaseMensal(codigoFranquia, mes, ano);
  const parsedOverride =
    qtdManualOverride === null || qtdManualOverride === undefined || qtdManualOverride === ''
      ? null
      : Math.max(1, Math.floor(Number(qtdManualOverride)));

  const nowIso = new Date().toISOString();
  if (!existing) {
    const doc = {
      codigo_franquia: Number(codigoFranquia),
      mes: Number(mes),
      ano: Number(ano),
      travada: true,
      origem: parsedOverride !== null ? 'QUANTIDADE_MANUAL' : 'AUTO_PRIMEIRA_SYNC',
      qtd_manual_override: parsedOverride,
      total_base: parsedOverride ?? 0,
      total_ativos_inicio: parsedOverride ?? 0,
      total_inativos_inicio: 0,
      contratos: [],
      marco_aulas_formacoes: {},
      marco_aulas_materias: {},
      fechada_em: nowIso,
      fechada_por: userId,
      updated_at: nowIso,
    };
    await pacotesBaseMensal.insertOne(doc);
    return getPacoteBaseMensal(codigoFranquia, mes, ano);
  }

  const fallbackOrigem = existing.origem === 'QUANTIDADE_MANUAL'
    ? 'AUTO_PRIMEIRA_SYNC'
    : (existing.origem || 'AUTO_PRIMEIRA_SYNC');

  await pacotesBaseMensal.updateOne(
    { codigo_franquia: Number(codigoFranquia), ano: Number(ano), mes: Number(mes) },
    {
      $set: {
        travada: true,
        origem: parsedOverride !== null ? 'QUANTIDADE_MANUAL' : fallbackOrigem,
        qtd_manual_override: parsedOverride,
        updated_at: nowIso,
        ...(userId ? { fechada_por: userId } : {}),
      },
    }
  );
  return getPacoteBaseMensal(codigoFranquia, mes, ano);
}

async function savePacoteAulaSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || !Array.isArray(snapshot.pacotesCompilado)) {
    throw new Error('Snapshot de pacotes inválido ou incompleto; gravação cancelada para preservar a integridade.');
  }
  const { pacotesAula } = getCollections();
  await pacotesAula.replaceOne(
    { codigo_franquia: Number(snapshot.codigoFranquia), ano: Number(snapshot.ano), mes: Number(snapshot.mes) },
    { ...snapshot, codigo_franquia: Number(snapshot.codigoFranquia), ano: Number(snapshot.ano), mes: Number(snapshot.mes) },
    { upsert: true }
  );
}

async function getPacoteAulaSnapshot(codigoFranquia, mes, ano) {
  const db = getDb();
  const { pacotesAula, auditoriaAlunos } = getCollections();
  const snapshot = await pacotesAula.findOne({
    codigo_franquia: Number(codigoFranquia),
    mes: Number(mes),
    ano: Number(ano),
  });

  if (!snapshot || !Array.isArray(snapshot.pacotesCompilado) || snapshot.pacotesCompilado.length === 0) {
    return snapshot;
  }

  const needsPhoneEnrichment = snapshot.pacotesCompilado.some(
    (item) => !item.telefoneAluno && !item.telefoneResponsavel
  );
  if (!needsPhoneEnrichment) {
    return snapshot;
  }

  // Enriquecimento em memória (somente leitura) com telefones já salvos no banco caso o snapshot anterior ainda não os tenha
  const phoneMap = new Map();
  try {
    const baseDocs = await db
      .collection('pacotes_base_mensal')
      .find({ codigo_franquia: Number(codigoFranquia) })
      .project({ contratos: 1 })
      .toArray();
    for (const bDoc of baseDocs) {
      for (const c of Array.isArray(bDoc.contratos) ? bDoc.contratos : []) {
        const cId = Number(c.contrato || 0);
        if (cId > 0 && (c.telefone_aluno || c.telefone_responsavel) && !phoneMap.has(cId)) {
          phoneMap.set(cId, {
            telefoneAluno: normalizeText(c.telefone_aluno),
            telefoneResponsavel: normalizeText(c.telefone_responsavel),
          });
        }
      }
    }

    const audDocs = await auditoriaAlunos
      .find({}, { projection: { contrato: 1, telefone_aluno: 1, telefone_responsavel: 1 } })
      .toArray();
    for (const aDoc of audDocs) {
      const cId = Number(aDoc.contrato || 0);
      if (cId > 0 && (aDoc.telefone_aluno || aDoc.telefone_responsavel) && !phoneMap.has(cId)) {
        phoneMap.set(cId, {
          telefoneAluno: normalizeText(aDoc.telefone_aluno),
          telefoneResponsavel: normalizeText(aDoc.telefone_responsavel),
        });
      }
    }
  } catch (_err) {
    return snapshot;
  }

  if (phoneMap.size === 0) return snapshot;

  return {
    ...snapshot,
    pacotesCompilado: snapshot.pacotesCompilado.map((item) => {
      if (item.telefoneAluno || item.telefoneResponsavel) return item;
      const found = phoneMap.get(Number(item.contrato || 0));
      if (!found) return item;
      return {
        ...item,
        telefoneAluno: found.telefoneAluno || '',
        telefoneResponsavel: found.telefoneResponsavel || '',
      };
    }),
  };
}

async function saveMoveEduFaltasSnapshot(codigoFranquia, items, updatedAt = new Date().toISOString(), mes, ano) {
  const { moveEduFaltas } = getCollections();
  const franchiseId = Number(codigoFranquia);
  const current = await moveEduFaltas.findOne({ codigo_franquia: franchiseId });
  const refreshedItems = new Map();
  const monthPrefix = Number.isInteger(Number(mes)) && Number.isInteger(Number(ano))
    ? `${ano}-${String(mes).padStart(2, '0')}-`
    : null;
  const retainedItems = (Array.isArray(current?.items) ? current.items : [])
    .filter((item) => !monthPrefix || !String(item.data || '').startsWith(monthPrefix));
  for (const item of [...retainedItems, ...(Array.isArray(items) ? items : [])]) {
    if (item?.id) refreshedItems.set(String(item.id), item);
  }
  await moveEduFaltas.replaceOne(
    { codigo_franquia: franchiseId },
    { codigo_franquia: franchiseId, items: [...refreshedItems.values()], updated_at: updatedAt },
    { upsert: true }
  );
}

async function resolveUserNames(userIds) {
  const ids = Array.from(new Set(userIds.filter((value) => value !== null && value !== undefined).map(Number)));
  if (ids.length === 0) return new Map();

  const { users } = getCollections();
  const rows = await users.find({ id: { $in: ids } }).toArray();
  return new Map(rows.map((row) => [row.id, row.nome]));
}

function serializeActivity(row, userNames = new Map()) {
  return {
    id: row.id,
    type: row.type,
    message: row.message,
    data: row.data || {},
    userId: row.user_id ?? null,
    userName: row.user_name || userNames.get(Number(row.user_id)) || null,
    timestamp: row.created_at,
  };
}

async function addActivity(type, message, data = {}, userId = null) {
  const { activityLogs } = getCollections();
  const entry = {
    id: randomUUID(),
    type,
    message,
    data,
    user_id: userId ?? null,
    created_at: new Date().toISOString(),
  };

  await activityLogs.insertOne(entry);
  const userNames = await resolveUserNames([userId]);
  return serializeActivity(entry, userNames);
}

async function getRecentActivity(limit = 50) {
  const { activityLogs } = getCollections();
  const rows = await activityLogs.find({}).sort({ created_at: -1 }).limit(limit).toArray();
  const userNames = await resolveUserNames(rows.map((row) => row.user_id));
  return rows.map((row) => serializeActivity(row, userNames));
}

async function listNotes({ user, search = '' }) {
  const { notes } = getCollections();
  const query = {};

  if (user.role !== 'admin') {
    query.$or = [{ scope: 'general' }, { created_by: Number(user.id) }];
  }

  if (search) {
    const regex = new RegExp(escapeRegExp(search), 'i');
    query.$and = [{ $or: [{ title: regex }, { content: regex }] }];
  }

  const rows = await notes.find(query).sort({ pinned: -1, updated_at: -1 }).toArray();
  return serializeNotes(rows);
}

function serializeNote(row, userNames = new Map()) {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    color: row.color,
    scope: row.scope,
    pinned: Boolean(row.pinned),
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    authorName: userNames.get(Number(row.created_by)) || null,
    updaterName: userNames.get(Number(row.updated_by)) || null,
  };
}

async function serializeNotes(rows) {
  const userNames = await resolveUserNames(
    rows.flatMap((row) => [row.created_by, row.updated_by])
  );
  return rows.map((row) => serializeNote(row, userNames));
}

async function getNoteById(id) {
  const { notes } = getCollections();
  return notes.findOne({ id });
}

async function createNote({ title, content, color, scope, pinned, userId }) {
  const { notes } = getCollections();
  const now = new Date().toISOString();
  const note = {
    id: randomUUID(),
    title,
    content,
    color,
    scope,
    pinned: Boolean(pinned),
    created_by: Number(userId),
    updated_by: Number(userId),
    created_at: now,
    updated_at: now,
  };

  await notes.insertOne(note);
  const serialized = await serializeNotes([note]);
  return serialized[0];
}

async function updateNote(id, updates) {
  const { notes } = getCollections();
  const next = {
    ...updates,
    updated_at: new Date().toISOString(),
  };

  await notes.updateOne({ id }, { $set: next });
  const updated = await notes.findOne({ id });
  const serialized = await serializeNotes([updated]);
  return serialized[0];
}

async function deleteNote(id) {
  const { notes } = getCollections();
  await notes.deleteOne({ id });
}

async function listReposicoes(filters = {}) {
  const { reposicoes } = getCollections();
  const query = {};

  if (filters.search) {
    const regex = new RegExp(escapeRegExp(filters.search), 'i');
    query.$or = [{ nome: regex }, { obs: regex }, { horario: regex }];
  }
  if (filters.status && filters.status !== 'TODOS') {
    query.status = filters.status;
  }
  if (filters.dia && filters.dia !== 'TODOS') {
    query.dia = filters.dia;
  }
  if (filters.categoria && filters.categoria !== 'TODOS') {
    query.categoria = filters.categoria;
  }

  const rows = await reposicoes.find(query).toArray();
  return rows.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' }));
}

async function getReposicaoById(id) {
  const { reposicoes } = getCollections();
  return reposicoes.findOne({ id: Number(id) });
}

async function createReposicao(data) {
  const { reposicoes } = getCollections();
  const now = new Date().toISOString();
  const id = await getNextSequence('reposicoes');
  const item = {
    id,
    nome: data.nome,
    obs: data.obs,
    horario: data.horario,
    status: data.status,
    categoria: data.categoria,
    dia: data.dia,
    created_by: Number(data.userId),
    updated_by: Number(data.userId),
    created_at: now,
    updated_at: now,
  };

  await reposicoes.insertOne(item);
  return item;
}

async function updateReposicao(id, updates) {
  const { reposicoes } = getCollections();
  const next = {
    ...updates,
    updated_at: new Date().toISOString(),
  };

  await reposicoes.updateOne({ id: Number(id) }, { $set: next });
  return reposicoes.findOne({ id: Number(id) });
}

async function deleteReposicao(id) {
  const { reposicoes } = getCollections();
  await reposicoes.deleteOne({ id: Number(id) });
}

async function listFaltas(filters = {}, moveEduFranchiseIds = null) {
  const { faltas } = getCollections();
  const query = {};

  if (filters.search) {
    const regex = new RegExp(escapeRegExp(filters.search), 'i');
    query.$or = [{ nome: regex }, { motivo: regex }, { obs: regex }];
  }
  if (filters.status && filters.status !== 'TODOS') {
    query.status = filters.status;
  }
  if (filters.dia && filters.dia !== 'TODOS') {
    query.dia = filters.dia;
  }
  if (filters.precisaReposicao === true) {
    query.precisa_reposicao = true;
  }
  const monthPrefix = Number.isInteger(Number(filters.mes)) && Number(filters.mes) >= 1 && Number(filters.mes) <= 12 &&
    Number.isInteger(Number(filters.ano)) && Number(filters.ano) >= 2000 && Number(filters.ano) <= 2100
    ? `${filters.ano}-${String(filters.mes).padStart(2, '0')}-`
    : null;
  if (monthPrefix) query.data = { $regex: `^${monthPrefix}` };

  const rows = await faltas.find(query).toArray();
  const { moveEduFaltas } = getCollections();
  const importQuery = Array.isArray(moveEduFranchiseIds)
    ? { codigo_franquia: { $in: moveEduFranchiseIds.map(Number) } }
    : {};
  const importSnapshots = await moveEduFaltas.find(importQuery).toArray();
  const searchRegex = filters.search ? new RegExp(escapeRegExp(filters.search), 'i') : null;
  const imported = importSnapshots.flatMap((snapshot) => Array.isArray(snapshot.items) ? snapshot.items : []).filter((item) => {
    if (monthPrefix && !String(item.data || '').startsWith(monthPrefix)) return false;
    if (searchRegex && ![item.nome, item.motivo, item.obs].some((value) => searchRegex.test(String(value || '')))) return false;
    if (filters.status && filters.status !== 'TODOS' && item.status !== filters.status) return false;
    if (filters.dia && filters.dia !== 'TODOS' && item.dia !== filters.dia) return false;
    if (filters.precisaReposicao === true && !item.precisa_reposicao) return false;
    return true;
  });
  return [...rows, ...imported].sort((a, b) => {
    const dateCompare = String(b.data || '').localeCompare(String(a.data || ''));
    if (dateCompare !== 0) return dateCompare;
    return a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' });
  });
}

async function getFaltaById(id) {
  const { faltas } = getCollections();
  return faltas.findOne({ id: Number(id) });
}

async function createFalta(data) {
  const { faltas } = getCollections();
  const now = new Date().toISOString();
  const id = await getNextSequence('faltas');
  const item = {
    id,
    nome: data.nome,
    motivo: data.motivo,
    obs: data.obs,
    data: data.data,
    hora: data.hora,
    dia: data.dia,
    status: data.status,
    precisa_reposicao: Boolean(data.precisaReposicao),
    reposicao_id: data.reposicaoId ?? null,
    contrato: data.contrato ? String(data.contrato).trim() : null,
    created_by: Number(data.userId),
    updated_by: Number(data.userId),
    created_at: now,
    updated_at: now,
  };

  await faltas.insertOne(item);
  return item;
}

async function updateFalta(id, updates) {
  const { faltas } = getCollections();
  const next = {
    ...updates,
    updated_at: new Date().toISOString(),
  };

  await faltas.updateOne({ id: Number(id) }, { $set: next });
  return faltas.findOne({ id: Number(id) });
}

async function deleteFalta(id) {
  const { faltas } = getCollections();
  await faltas.deleteOne({ id: Number(id) });
}

async function createReposicoesFromFaltas(faltaIds = [], userId, reposicaoData = {}) {
  const normalizedIds = Array.from(new Set(faltaIds.map(Number).filter((value) => Number.isFinite(value))));
  if (normalizedIds.length === 0) return [];

  const { faltas } = getCollections();
  const rows = await faltas.find({ id: { $in: normalizedIds } }).toArray();
  const created = [];

  for (const falta of rows) {
    if (!falta.precisa_reposicao || falta.reposicao_id) {
      continue;
    }

    const horarioParts = String(reposicaoData.horario || '').trim() || [falta.data, falta.hora].filter(Boolean).join(' ');
    const reposicao = await createReposicao({
      nome: falta.nome,
      obs: buildReposicaoObservationFromFalta(falta),
      horario: horarioParts,
      status: String(reposicaoData.status || 'PENDENTE').trim() || 'PENDENTE',
      categoria: String(reposicaoData.categoria || 'FALTA').trim() || 'FALTA',
      dia: String(reposicaoData.dia || falta.dia || 'SEGUNDA').trim() || 'SEGUNDA',
      userId,
    });

    await updateFalta(falta.id, {
      status: 'REPOSICAO_CRIADA',
      reposicao_id: reposicao.id,
      updated_by: Number(userId),
    });

    created.push({
      faltaId: falta.id,
      reposicao,
    });
  }

  return created;
}

async function listSavedMoveEduFranchises() {
  const { pacotesAula } = getCollections();
  const docs = await pacotesAula
    .find({}, { projection: { codigoFranquia: 1, codigo_franquia: 1, nomeFranquia: 1 } })
    .toArray();
  const map = new Map();
  for (const doc of docs) {
    const id = Number(doc.codigoFranquia || doc.codigo_franquia || 0);
    if (id > 0 && !map.has(id)) {
      map.set(id, {
        codigoFranquia: id,
        codigoEmpresa: 5,
        nomeFranquia: normalizeText(doc.nomeFranquia, `Franquia #${id}`),
      });
    }
  }
  return Array.from(map.values());
}

async function getDashboardPacoteSnapshot(allowedFranchiseIds, mes, ano) {
  const { pacotesAula } = getCollections();
  if (Array.isArray(allowedFranchiseIds) && allowedFranchiseIds.length === 0) {
    return null;
  }
  const franchiseFilter = Array.isArray(allowedFranchiseIds)
    ? { codigo_franquia: { $in: allowedFranchiseIds.map(Number) } }
    : {};

  let doc = await pacotesAula.findOne({
    ...franchiseFilter,
    mes: Number(mes),
    ano: Number(ano),
  });

  if (!doc) {
    const latest = await pacotesAula
      .find(franchiseFilter)
      .sort({ ano: -1, mes: -1, ultimaSincronizacaoEm: -1 })
      .limit(1)
      .toArray();
    doc = latest[0] || null;
  }

  if (!doc) return null;
  const fId = Number(doc.codigoFranquia || doc.codigo_franquia || 0);
  const m = Number(doc.mes || mes);
  const y = Number(doc.ano || ano);
  const baseMensal = await getPacoteBaseMensal(fId, m, y);
  return { snapshot: doc, baseMensal };
}

async function computeStats() {
  const { reposicoes } = getCollections();
  const rows = await reposicoes.find({}).toArray();

  const stats = {
    total: rows.length,
    confirmadas: 0,
    concluidas: 0,
    pendentes: 0,
    aguardandoDoc: 0,
    porDia: {},
    porCategoria: {},
  };

  rows.forEach((row) => {
    if (row.status === 'SIM') stats.confirmadas += 1;
    if (row.status === 'FEITO') stats.concluidas += 1;
    if (row.status === 'PENDENTE') stats.pendentes += 1;
    if (row.categoria === 'AGUARDANDO DOC') stats.aguardandoDoc += 1;

    stats.porDia[row.dia] = (stats.porDia[row.dia] || 0) + 1;
    stats.porCategoria[row.categoria] = (stats.porCategoria[row.categoria] || 0) + 1;
  });

  return stats;
}

async function saveRefreshToken({ token, userId, expiresAt }) {
  const { refreshTokens } = getCollections();
  await refreshTokens.insertOne({
    token,
    user_id: Number(userId),
    expires_at: expiresAt,
    created_at: new Date().toISOString(),
  });
}

async function getRefreshToken(token) {
  const { refreshTokens } = getCollections();
  return refreshTokens.findOne({ token });
}

async function deleteRefreshToken(token) {
  const { refreshTokens } = getCollections();
  await refreshTokens.deleteOne({ token });
}

async function deleteRefreshTokensByUserId(userId) {
  const { refreshTokens } = getCollections();
  await refreshTokens.deleteMany({ user_id: Number(userId) });
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildReposicaoObservationFromFalta(falta) {
  const parts = [];

  if (normalizeText(falta.motivo)) {
    parts.push(`Motivo da falta: ${normalizeText(falta.motivo)}`);
  }

  if (normalizeText(falta.obs)) {
    parts.push(`Observacao da falta: ${normalizeText(falta.obs)}`);
  }

  parts.push(`Gerada a partir da falta #${falta.id}`);

  return parts.join('\n');
}

function mapDiaAgendamento(diasStr) {
  if (!diasStr) return 'SEGUNDA';
  const first = String(diasStr).split(/[,;/]/)[0].trim().toUpperCase();
  if (first.includes('SEG')) return 'SEGUNDA';
  if (first.includes('TER')) return 'TERÇA';
  if (first.includes('QUA')) return 'QUARTA';
  if (first.includes('QUI')) return 'QUINTA';
  if (first.includes('SEX')) return 'SEXTA';
  if (first.includes('SAB') || first.includes('SÁB')) return 'SÁBADO';
  if (first.includes('DOM')) return 'DOMINGO';
  return 'SEGUNDA';
}

function mapHoraAgendamento(horasStr) {
  if (!horasStr) return '14:00';
  const first = String(horasStr).split(/[,;/]/)[0].trim();
  const match = first.match(/(\d{1,2}:\d{2})/);
  if (match) return match[1];
  return first;
}

async function saveAuditoriaBatch(itens = [], userId = null) {
  if (!Array.isArray(itens) || itens.length === 0) {
    return { upsertedCount: 0, modifiedCount: 0, total: 0 };
  }

  const { auditoriaAlunos } = getCollections();
  const now = new Date().toISOString();

  const operations = itens.map((item) => {
    const contrato = String(item.contrato || '').trim();
    const updateFields = {
      aluno: normalizeText(item.aluno),
      educador: normalizeText(item.educador),
      status_contrato: normalizeText(item.status_contrato, 'Ativo'),
      aluno_novo: normalizeText(item.aluno_novo, 'Não'),
      percentual_pacote: Number(item.percentual_pacote || 0),
      qtd_aula_realizada: Number(item.qtd_aula_realizada || 0),
      qtd_aula_extra: Number(item.qtd_aula_extra || 0),
      qtd_agendamento: Number(item.qtd_agendamento || 0),
      formacao: normalizeText(item.formacao),
      status_formacao: normalizeText(item.status_formacao),
      cursos: normalizeText(item.cursos),
      dias_agendamento: normalizeText(item.dias_agendamento),
      horas_agendamento: normalizeText(item.horas_agendamento),
      estimativa_conclusao: normalizeText(item.estimativa_conclusao),
      aula_semanal_realizada: normalizeText(item.aula_semanal_realizada),
      presencas: Number(item.presencas || 0),
      faltas: Number(item.faltas || 0),
      reposicoes: Number(item.reposicoes || 0),
      percentual_presenca: Number(item.percentual_presenca || 0),
      faltas_liquidas: Number(item.faltas_liquidas || 0),
      delta_retencao: Number(item.delta_retencao || 0),
      classificacao: normalizeText(item.classificacao, 'EM_DIA'),
      risco_critico: Boolean(item.risco_critico),
      alerta_frequencia: Boolean(item.alerta_frequencia),
      atraso_curricular: Boolean(item.atraso_curricular),
      retencao_sala: Boolean(item.retencao_sala),
      pendencia_semanal: Boolean(item.pendencia_semanal),
      em_dia: Boolean(item.em_dia),
      updated_by: userId ? Number(userId) : null,
      updated_at: now,
    };

    if (item.telefone_aluno) updateFields.telefone_aluno = normalizeText(item.telefone_aluno);
    if (item.telefone_responsavel) updateFields.telefone_responsavel = normalizeText(item.telefone_responsavel);
    if (item.turno) updateFields.turno = normalizeText(item.turno);

    return {
      updateOne: {
        filter: { contrato },
        update: {
          $set: updateFields,
          $setOnInsert: {
            contrato,
            created_by: userId ? Number(userId) : null,
            created_at: now,
          },
        },
        upsert: true,
      },
    };
  });

  const result = await auditoriaAlunos.bulkWrite(operations);
  return {
    upsertedCount: result.upsertedCount || 0,
    modifiedCount: result.modifiedCount || 0,
    matchedCount: result.matchedCount || 0,
    total: itens.length,
  };
}

async function listAuditoria(filters = {}) {
  const { auditoriaAlunos } = getCollections();
  const query = {};

  if (filters.search) {
    const regex = new RegExp(escapeRegExp(filters.search), 'i');
    query.$or = [{ aluno: regex }, { contrato: regex }, { educador: regex }];
  }
  if (filters.educador && filters.educador !== 'TODOS') {
    query.educador = filters.educador;
  }
  if (filters.classificacao && filters.classificacao !== 'TODOS') {
    query.classificacao = filters.classificacao;
  }
  if (filters.turno && filters.turno !== 'TODOS') {
    query.turno = filters.turno;
  }

  const total = await auditoriaAlunos.countDocuments(query);
  const page = Math.max(0, Number(filters.page) || 0);
  const limit = Math.min(500, Math.max(1, Number(filters.limit) || 50));
  const skip = page * limit;

  const items = await auditoriaAlunos
    .find(query)
    .sort({ updated_at: -1, aluno: 1 })
    .skip(skip)
    .limit(limit)
    .toArray();

  const allDocs = await auditoriaAlunos.find({}).toArray();
  const summary = {
    total: allDocs.length,
    emDia: allDocs.filter((d) => d.classificacao === 'EM_DIA').length,
    faltasPendentes: allDocs.filter((d) => (d.faltas_liquidas || 0) > 0).length,
    retencaoSala: allDocs.filter((d) => (d.delta_retencao || 0) > 0).length,
    criticos: allDocs.filter((d) => d.classificacao === 'CRITICO').length,
    atrasoCurricular: allDocs.filter((d) => d.classificacao === 'ATRASO_CURRICULAR').length,
    alertaFrequencia: allDocs.filter((d) => d.classificacao === 'ALERTA_FREQUENCIA').length,
    pendenciaSemanal: allDocs.filter((d) => d.classificacao === 'PENDENCIA_SEMANAL').length,
    ultimaAtualizacao: allDocs.length > 0 ? allDocs.reduce((latest, d) => (!latest || d.updated_at > latest ? d.updated_at : latest), null) : null,
  };

  const educadores = Array.from(new Set(allDocs.map((d) => d.educador).filter(Boolean))).sort();
  const turnos = Array.from(new Set(allDocs.map((d) => d.turno).filter(Boolean))).sort();

  return {
    items,
    total,
    page,
    limit,
    summary,
    educadores,
    turnos,
  };
}

async function syncFaltasFromAuditoria(userId) {
  const { auditoriaAlunos, faltas } = getCollections();
  const candidatos = await auditoriaAlunos.find({ faltas_liquidas: { $gt: 0 } }).toArray();
  const criadas = [];

  for (const aluno of candidatos) {
    const contrato = String(aluno.contrato || '').trim();
    const queryExistente = {
      $or: [
        { contrato: contrato, status: 'ABERTA' },
        { nome: aluno.aluno, status: 'ABERTA', motivo: /importação/i },
      ],
    };

    const existente = await faltas.findOne(queryExistente);
    if (existente) {
      continue;
    }

    const dia = mapDiaAgendamento(aluno.dias_agendamento);
    const hora = mapHoraAgendamento(aluno.horas_agendamento);

    const novaFalta = await createFalta({
      nome: aluno.aluno,
      motivo: 'Falta apurada via importação de relatório acadêmico',
      obs: `Contrato: ${contrato} | Educador: ${aluno.educador} | Faltas líquidas: ${aluno.faltas_liquidas}`,
      dia,
      hora,
      data: new Date().toISOString().split('T')[0],
      status: 'ABERTA',
      precisaReposicao: true,
      contrato,
      userId,
    });

    criadas.push(novaFalta);
  }

  return criadas;
}

module.exports = {
  addActivity,
  closeDatabase,
  computeStats,
  createFalta,
  createNote,
  createReposicoesFromFaltas,
  createReposicao,
  createUser,
  deleteFalta,
  deleteNote,
  deleteReposicao,
  getFaltaById,
  getRecentActivity,
  getReposicaoById,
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
  deleteRefreshToken,
  deleteRefreshTokensByUserId,
  getRefreshToken,
  saveAuditoriaBatch,
  saveRefreshToken,
  saveMoveEduFranchises,
  saveMoveEduFaltasSnapshot,
  savePacoteAulaSnapshot,
  getPacoteAulaSnapshot,
  getDashboardPacoteSnapshot,
  listSavedMoveEduFranchises,
  getPacoteBaseMensal,
  savePacoteBaseMensal,
  updatePacoteBaseOverride,
  sanitizeUser,
  syncFaltasFromAuditoria,
  updateFalta,
  updateNote,
  updateReposicao,
  updateUser,
};
