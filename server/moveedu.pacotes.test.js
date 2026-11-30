const test = require('node:test');
const assert = require('node:assert/strict');

const {
  calcularMetricasPacote,
  calcularPorcentagemPresenca,
  compilarContratoMoveEdu,
  syncPackageSnapshot,
  normalizeSnapshotForRead,
} = require('./moveedu');

function criarContratoBase({
  contractId = 5022064,
  contractCourseId = 6392908,
  qtdAulaPrevistaPacote,
  subjects,
  presences = [],
  fichaRows = [],
  schedules = [],
  statusContrato = 1,
  statusCurso = 1,
} = {}) {
  return {
    contractId,
    contractInfo: {
      Codigo: contractId,
      CodigoStatusContrato: statusContrato,
      DataInsert: '2025-05-10T00:00:00',
    },
    contractStatusDescription: statusContrato === 1 ? 'Ativo' : 'Cancelado',
    studentName: 'Aluno Teste Auditoria',
    teacher: 'Educador Teste',
    matriculationDate: '2025-05-10T00:00:00',
    isNewStudent: false,
    courses: [
      {
        Codigo: contractCourseId,
        NomeCurso: '26810_CAPACITAÇÃO [DINÂMICA]',
        CodigoStatus: statusCurso,
        DescricaoStatus: statusCurso === 1 ? 'Ativo' : 'Cancelado',
        ...(qtdAulaPrevistaPacote !== undefined ? { QtdAulaPrevistaPacote: qtdAulaPrevistaPacote } : {}),
      },
    ],
    subjects: subjects || [
      {
        CodigoContratoCurso: contractCourseId,
        CodigoContratoCursoMateria: 9001,
        CodigoMateria: 101,
        NomeMateria: 'Excel 2021',
        Ordem: 1,
        CodigoStatus: 1,
        Degustacao: 'N',
        Classificacao: 'Profissionalizante',
      },
    ],
    schedules: schedules.length
      ? schedules
      : [
          {
            CodigoAgendamentoAluno: 1,
            CodigoContratoCurso: contractCourseId,
            DiaDaSemana: 1,
            HoraInicio: '16:00:00',
            HoraFim: '18:00:00',
            QtdAula: 2,
          },
        ],
    presences,
    fichaRows,
  };
}

test('Cenários 1 a 5: 0, 1, 4, 8 e mais de 8 aulas realizadas com limite de 100% e precisão decimal', () => {
  // 0 aulas realizadas
  const c0 = calcularMetricasPacote({ qtdAulaRealizadaRecebida: 0 });
  assert.deepEqual(c0, {
    qtdAulaRealizadaRecebida: 0,
    qtdAulaPrevistaPacote: 8,
    qtdAulaRealizada: 0,
    qtdAulaExtra: 0,
    percentualPacote: 0,
  });

  // 1 aula realizada -> 12.5% exato (sem truncamento de divisão inteira para 12)
  const c1 = calcularMetricasPacote({ qtdAulaRealizadaRecebida: 1 });
  assert.equal(c1.qtdAulaRealizada, 1);
  assert.equal(c1.qtdAulaExtra, 0);
  assert.equal(c1.percentualPacote, 12.5);

  // 3 aulas -> 37.5%, 4 aulas -> 50%, 5 aulas -> 62.5%, 7 aulas -> 87.5%
  assert.equal(calcularMetricasPacote({ qtdAulaRealizadaRecebida: 3 }).percentualPacote, 37.5);
  assert.equal(calcularMetricasPacote({ qtdAulaRealizadaRecebida: 4 }).percentualPacote, 50);
  assert.equal(calcularMetricasPacote({ qtdAulaRealizadaRecebida: 5 }).percentualPacote, 62.5);
  assert.equal(calcularMetricasPacote({ qtdAulaRealizadaRecebida: 7 }).percentualPacote, 87.5);

  // 8 aulas realizadas -> 100%, extra = 0
  const c8 = calcularMetricasPacote({ qtdAulaRealizadaRecebida: 8 });
  assert.deepEqual(c8, {
    qtdAulaRealizadaRecebida: 8,
    qtdAulaPrevistaPacote: 8,
    qtdAulaRealizada: 8,
    qtdAulaExtra: 0,
    percentualPacote: 100,
  });

  // Mais de 8 aulas (ex.: 14 aulas no mês) -> bruto = 14, no pacote = 8, extra = 6, percentual cravado em 100%
  const c14 = calcularMetricasPacote({ qtdAulaRealizadaRecebida: 14 });
  assert.deepEqual(c14, {
    qtdAulaRealizadaRecebida: 14,
    qtdAulaPrevistaPacote: 8,
    qtdAulaRealizada: 8,
    qtdAulaExtra: 6,
    percentualPacote: 100,
  });
});

test('Cenário 6: Não presumir 8 aulas fixas quando o pacote possui meta distinta (ex.: 4 ou 6 aulas)', () => {
  const meta4 = calcularMetricasPacote({ qtdAulaRealizadaRecebida: 3, qtdAulaPrevistaPacote: 4 });
  assert.equal(meta4.qtdAulaPrevistaPacote, 4);
  assert.equal(meta4.qtdAulaRealizada, 3);
  assert.equal(meta4.qtdAulaExtra, 0);
  assert.equal(meta4.percentualPacote, 75);

  const meta4Excedente = calcularMetricasPacote({ qtdAulaRealizadaRecebida: 6, qtdAulaPrevistaPacote: 4 });
  assert.equal(meta4Excedente.qtdAulaRealizada, 4);
  assert.equal(meta4Excedente.qtdAulaExtra, 2);
  assert.equal(meta4Excedente.percentualPacote, 100);

  const meta6 = calcularMetricasPacote({ qtdAulaRealizadaRecebida: 1, qtdAulaPrevistaPacote: 6 });
  assert.equal(meta6.percentualPacote, 16.67);
});

test('Cenário 7: Contrato sem registros de aulas retorna 0 seguro e estimativa "Não realizou aula no mês"', () => {
  const item = criarContratoBase({ presences: [], fichaRows: [] });
  const { compiledItems, detailedItems } = compilarContratoMoveEdu(item, {
    usarFicha: true,
    month: 10,
    year: 2026,
    now: new Date('2026-11-15T12:00:00Z'),
  });

  assert.equal(compiledItems.length, 1);
  assert.equal(detailedItems.length, 0);
  assert.equal(compiledItems[0].qtdAulaRealizada, 0);
  assert.equal(compiledItems[0].qtdAulaRealizadaRecebida, 0);
  assert.equal(compiledItems[0].percentualPacote, 0);
  assert.equal(compiledItems[0].estimativaConclusaoAulas, 'Não realizou aula no mês');
});

test('Cenário 8: Faltas, matérias canceladas e degustação não contabilizam em QtdAulaRealizada', () => {
  const item = criarContratoBase({
    subjects: [
      {
        CodigoContratoCurso: 6392908,
        CodigoContratoCursoMateria: 9001,
        CodigoMateria: 101,
        NomeMateria: 'Degustação Inicial',
        Degustacao: 'S',
        CodigoStatus: 1,
      },
      {
        CodigoContratoCurso: 6392908,
        CodigoContratoCursoMateria: 9002,
        CodigoMateria: 102,
        NomeMateria: 'Matéria Cancelada',
        Degustacao: 'N',
        CodigoStatus: 3,
      },
      {
        CodigoContratoCurso: 6392908,
        CodigoContratoCursoMateria: 9003,
        CodigoMateria: 103,
        NomeMateria: 'Word 2021',
        Degustacao: 'N',
        CodigoStatus: 1,
      },
    ],
    fichaRows: [
      // Aula de degustação -> deve ser ignorada
      { CodigoContratoCurso: 6392908, CodigoContratoCursoMateria: 9001, CodigoAula: 1, DataPresenca: '2026-10-05T16:00:00', Degustacao: 'S' },
      // Aula de matéria cancelada -> deve ser ignorada
      { CodigoContratoCurso: 6392908, CodigoContratoCursoMateria: 9002, CodigoAula: 2, DataPresenca: '2026-10-06T16:00:00', Degustacao: 'N' },
      // Registro marcado como falta -> deve ser ignorado
      { CodigoContratoCurso: 6392908, CodigoContratoCursoMateria: 9003, CodigoAula: 3, DataPresenca: '2026-10-12T16:00:00', Frequencia: 'Falta' },
      // Única aula realmente realizada na matéria válida
      { CodigoContratoCurso: 6392908, CodigoContratoCursoMateria: 9003, CodigoAula: 4, DataPresenca: '2026-10-19T16:00:00', Frequencia: 'Presença' },
    ],
    presences: [
      { CodigoContratoCurso: 6392908, CodigoContratoCursoMateria: 9003, Data: '2026-10-12T00:00:00', Hora: '16:00:00', PresencaOuFalta: 'Falta', Tipo: 'Normal' },
      { CodigoContratoCurso: 6392908, CodigoContratoCursoMateria: 9003, Data: '2026-10-19T00:00:00', Hora: '16:00:00', PresencaOuFalta: 'Presença', Tipo: 'Normal' },
    ],
  });

  const { compiledItems } = compilarContratoMoveEdu(item, {
    usarFicha: true,
    month: 10,
    year: 2026,
    now: new Date('2026-11-15T12:00:00Z'),
  });

  assert.equal(compiledItems.length, 1);
  assert.equal(compiledItems[0].qtdAulaRealizada, 1);
  assert.equal(compiledItems[0].percentualPacote, 12.5);
  assert.equal(compiledItems[0].faltas, 1);
  assert.equal(compiledItems[0].presencas, 1);
});

test('Cenário 9: Presenças (PresencaFalta) NUNCA contam como aulas concluídas no pacote; frequência e pacote são independentes', () => {
  const item = criarContratoBase({
    presences: [
      // Duas presenças normais no mesmo dia (16:00 e 17:00) -> contam em presencas, NUNCA em qtdAulaRealizada!
      { CodigoContratoCurso: 6392908, CodigoContratoCursoMateria: 9001, Materia: 'Excel 2021', Data: '2026-10-05T00:00:00', Hora: '16:00:00', PresencaOuFalta: 'Presença', Tipo: 'Normal' },
      { CodigoContratoCurso: 6392908, CodigoContratoCursoMateria: 9001, Materia: 'Excel 2021', Data: '2026-10-05T00:00:00', Hora: '17:00:00', PresencaOuFalta: 'Presença', Tipo: 'Normal' },
      // Uma falta em agendamento de reposição -> conta em faltas, não em reposições
      { CodigoContratoCurso: 6392908, CodigoContratoCursoMateria: 9001, Materia: 'Excel 2021', Data: '2026-10-08T00:00:00', Hora: '14:00:00', PresencaOuFalta: 'Falta', Tipo: 'Reposição' },
      // Duas reposições efetivamente presentes no mês -> contam em presencas e reposicoes, NUNCA em qtdAulaRealizada!
      { CodigoContratoCurso: 6392908, CodigoContratoCursoMateria: 9001, Materia: 'Excel 2021', Data: '2026-10-10T00:00:00', Hora: '09:00:00', PresencaOuFalta: 'Presença', Tipo: 'Reposição' },
      { CodigoContratoCurso: 6392908, CodigoContratoCursoMateria: 9001, Materia: 'Excel 2021', Data: '2026-10-10T00:00:00', Hora: '10:00:00', PresencaOuFalta: 'Presença', Tipo: 'Reposição' },
    ],
  });

  const { compiledItems, detailedItems } = compilarContratoMoveEdu(item, {
    usarFicha: false,
    month: 10,
    year: 2026,
    now: new Date('2026-11-15T12:00:00Z'),
  });

  // Sem ObterRelatorioFicha e sem evolução de QtdAulasConcluidas no DBAcad, aulas concluídas = 0 (presenças não contam!)
  assert.equal(compiledItems[0].qtdAulaRealizada, 0);
  assert.equal(compiledItems[0].percentualPacote, 0);
  assert.equal(compiledItems[0].emDiaPacote, false);
  assert.equal(compiledItems[0].presencas, 4);
  assert.equal(compiledItems[0].faltas, 1);
  assert.equal(compiledItems[0].reposicoes, 2);
  assert.equal(compiledItems[0].deltaRetencao, 4);
  // Reposições (2) > Faltas (1): denominador não pode diminuir abaixo de presenças nem passar de 100%
  assert.equal(compiledItems[0].porcentagemPresenca, 100);
  assert.equal(compiledItems[0].qtdAgendamento, 2);
  assert.equal(detailedItems.length, 0);

  // Snapshot legado com origemQtdAula = 'PresencaFalta' deve ser zerado na leitura para não inflar pacotes com presenças
  const saneado = normalizeSnapshotForRead({
    pacotesCompilado: [
      { contrato: 10, contratoCurso: 100, aluno: 'Aluno Presença Sem Aula', alunoNovo: 'Não', origemQtdAula: 'PresencaFalta', qtdAulaRealizada: 8, qtdAulaPrevistaPacote: 8, percentualPacote: 100, presencas: 8, faltas: 0, reposicoes: 0, porcentagemPresenca: 100 },
    ],
  });
  assert.equal(saneado.pacotesCompilado[0].qtdAulaRealizada, 0);
  assert.equal(saneado.pacotesCompilado[0].emDiaPacote, false);
  assert.equal(saneado.pacotesCompilado[0].deltaRetencao, 8);
  assert.equal(saneado.resumo.totalEmDiaNaBase, 0);
  assert.equal(saneado.resumo.diferencaPresencaPacote, 100);

  assert.equal(calcularPorcentagemPresenca({ presencas: 6, faltas: 0, reposicoes: 4 }), 100);
});

test('Cenário 10: Dados incompletos, deduplicação em atualizações repetidas (idempotência) e proteção contra falha parcial', async () => {
  // 10.1: Registros duplicados e dados incompletos (Hora curta "8:00", Codigo nulo)
  const itemComDuplicatas = criarContratoBase({
    fichaRows: [
      { CodigoContratoCurso: 6392908, CodigoContratoCursoMateria: 9001, CodigoAula: 55, DataPresenca: '2026-10-05T08:00:00' },
      { CodigoContratoCurso: 6392908, CodigoContratoCursoMateria: 9001, CodigoAula: 55, DataPresenca: '2026-10-05T08:00:00' }, // duplicata exata
      { CodigoContratoCurso: 6392908, CodigoContratoCursoMateria: 9001, IdentificacaoAula: 2, DataPresenca: '2026-10-05T09:00:00' },
      { CodigoContratoCurso: 6392908, CodigoContratoCursoMateria: 9001, IdentificacaoAula: 2, DataPresenca: '2026-10-05T09:00:00' }, // duplicata por IdentificacaoAula
    ],
  });

  const run1 = compilarContratoMoveEdu(itemComDuplicatas, { usarFicha: true, month: 10, year: 2026 });
  const run2 = compilarContratoMoveEdu(itemComDuplicatas, { usarFicha: true, month: 10, year: 2026 });
  assert.equal(run1.compiledItems[0].qtdAulaRealizada, 2);
  assert.equal(run2.compiledItems[0].qtdAulaRealizada, 2);
  assert.equal(run1.compiledItems[0].percentualPacote, 25);

  // 10.2: Proteção contra falha parcial em syncPackageSnapshot (não sobrescrever contrato válido com nulo)
  const originalFetch = global.fetch;
  let failSecondContract = false;

  global.fetch = async (url) => {
    const u = String(url);
    const jsonResp = (data) => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(data),
    });

    if (u.includes('ObterUrlApi')) return jsonResp('https://api.moveedu.com.br');
    if (u.includes('Franquia/ObterFranquia')) return jsonResp({ NomeFranquia: 'Unidade Teste' });
    if (u.includes('TipoContrato/ObterTiposContrato')) return jsonResp([{ Codigo: 1, GeradorReceita: true }]);
    if (u.includes('Colaborador/ObterColaboradores')) return jsonResp([{ CodigoColaborador: 10, NomeColaborador: 'Prof. Ana' }]);
    if (u.includes('Materia/Listar')) return jsonResp([{ Codigo: 101, Gratis: 'N' }]);
    if (u.includes('ObterDadosCursosAtuais')) return jsonResp([]);
    if (u.includes('ObterContratosAtivosPorTipo')) return jsonResp([{ Codigo: 1001 }, { Codigo: 1002 }]);
    if (u.includes('ObterRelatorioFicha') && u.includes('codigoContrato=0')) {
      return jsonResp([
        { CodigoContrato: 1001, CodigoContratoCurso: 2001, CodigoContratoCursoMateria: 3001, CodigoAula: 1, DataPresenca: '2026-10-03T10:00:00' },
        { CodigoContrato: 1001, CodigoContratoCurso: 2001, CodigoContratoCursoMateria: 3001, CodigoAula: 2, DataPresenca: '2026-10-03T11:00:00' },
        { CodigoContrato: 1002, CodigoContratoCurso: 2002, CodigoContratoCursoMateria: 3002, CodigoAula: 1, DataPresenca: '2026-10-04T14:00:00' },
        { CodigoContrato: 1002, CodigoContratoCurso: 2002, CodigoContratoCursoMateria: 3002, CodigoAula: 2, DataPresenca: '2026-10-04T15:00:00' },
        { CodigoContrato: 1002, CodigoContratoCurso: 2002, CodigoContratoCursoMateria: 3002, CodigoAula: 3, DataPresenca: '2026-10-11T14:00:00' },
        { CodigoContrato: 1002, CodigoContratoCurso: 2002, CodigoContratoCursoMateria: 3002, CodigoAula: 4, DataPresenca: '2026-10-11T15:00:00' },
      ]);
    }
    if (u.includes('PesquisarDadosTelaContrato')) {
      const is1002 = u.includes('CodigoContrato=1002');
      if (is1002 && failSecondContract) {
        return { ok: false, status: 503, text: async () => 'Service Unavailable' };
      }
      const cId = is1002 ? 1002 : 1001;
      const ccId = is1002 ? 2002 : 2001;
      const ccmId = is1002 ? 3002 : 3001;
      return jsonResp({
        Contrato: { Codigo: cId, CodigoStatusContrato: 1, CodigoTipoContrato: 1, CodigoColaboradorPedagogico: 10, DataInsert: '2025-02-01T00:00:00' },
        AlunoPessoa: { Pessoa: { NomePessoaNomeFantasia: is1002 ? 'Bruno Costa' : 'Amanda Lima' } },
        Cursos: [{ Codigo: ccId, NomeCurso: 'Informática', CodigoStatus: 1 }],
        Materias: [{ CodigoContratoCurso: ccId, CodigoContratoCursoMateria: ccmId, CodigoMateria: 101, NomeMateria: 'Excel', Degustacao: 'N', CodigoStatus: 1 }],
        Agendamentos: [{ CodigoAgendamentoAluno: 1, CodigoContratoCurso: ccId, DiaDaSemana: 6, HoraInicio: '10:00:00', HoraFim: '12:00:00', QtdAula: 2 }],
      });
    }
    if (u.includes('ObterPresencaFaltasPorContrato')) {
      if (u.includes('codigoContrato=1002') && failSecondContract) {
        return { ok: false, status: 503, text: async () => 'Service Unavailable' };
      }
      return jsonResp([]);
    }
    return jsonResp([]);
  };

  try {
    const session = {
      baseUrl: 'https://api.moveedu.com.br',
      accessKey: 'test-key',
      password: 'test-pass',
      franchises: [{ codigoFranquia: 1916, codigoEmpresa: 1, nomeFranquia: 'Unidade Teste' }],
    };

    // Primeira sincronização completa
    const snap1 = await syncPackageSnapshot(session, 1916, 10, 2026);
    assert.equal(snap1.origemContagemAulas, 'ObterRelatorioFicha');
    assert.equal(snap1.pacotesCompilado.length, 2);
    assert.equal(snap1.pacotesCompilado.find((r) => r.contrato === 1001).qtdAulaRealizada, 2);
    assert.equal(snap1.pacotesCompilado.find((r) => r.contrato === 1002).qtdAulaRealizada, 4);

    // Segunda sincronização idêntica (idempotência)
    const snap2 = await syncPackageSnapshot(session, 1916, 10, 2026, { previousSnapshot: snap1 });
    assert.equal(snap2.pacotesCompilado.find((r) => r.contrato === 1001).qtdAulaRealizada, 2);
    assert.equal(snap2.pacotesCompilado.find((r) => r.contrato === 1002).qtdAulaRealizada, 4);

    // Terceira sincronização com erro HTTP 503 transitório no contrato 1002 -> deve preservar os dados válidos de 1002!
    failSecondContract = true;
    const snap3 = await syncPackageSnapshot(session, 1916, 10, 2026, { previousSnapshot: snap2 });
    assert.equal(snap3.contratosPreservadosPorFalhaParcial, 1);
    const preserved1002 = snap3.pacotesCompilado.find((r) => r.contrato === 1002);
    assert.ok(preserved1002);
    assert.equal(preserved1002.qtdAulaRealizada, 4);
    assert.equal(preserved1002.percentualPacote, 50);
    assert.equal(preserved1002.preservadoDeSnapshotAnterior, true);
  } finally {
    global.fetch = originalFetch;
  }

  // 10.3: Retrocompatibilidade de documentos legados do MongoDB (ex.: qtdAulaRealizada = 14 sem teto)
  const legacyNormalized = normalizeSnapshotForRead({
    pacotesCompilado: [
      { aluno: 'Legado Excedente', contrato: 999, contratoCurso: 9991, qtdAulaRealizada: 14, qtdAulaExtra: 6, percentualPacote: 100, presencas: 14, faltas: 0, reposicoes: 0, porcentagemPresenca: 100 },
    ],
  });
  assert.equal(legacyNormalized.pacotesCompilado[0].qtdAulaRealizadaRecebida, 14);
  assert.equal(legacyNormalized.pacotesCompilado[0].qtdAulaRealizada, 8);
  assert.equal(legacyNormalized.pacotesCompilado[0].qtdAulaExtra, 6);
});

test('Cenário 11: Regra Oficial de Abertura do Mês (Ativos e Inativos incluídos; Matrículas do mês excluídas; Inglês, Robótica e Renovação futura descontados)', () => {
  // 11.1: Evolução DBAcad pelo marco do início do mês (ex.: Clara 50 concluídas totais - 44 no início do mês = 6 aulas, mesmo com 12 presenças)
  const claraItem = criarContratoBase({
    contractId: 5084769,
    contractCourseId: 6500001,
    subjects: [
      { CodigoContratoCurso: 6500001, CodigoContratoCursoMateria: 7001, CodigoMateria: 101, NomeMateria: 'Windows', CodigoStatus: 7, Degustacao: 'N', QtdAulasConcluidas: 16 },
      { CodigoContratoCurso: 6500001, CodigoContratoCursoMateria: 7002, CodigoMateria: 102, NomeMateria: 'Word', CodigoStatus: 7, Degustacao: 'N', QtdAulasConcluidas: 16 },
      { CodigoContratoCurso: 6500001, CodigoContratoCursoMateria: 7003, CodigoMateria: 103, NomeMateria: 'Excel', CodigoStatus: 7, Degustacao: 'N', QtdAulasConcluidas: 16 },
      { CodigoContratoCurso: 6500001, CodigoContratoCursoMateria: 7004, CodigoMateria: 104, NomeMateria: 'PowerPoint', CodigoStatus: 1, Degustacao: 'N', QtdAulasConcluidas: 2 },
    ],
    presences: Array.from({ length: 12 }, (_, idx) => ({
      CodigoContratoCurso: 6500001,
      CodigoContratoCursoMateria: 7004,
      Data: `2026-11-${String((idx % 20) + 1).padStart(2, '0')}T00:00:00`,
      Hora: `${String(8 + (idx % 4)).padStart(2, '0')}:00:00`,
      PresencaOuFalta: 'Presença',
      Tipo: 'Normal',
    })),
  });

  const claraCompiled = compilarContratoMoveEdu(claraItem, {
    usarFicha: false,
    marcoAulasFormacoes: { '6500001': 44 },
    month: 11,
    year: 2026,
    now: new Date('2026-11-28T18:00:00Z'),
  });
  assert.equal(claraCompiled.compiledItems[0].qtdAulaRealizada, 6);
  assert.equal(claraCompiled.compiledItems[0].origemQtdAula, 'Evolução DBAcad (API)');
  assert.equal(claraCompiled.compiledItems[0].presencas, 12);
  assert.equal(claraCompiled.compiledItems[0].deltaRetencao, 6);
  assert.equal(claraCompiled.compiledItems[0].emDiaPacote, false);

  // 11.2: Inglês (veterano, inativo ou aluno novo) é descontado da base e NÃO conta como em dia na base
  const inglesVeterano = compilarContratoMoveEdu({
    ...criarContratoBase({
      contractId: 5084833,
      contractCourseId: 6600001,
      subjects: [
        { CodigoContratoCurso: 6600001, CodigoContratoCursoMateria: 8001, CodigoMateria: 201, NomeMateria: 'Annual Book - Multimídia', Classificacao: 'Ingles', CodigoStatus: 1, Degustacao: 'N' },
      ],
    }),
    isNewStudent: false,
  }, { month: 11, year: 2026, now: new Date('2026-11-28T18:00:00Z') }).compiledItems[0];

  const inglesInativo = compilarContratoMoveEdu({
    ...criarContratoBase({
      contractId: 5145110,
      contractCourseId: 6600003,
      statusContrato: 5,
      courses: [{ Codigo: 6600003, NomeCurso: 'Annual Book - Multimídia (8 hrs.)', CodigoStatus: 8, DescricaoStatus: 'Trancado' }],
      subjects: [
        { CodigoContratoCurso: 6600003, CodigoContratoCursoMateria: 8003, CodigoMateria: 201, NomeMateria: 'Annual Book 2', Classificacao: 'Ingles', CodigoStatus: 1, Degustacao: 'N' },
      ],
    }),
    contractStatusDescription: 'Inativo/Desistente',
    isNewStudent: false,
  }, { month: 11, year: 2026, now: new Date('2026-11-28T18:00:00Z') }).compiledItems[0];

  const inglesNovo = compilarContratoMoveEdu({
    ...criarContratoBase({
      contractId: 5414473,
      contractCourseId: 6600002,
      subjects: [
        { CodigoContratoCurso: 6600002, CodigoContratoCursoMateria: 8002, CodigoMateria: 201, NomeMateria: 'Annual Book - Multimídia', Classificacao: 'Ingles', CodigoStatus: 1, Degustacao: 'N' },
      ],
    }),
    isNewStudent: true,
  }, { month: 11, year: 2026, now: new Date('2026-11-28T18:00:00Z') }).compiledItems[0];

  assert.equal(inglesVeterano.ehIngles, true);
  assert.equal(inglesVeterano.ehDescontadoBase, true);
  assert.equal(inglesVeterano.emDiaPacote, false);
  assert.equal(inglesVeterano.foraDaBase, true);

  assert.equal(inglesInativo.ehIngles, true);
  assert.equal(inglesInativo.ehInativo, true);
  assert.equal(inglesInativo.ehDescontadoBase, true);
  assert.equal(inglesInativo.foraDaBase, true);

  assert.equal(inglesNovo.ehIngles, true);
  assert.equal(inglesNovo.emDiaPacote, false);
  assert.equal(inglesNovo.foraDaBase, true);

  // 11.3: Contrato Inativo regular na abertura do mês entra na base com 0% e emDiaPacote = false
  const inativoItem = compilarContratoMoveEdu({
    ...criarContratoBase({ contractId: 5143598, statusContrato: 5 }),
    contractStatusDescription: 'Inativo/Desistente',
  }, { month: 11, year: 2026, now: new Date('2026-11-28T18:00:00Z') }).compiledItems[0];
  assert.equal(inativoItem.ehInativo, true);
  assert.equal(inativoItem.ehDescontadoBase, false);
  assert.equal(inativoItem.foraDaBase, false);
  assert.equal(inativoItem.emDiaPacote, false);

  // 11.4: Fórmula oficial descontando 18 Inglês, 2 Robótica e 3 Renovação futura (Base = 262 + 13 + 8 = 283; Em dia = 262 -> 92.58%)
  const mockRows = [];
  const baseContratosLegado = [];
  for (let i = 1; i <= 262; i++) {
    mockRows.push({ contrato: 10000 + i, contratoCurso: 20000 + i, aluno: `Vet Din EmDia ${i}`, alunoNovo: 'Não', qtdAulaRealizada: 8, qtdAulaPrevistaPacote: 8, percentualPacote: 100, estimativaConclusaoAulas: 'Dentro do estimado' });
    baseContratosLegado.push({ contrato: 10000 + i, status: 'Ativo', eh_ingles: false });
  }
  for (let i = 1; i <= 18; i++) {
    // Mesmo que venha de snapshot legado com "Inglês (em dia)", deve ser descontado da base e do numerador!
    mockRows.push({ contrato: 30000 + i, contratoCurso: 40000 + i, aluno: `Vet Ingles ${i}`, alunoNovo: 'Não', ehIngles: true, formacao: 'Annual Book', origemQtdAula: 'Regra Inglês (Em Dia)', qtdAulaRealizada: 8, qtdAulaPrevistaPacote: 8, percentualPacote: 100, presencas: 4, estimativaConclusaoAulas: 'Inglês (em dia)' });
    baseContratosLegado.push({ contrato: 30000 + i, status: 'Ativo', eh_ingles: true });
  }
  for (let i = 1; i <= 2; i++) {
    mockRows.push({ contrato: 41000 + i, contratoCurso: 42000 + i, aluno: `Vet Robotica ${i}`, alunoNovo: 'Não', formacao: 'Robótica Educacional (48 hrs.)', qtdAulaRealizada: 4, qtdAulaPrevistaPacote: 8, percentualPacote: 50 });
  }
  for (let i = 1; i <= 3; i++) {
    mockRows.push({ contrato: 43000 + i, contratoCurso: 44000 + i, aluno: `Vet Renov Futura ${i}`, alunoNovo: 'Não', tipoContrato: 'Renovação Futura', formacao: '26810_CAPACITAÇÃO [DINÂMICA]', qtdAulaRealizada: 0, qtdAulaPrevistaPacote: 8, percentualPacote: 0 });
  }
  for (let i = 1; i <= 13; i++) {
    mockRows.push({ contrato: 50000 + i, contratoCurso: 60000 + i, aluno: `Vet Atrasado ${i}`, alunoNovo: 'Não', qtdAulaRealizada: 4, qtdAulaPrevistaPacote: 8, percentualPacote: 50, estimativaConclusaoAulas: 'Muito abaixo do estimado' });
    baseContratosLegado.push({ contrato: 50000 + i, status: 'Ativo', eh_ingles: false });
  }
  for (let i = 1; i <= 8; i++) {
    mockRows.push({ contrato: 70000 + i, contratoCurso: 80000 + i, aluno: `Vet Inativo ${i}`, alunoNovo: 'Não', ehInativo: true, statusContrato: 'Inativo/Desistente', qtdAulaRealizada: 0, qtdAulaPrevistaPacote: 8, percentualPacote: 0 });
    baseContratosLegado.push({ contrato: 70000 + i, status: 'Inativo/Desistente', eh_ingles: false });
  }
  for (let i = 1; i <= 10; i++) {
    mockRows.push({ contrato: 90000 + i, contratoCurso: 95000 + i, aluno: `Novo Din ${i}`, alunoNovo: 'Sim', qtdAulaRealizada: 2, qtdAulaPrevistaPacote: 8, percentualPacote: 25, estimativaConclusaoAulas: 'Muito abaixo do estimado' });
  }
  mockRows.push(inglesNovo);

  const normalized = normalizeSnapshotForRead(
    { pacotesCompilado: mockRows },
    { travada: true, origem: 'AUTO_PRIMEIRA_SYNC', total_base: 301, contratos: baseContratosLegado }
  );
  assert.equal(normalized.resumo.totalBaseFixa, 283);
  assert.equal(normalized.resumo.totalContratosVeteranos, 283);
  assert.equal(normalized.resumo.totalDinamicaVeteranosEmDia, 262);
  assert.equal(normalized.resumo.totalInglesVeteranos, 0);
  assert.equal(normalized.resumo.totalInglesDescontados, 18);
  assert.equal(normalized.resumo.totalRoboticaDescontados, 2);
  assert.equal(normalized.resumo.totalRenovacaoFuturaDescontados, 3);
  assert.equal(normalized.resumo.totalDescontadosVeteranos, 23);
  assert.equal(normalized.resumo.totalEmDiaNaBase, 262);
  assert.equal(normalized.resumo.totalInativosVeteranos, 8);
  assert.equal(normalized.resumo.totalAlunosNovos, 11);
  assert.equal(normalized.resumo.percentualPacoteOficial, 92.58);
});

test('Cenário 12: Contratos combo (Dinâmica + Inglês), módulo de Robótica dentro da Dinâmica e Renovação futura por data inicial futura', () => {
  // 12.1: Combo no mesmo contrato (Annual Book + Capacitação Dinâmica atrasada) -> ignora só Inglês e avalia Dinâmica na base!
  const comboContract = {
    contractId: 5073454,
    contractInfo: { Codigo: 5073454, CodigoStatusContrato: 1, DataInsert: '2025-03-10T00:00:00' },
    contractStatusDescription: 'Ativo',
    studentName: 'Aluna Combo Teste',
    teacher: 'Educador Combo',
    matriculationDate: '2025-03-10T00:00:00',
    isNewStudent: false,
    courses: [
      { Codigo: 7001, NomeCurso: 'Annual Book - Multimídia (24 hrs.)', CodigoStatus: 1, DescricaoStatus: 'Ativo' },
      { Codigo: 7002, NomeCurso: '26810_CAPACITAÇÃO [DINÂMICA] (192 hrs.)', CodigoStatus: 1, DescricaoStatus: 'Ativo' },
    ],
    subjects: [
      { CodigoContratoCurso: 7001, CodigoContratoCursoMateria: 8101, CodigoMateria: 201, NomeMateria: 'Annual Book 2', Classificacao: 'Ingles', CodigoStatus: 1, Degustacao: 'N' },
      { CodigoContratoCurso: 7002, CodigoContratoCursoMateria: 8102, CodigoMateria: 101, NomeMateria: 'Excel 2021', Classificacao: 'Profissionalizante', CodigoStatus: 1, Degustacao: 'N', QtdAulasConcluidas: 4 },
    ],
    schedules: [
      { CodigoAgendamentoAluno: 1, CodigoContratoCurso: 7002, DiaDaSemana: 3, HoraInicio: '14:00:00', HoraFim: '16:00:00', QtdAula: 2 },
    ],
    presences: [],
    fichaRows: [],
  };

  const comboRes = compilarContratoMoveEdu(comboContract, {
    usarFicha: false,
    marcoAulasFormacoes: { '7002': 0 },
    month: 11,
    year: 2026,
    now: new Date('2026-11-28T18:00:00Z'),
  });
  assert.equal(comboRes.compiledItems.length, 2);
  const itemIng = comboRes.compiledItems.find((i) => i.contratoCurso === 7001);
  const itemDin = comboRes.compiledItems.find((i) => i.contratoCurso === 7002);
  assert.equal(itemIng.ehIngles, true);
  assert.equal(itemIng.foraDaBase, true);
  assert.equal(itemDin.ehIngles, false);
  assert.equal(itemDin.foraDaBase, false);
  assert.equal(itemDin.qtdAulaRealizada, 4);
  assert.equal(itemDin.emDiaPacote, false);

  // 12.2: Aluno de Capacitação [Dinâmica] que possui uma matéria "Robótica Arduíno com IOT" na grade NÃO é descontado como Robótica
  const dinamicaComModuloRobotica = criarContratoBase({
    contractId: 4911958,
    contractCourseId: 7003,
    subjects: [
      { CodigoContratoCurso: 7003, CodigoContratoCursoMateria: 8201, CodigoMateria: 101, NomeMateria: 'Excel 2021', CodigoStatus: 1, Degustacao: 'N', QtdAulasConcluidas: 8 },
      { CodigoContratoCurso: 7003, CodigoContratoCursoMateria: 8202, CodigoMateria: 102, NomeMateria: 'Robótica Arduíno com IOT - Módulo I', CodigoStatus: 1, Degustacao: 'N', QtdAulasConcluidas: 0 },
    ],
  });
  const dinRobRes = compilarContratoMoveEdu(dinamicaComModuloRobotica, {
    usarFicha: false,
    marcoAulasFormacoes: { '7003': 0 },
    month: 11,
    year: 2026,
    now: new Date('2026-11-28T18:00:00Z'),
  });
  assert.equal(dinRobRes.compiledItems[0].ehRobotica, false);
  assert.equal(dinRobRes.compiledItems[0].foraDaBase, false);
  assert.equal(dinRobRes.compiledItems[0].emDiaPacote, true);

  // 12.3: Renovação futura assinada em outubro para iniciar somente em janeiro do ano seguinte -> descontada em novembro
  const renovacaoFuturaPorData = criarContratoBase({
    contractId: 5999001,
    contractCourseId: 7004,
  });
  renovacaoFuturaPorData.contractInfo.DataInsert = '2026-10-20T00:00:00';
  renovacaoFuturaPorData.contractInfo.DataInicial = '2027-01-10T00:00:00';

  const renFutRes = compilarContratoMoveEdu(renovacaoFuturaPorData, {
    usarFicha: false,
    month: 11,
    year: 2026,
    now: new Date('2026-11-28T18:00:00Z'),
  });
  assert.equal(renFutRes.compiledItems[0].ehRenovacaoFutura, true);
  assert.equal(renFutRes.compiledItems[0].ehDescontadoBase, true);
  assert.equal(renFutRes.compiledItems[0].foraDaBase, true);
  assert.equal(renFutRes.compiledItems[0].emDiaPacote, false);

  // Consolidando os três contratos acima: Base = 2 (combo Dinâmica atrasado + Dinâmica em dia; Renovação futura descontada) -> 1/2 = 50%
  const resumoCombo = normalizeSnapshotForRead(
    {
      pacotesCompilado: [
        ...comboRes.compiledItems,
        ...dinRobRes.compiledItems,
        ...renFutRes.compiledItems,
      ],
    },
    {
      travada: true,
      origem: 'AUTO_PRIMEIRA_SYNC',
      total_base: 2,
      contratos: [
        // Mesmo que na base antiga o contrato combo estivesse com eh_ingles: true, ele é preservado na base pois tem formação Dinâmica!
        { contrato: 5073454, status: 'Ativo', eh_ingles: true },
        { contrato: 4911958, status: 'Ativo', eh_ingles: false },
      ],
    }
  );
  assert.equal(resumoCombo.resumo.totalBaseFixa, 2);
  assert.equal(resumoCombo.resumo.totalEmDiaNaBase, 1);
  assert.equal(resumoCombo.resumo.totalVeteranosAtrasadosAtivos, 1);
  assert.equal(resumoCombo.resumo.totalRenovacaoFuturaDescontados, 1);
  assert.equal(resumoCombo.resumo.percentualPacoteOficial, 50);
});

test('Cenário 13: Régua semanal oficial (dias 7/14/21/28 -> 2+/4+/6+/8+ aulas), Sala Renovação, múltiplas formações e Meta 90%', () => {
  const { availableLessons } = require('./moveedu');

  assert.deepEqual(availableLessons(11, 2026, new Date(2026, 10, 7, 12, 0, 0)), { week: 1, lessons: 2, isCurrentMonth: true });
  assert.deepEqual(availableLessons(11, 2026, new Date(2026, 10, 14, 12, 0, 0)), { week: 2, lessons: 4, isCurrentMonth: true });
  assert.deepEqual(availableLessons(11, 2026, new Date(2026, 10, 21, 12, 0, 0)), { week: 3, lessons: 6, isCurrentMonth: true });
  assert.deepEqual(availableLessons(11, 2026, new Date(2026, 10, 28, 12, 0, 0)), { week: 4, lessons: 8, isCurrentMonth: true });

  // Dia 30 (segunda-feira de manhã, antes do horário de aula de segunda às 16h): aluno com 6 aulas concluídas NÃO fica em dia na 4ª semana!
  const seisAulasDia30 = criarContratoBase({
    contractId: 600001,
    contractCourseId: 610001,
    subjects: [
      { CodigoContratoCurso: 610001, CodigoContratoCursoMateria: 9101, CodigoMateria: 101, NomeMateria: 'Excel', CodigoStatus: 1, Degustacao: 'N', QtdAulasConcluidas: 6 },
    ],
  });
  const resDia30 = compilarContratoMoveEdu(seisAulasDia30, {
    usarFicha: false,
    marcoAulasFormacoes: { '610001': 0 },
    month: 11,
    year: 2026,
    now: new Date(2026, 10, 30, 10, 0, 0),
  });
  assert.equal(resDia30.compiledItems[0].qtdAulaRealizada, 6);
  assert.equal(resDia30.compiledItems[0].emDiaPacote, false);

  // Aluno colocado na "Sala Renovação" -> descontado como Renovação futura
  const salaRenovacao = criarContratoBase({
    contractId: 600002,
    contractCourseId: 610002,
    schedules: [
      { CodigoAgendamentoAluno: 1, CodigoContratoCurso: 610002, DiaDaSemana: 2, HoraInicio: '14:00:00', HoraFim: '16:00:00', QtdAula: 2, NomeSala: 'Sala Renovação' },
    ],
  });
  const resSalaRenov = compilarContratoMoveEdu(salaRenovacao, {
    usarFicha: false,
    marcoAulasFormacoes: { '610002': 0 },
    month: 11,
    year: 2026,
    now: new Date(2026, 10, 30, 10, 0, 0),
  });
  assert.equal(resSalaRenov.compiledItems[0].ehRenovacaoFutura, true);
  assert.equal(resSalaRenov.compiledItems[0].foraDaBase, true);

  // Exemplo oficial do treinamento: Base ajustada = 310, Formações entregues = 279, Presença = 95% -> Entrega = 90%, Meta = 279, Faltam = 0, Diferença = 5 p.p.
  const formacoesExemplo = [];
  for (let i = 1; i <= 279; i++) {
    formacoesExemplo.push({
      contrato: 80000 + i,
      contratoCurso: 85000 + i,
      aluno: `Aluno Entregue ${i}`,
      alunoNovo: 'Não',
      origemQtdAula: 'Evolução DBAcad (API)',
      qtdAulaRealizada: 8,
      qtdAulaPrevistaPacote: 8,
      percentualPacote: 100,
      presencas: 19,
      faltas: 1,
      reposicoes: 0,
      porcentagemPresenca: 95,
    });
  }
  for (let i = 1; i <= 31; i++) {
    formacoesExemplo.push({
      contrato: 81000 + i,
      contratoCurso: 86000 + i,
      aluno: `Aluno Pendente ${i}`,
      alunoNovo: 'Não',
      origemQtdAula: 'Evolução DBAcad (API)',
      qtdAulaRealizada: 4,
      qtdAulaPrevistaPacote: 8,
      percentualPacote: 50,
      presencas: 19,
      faltas: 1,
      reposicoes: 0,
      porcentagemPresenca: 95,
    });
  }

  const exemploNorm = normalizeSnapshotForRead({
    qtdAulaDisponivelPadrao: 8,
    pacotesCompilado: formacoesExemplo,
  });
  assert.equal(exemploNorm.resumo.totalBaseFixa, 310);
  assert.equal(exemploNorm.resumo.totalEmDiaNaBase, 279);
  assert.equal(exemploNorm.resumo.percentualPacoteOficial, 90);
  assert.equal(exemploNorm.resumo.metaMinimaFormacoes90, 279);
  assert.equal(exemploNorm.resumo.faltamParaMeta90, 0);
  assert.equal(exemploNorm.resumo.metaAtingida, true);
  assert.equal(exemploNorm.resumo.mediaPercentualPresenca, 95);
  assert.equal(exemploNorm.resumo.diferencaPresencaPacote, 5);
});
