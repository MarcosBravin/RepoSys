import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Drawer,
  FormControl,
  Grid,
  IconButton,
  InputAdornment,
  InputLabel,
  LinearProgress,
  MenuItem,
  Select,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TableSortLabel,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import RefreshIcon from '@mui/icons-material/Refresh';
import GroupsIcon from '@mui/icons-material/Groups';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import SearchIcon from '@mui/icons-material/Search';
import CloseIcon from '@mui/icons-material/Close';
import AddTaskIcon from '@mui/icons-material/AddTask';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import EventRepeatIcon from '@mui/icons-material/EventRepeat';
import SchoolIcon from '@mui/icons-material/School';
import WhatsAppIcon from '@mui/icons-material/WhatsApp';
import EditIcon from '@mui/icons-material/Edit';
import LockIcon from '@mui/icons-material/Lock';
import { api, canManageReposicoes, getErrorMessage, resolveDia } from '../services/api';
import { getColors } from '../theme/theme';
import NewReposicaoDialog from '../components/NewReposicaoDialog';

const MONTHS = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

function getEstimativaStyle(estimativa = '') {
  const norm = String(estimativa || '').toLowerCase();
  if (
    norm.includes('descontad') ||
    norm.includes('inglês') ||
    norm.includes('ingles') ||
    norm.includes('robótica') ||
    norm.includes('robotica') ||
    norm.includes('renovação futura') ||
    norm.includes('renovacao futura')
  ) {
    if (norm.includes('aluno novo')) {
      return { color: '#A855F7', bg: 'rgba(168, 85, 247, 0.14)' };
    }
    if (norm.includes('aguardando marco')) {
      return { color: '#64748B', bg: 'rgba(100, 116, 139, 0.16)' };
    }
    return { color: '#64748B', bg: 'rgba(100, 116, 139, 0.16)' };
  }
  if (norm.includes('aguardando marco')) {
    return { color: '#64748B', bg: 'rgba(100, 116, 139, 0.16)' };
  }
  if (norm.includes('inativo') || norm.includes('desistente')) {
    return { color: '#EF4444', bg: 'rgba(239, 68, 68, 0.14)' };
  }
  if (norm.includes('muito acima') || norm.includes('acima')) {
    return { color: '#10B981', bg: 'rgba(16, 185, 129, 0.14)' };
  }
  if (norm.includes('dentro')) {
    return { color: '#38BDF8', bg: 'rgba(56, 189, 248, 0.14)' };
  }
  if (norm.startsWith('abaixo')) {
    return { color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.14)' };
  }
  if (norm.includes('muito abaixo') || norm.includes('não realizou') || norm.includes('nao realizou')) {
    return { color: '#EF4444', bg: 'rgba(239, 68, 68, 0.14)' };
  }
  return { color: '#94A3B8', bg: 'rgba(148, 163, 184, 0.14)' };
}

function cleanPhoneForWhatsApp(raw = '') {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length >= 10 && digits.length <= 11) return `55${digits}`;
  if (digits.startsWith('55') && digits.length >= 12) return digits;
  return '';
}

function buildWhatsAppUrl(waPhone, alunoNome) {
  if (!waPhone) return '';
  const msg = encodeURIComponent(
    `Olá, tudo bem? Entramos em contato referente ao acompanhamento das aulas de ${alunoNome || 'aluno(a)'}.`
  );
  return `https://wa.me/${waPhone}?text=${msg}`;
}

function inferDiaReposicao(diasAgendamento = '') {
  const first = String(diasAgendamento || '').split(',')[0].trim().toUpperCase();
  if (first.includes('SEG')) return 'SEGUNDA';
  if (first.includes('TER')) return 'TERÇA';
  if (first.includes('QUA')) return 'QUARTA';
  if (first.includes('QUI')) return 'QUINTA';
  if (first.includes('SEX')) return 'SEXTA';
  if (first.includes('SAB') || first.includes('SÁB')) return 'SÁBADO';
  return resolveDia('');
}

function StatCard({ icon, label, value, color, sub, progress = null, action = null }) {
  return (
    <Card sx={{ height: '100%' }}>
      <CardContent sx={{ p: 2.25 }}>
        <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', mb: 1.25 }}>
          <Box
            sx={{
              width: 40,
              height: 40,
              borderRadius: 1.5,
              bgcolor: `${color}22`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
            {React.cloneElement(icon, { sx: { color, fontSize: 20 } })}
          </Box>
          <Stack direction="row" spacing={0.5} alignItems="center">
            <Typography
              variant="h4"
              fontWeight={700}
              sx={{ color, fontFamily: '"IBM Plex Mono", monospace', lineHeight: 1.1 }}>
              {value}
            </Typography>
            {action}
          </Stack>
        </Box>
        <Typography variant="body2" color="text.primary" fontWeight={600} sx={{ mb: 0.25 }}>
          {label}
        </Typography>
        {progress !== null && (
          <LinearProgress
            variant="determinate"
            value={Math.max(0, Math.min(100, Number(progress) || 0))}
            sx={{
              height: 6,
              borderRadius: 3,
              my: 0.75,
              bgcolor: `${color}20`,
              '& .MuiLinearProgress-bar': { bgcolor: color, borderRadius: 3 },
            }}
          />
        )}
        {sub && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.4 }}>
            {sub}
          </Typography>
        )}
      </CardContent>
    </Card>
  );
}

function StudentPackageDrawer({
  item,
  detailedLessons = [],
  monthName,
  year,
  canManage,
  onClose,
  onCreateReposicao,
}) {
  if (!item) return null;

  const prevista = item.qtdAulaPrevistaPacote || 8;
  const recebida = item.qtdAulaRealizadaRecebida ?? item.qtdAulaRealizada ?? 0;
  const exibidaPacote = Math.min(prevista, item.qtdAulaRealizada ?? 0);
  const extras = item.qtdAulaExtra ?? Math.max(0, recebida - prevista);
  const estStyle = getEstimativaStyle(item.estimativaConclusaoAulas);
  const rawPhone = item.telefoneAluno || item.telefoneResponsavel || '';
  const waPhone = cleanPhoneForWhatsApp(rawPhone);

  const studentLessons = detailedLessons.filter(
    (entry) => Number(entry.contratoCurso) === Number(item.contratoCurso)
  );

  return (
    <Drawer
      anchor="right"
      open={Boolean(item)}
      onClose={onClose}
      PaperProps={{ sx: { width: { xs: '100%', sm: 440 }, p: 2.5 } }}>
      <Stack spacing={2}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1 }}>
          <Box>
            <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
              <Typography variant="h6" fontWeight={700}>{item.aluno}</Typography>
              {item.alunoNovo === 'Sim' && (
                <Chip size="small" color="secondary" label="Matrícula no mês · Excluída" sx={{ height: 20 }} />
              )}
              {item.ehIngles && (
                <Chip size="small" color="info" label="Inglês · Descontado" sx={{ height: 20 }} />
              )}
              {item.ehRobotica && (
                <Chip size="small" color="info" label="Robótica · Descontado" sx={{ height: 20 }} />
              )}
              {item.ehRenovacaoFutura && (
                <Chip size="small" color="warning" label="Renovação futura · Descontada" sx={{ height: 20 }} />
              )}
              {item.ehInativo && (
                <Chip size="small" color="error" label="Inativo" sx={{ height: 20 }} />
              )}
            </Stack>
            <Typography variant="caption" color="text.secondary">
              Contrato #{item.contrato} · {item.statusContrato || 'Ativo'} · {item.educador || 'Sem educador'}
            </Typography>
          </Box>
          <IconButton size="small" onClick={onClose}><CloseIcon /></IconButton>
        </Box>

        <Card variant="outlined">
          <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
              <Typography variant="body2" fontWeight={600} color="text.secondary">
                Conclusão em {monthName}/{year}
              </Typography>
              <Typography
                variant="h6"
                fontWeight={700}
                sx={{
                  fontFamily: '"IBM Plex Mono", monospace',
                  color: item.percentualPacote >= 100 ? '#10B981' : 'primary.main',
                }}>
                {exibidaPacote}/{prevista}{extras > 0 ? ` (+${extras})` : ''} · {item.percentualPacote}%
              </Typography>
            </Box>

            <LinearProgress
              variant="determinate"
              value={Math.min(100, item.percentualPacote || 0)}
              sx={{
                height: 8,
                borderRadius: 4,
                mb: 1.5,
                '& .MuiLinearProgress-bar': {
                  bgcolor: item.percentualPacote >= 100 ? '#10B981' : 'primary.main',
                },
              }}
            />

            <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between" flexWrap="wrap">
              <Chip
                size="small"
                label={item.estimativaConclusaoAulas || '-'}
                sx={{
                  bgcolor: estStyle.bg,
                  color: estStyle.color,
                  border: `1px solid ${estStyle.color}44`,
                }}
              />
              <Typography variant="caption" color="text.secondary">
                {item.presencas}P · {item.faltas}F · {item.reposicoes}R ({item.porcentagemPresenca}%)
              </Typography>
            </Stack>
            {item.origemQtdAula && (
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                Fonte de apuração: <strong>{item.origemQtdAula}</strong>
              </Typography>
            )}
            {(item.deltaRetencao || 0) > 0 && (
              <Alert severity="warning" sx={{ mt: 1.25, py: 0.25 }}>
                Atenção: {item.presencas} presença(s) lançada(s), mas apenas {recebida} aula(s) concluída(s) no sistema acadêmico.
              </Alert>
            )}
          </CardContent>
        </Card>

        <Box>
          <Typography variant="caption" color="text.secondary">Agendamento fixo</Typography>
          <Typography variant="body2" fontWeight={600}>
            {item.diasAgendamento || 'Sem dias fixos'}
            {item.horasAgendamento ? ` · ${item.horasAgendamento.replace(/:00\b/g, '')}` : ''}
          </Typography>
        </Box>

        <Box>
          <Typography variant="caption" color="text.secondary">Formação e matérias</Typography>
          <Typography variant="body2" fontWeight={600}>{item.formacao}</Typography>
          {item.cursos && (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5, fontFamily: 'inherit', lineHeight: 1.45 }}>
              {item.cursos}
            </Typography>
          )}
        </Box>

        {rawPhone && (
          <Box>
            <Typography variant="caption" color="text.secondary">Contato</Typography>
            <Typography variant="body2" fontWeight={600}>{rawPhone}</Typography>
          </Box>
        )}

        {(waPhone || (canManage && exibidaPacote < prevista)) && (
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
            {waPhone && (
              <Button
                variant="outlined"
                color="success"
                size="small"
                fullWidth
                startIcon={<WhatsAppIcon />}
                component="a"
                href={buildWhatsAppUrl(waPhone, item.aluno)}
                target="_blank"
                rel="noopener noreferrer">
                Chamar no WhatsApp
              </Button>
            )}
            {canManage && exibidaPacote < prevista && (
              <Button
                variant="contained"
                size="small"
                fullWidth
                startIcon={<AddTaskIcon />}
                onClick={() => onCreateReposicao(item)}>
                Agendar reposição
              </Button>
            )}
          </Stack>
        )}

        <Divider />

        <Box>
          <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
            Histórico de aulas deste aluno no mês ({studentLessons.length})
          </Typography>
          {studentLessons.length === 0 ? (
            <Alert severity="info" sx={{ py: 0.5 }}>
              Nenhuma aula registrada neste período para esta formação.
            </Alert>
          ) : (
            <TableContainer sx={{ maxHeight: 280, border: 1, borderColor: 'divider', borderRadius: 1 }}>
              <Table size="small" stickyHeader>
                <TableHead>
                  <TableRow>
                    <TableCell>Matéria</TableCell>
                    <TableCell>#</TableCell>
                    <TableCell>Data</TableCell>
                    <TableCell>Tipo</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {studentLessons.map((lesson, idx) => (
                    <TableRow key={`${lesson.curso}-${lesson.aula}-${idx}`}>
                      <TableCell sx={{ maxWidth: 160 }}>
                        <Typography variant="caption" sx={{ fontFamily: 'inherit' }} noWrap display="block">
                          {lesson.curso}
                        </Typography>
                      </TableCell>
                      <TableCell>{lesson.aula}</TableCell>
                      <TableCell>{new Date(lesson.dataRegistro).toLocaleDateString('pt-BR')}</TableCell>
                      <TableCell>
                        <Chip
                          size="small"
                          variant="outlined"
                          color={lesson.tipoAula === 'Reposição' ? 'info' : 'default'}
                          label={lesson.tipoAula}
                          sx={{ height: 20 }}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Box>
      </Stack>
    </Drawer>
  );
}

export default function PacotesAula({ user, showToast }) {
  const theme = useTheme();
  const colors = getColors(theme.palette.mode);
  const canManage = canManageReposicoes(user?.role);

  const today = new Date();
  const [franchises, setFranchises] = useState([]);
  const [franchiseId, setFranchiseId] = useState('');
  const [month, setMonth] = useState(today.getMonth() + 1);
  const [year, setYear] = useState(today.getFullYear());
  const [snapshot, setSnapshot] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState('');

  // Filtros, abas, ordenação e paginação
  const [search, setSearch] = useState('');
  const [educatorFilter, setEducatorFilter] = useState('TODOS');
  const [viewTab, setViewTab] = useState('todos');
  const [orderBy, setOrderBy] = useState('aluno');
  const [orderDir, setOrderDir] = useState('asc');
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(25);

  // Detalhes do aluno, modal de reposição e ajuste de base fixa
  const [selectedItem, setSelectedItem] = useState(null);
  const [reposicaoTarget, setReposicaoTarget] = useState(null);
  const [baseModalOpen, setBaseModalOpen] = useState(false);
  const [baseInput, setBaseInput] = useState('');
  const [savingBase, setSavingBase] = useState(false);

  useEffect(() => {
    let active = true;
    api.getPacotesAulaFranquias()
      .then((items) => {
        if (!active) return;
        setFranchises(items || []);
        if (items?.length) setFranchiseId(String(items[0].codigoFranquia));
      })
      .catch((requestError) => {
        if (active) setError(getErrorMessage(requestError, 'Não foi possível carregar as franquias.'));
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!refreshing) {
      setElapsedSec(0);
      return undefined;
    }
    const timer = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [refreshing]);

  const loadSnapshot = useCallback(async () => {
    if (!franchiseId) {
      setSnapshot(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const result = await api.getPacotesAula({ codigoFranquia: Number(franchiseId), mes: month, ano: year });
      setSnapshot(result);
    } catch (requestError) {
      setSnapshot(null);
      if (requestError?.response?.status !== 404) {
        setError(getErrorMessage(requestError, 'Não foi possível consultar a cópia local.'));
      }
    } finally {
      setLoading(false);
    }
  }, [franchiseId, month, year]);

  useEffect(() => {
    loadSnapshot();
  }, [loadSnapshot]);

  const handleRefresh = async () => {
    setRefreshing(true);
    setError('');
    try {
      const result = await api.atualizarPacotesAula({ codigoFranquia: Number(franchiseId), mes: month, ano: year });
      setSnapshot(result);
      showToast?.('Pacotes atualizados com sucesso a partir do MoveEdu.', 'success');
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Não foi possível atualizar os dados do MoveEdu. A cópia anterior foi mantida.'));
    } finally {
      setRefreshing(false);
    }
  };

  const handleOpenBaseModal = () => {
    const currentVal = snapshot?.baseMensalInfo?.qtdManualOverride ?? snapshot?.resumo?.totalBaseFixa ?? '';
    setBaseInput(currentVal ? String(currentVal) : '');
    setBaseModalOpen(true);
  };

  const handleSaveBaseMensal = async (overrideVal) => {
    if (!franchiseId) return;
    setSavingBase(true);
    try {
      const result = await api.atualizarBaseMensalPacotes({
        codigoFranquia: Number(franchiseId),
        mes: month,
        ano: year,
        qtdBaseFixa: overrideVal,
      });
      if (result?.snapshot) {
        setSnapshot(result.snapshot);
      } else {
        await loadSnapshot();
      }
      setBaseModalOpen(false);
      showToast?.('Base fixa mensal atualizada com sucesso!', 'success');
    } catch (requestError) {
      showToast?.(getErrorMessage(requestError, 'Não foi possível salvar a base fixa.'), 'error');
    } finally {
      setSavingBase(false);
    }
  };

  const baseItems = useMemo(() => {
    const all = snapshot?.pacotesCompilado || [];
    const term = search.trim().toLocaleLowerCase('pt-BR');
    return all.filter((item) => {
      if (educatorFilter !== 'TODOS' && item.educador !== educatorFilter) return false;
      if (term) {
        const matches = [item.aluno, item.educador, item.formacao, item.cursos, item.contrato, item.diasAgendamento]
          .some((val) => String(val ?? '').toLocaleLowerCase('pt-BR').includes(term));
        if (!matches) return false;
      }
      return true;
    });
  }, [snapshot, educatorFilter, search]);

  const tabCounts = useMemo(() => {
    let veteranos = 0;
    let atrasados = 0;
    let zerados = 0;
    let emDia = 0;
    let ingles = 0;
    let outrosDescontados = 0;
    let inativos = 0;
    let novos = 0;

    for (const item of baseItems) {
      const aulas = item.qtdAulaRealizada ?? 0;
      const isNew = item.alunoNovo === 'Sim';
      const isDiscounted = Boolean(item.ehDescontadoBase || item.ehIngles || item.ehRobotica || item.ehRenovacaoFutura);

      if (item.ehIngles) ingles += 1;
      if ((item.ehRobotica || item.ehRenovacaoFutura) && !item.ehIngles) outrosDescontados += 1;
      if (isNew) novos += 1;

      if (isNew || isDiscounted || item.foraDaBase) {
        continue;
      }

      veteranos += 1;
      if (item.ehInativo) {
        inativos += 1;
      } else if (item.emDiaPacote) {
        emDia += 1;
      } else {
        atrasados += 1;
        if (aulas === 0) zerados += 1;
      }
    }

    return {
      veteranos,
      todos: baseItems.length,
      atrasados,
      zerados,
      emDia,
      ingles,
      outrosDescontados,
      inativos,
      novos,
    };
  }, [baseItems]);

  const educatorsSummary = useMemo(() => {
    const map = new Map();
    const dbacadMap = snapshot?.resumo?.indicadoresEducadoresDBAcad || {};

    for (const item of snapshot?.pacotesCompilado || []) {
      const ed = item.educador || 'Sem educador';
      if (!map.has(ed)) {
        map.set(ed, {
          educador: ed,
          items: [],
          somaPresenca: 0,
          countPresenca: 0,
        });
      }
      const acc = map.get(ed);
      acc.items.push(item);

      const isDiscounted = Boolean(item.ehDescontadoBase || item.ehIngles || item.ehRobotica || item.ehRenovacaoFutura);
      if (item.alunoNovo !== 'Sim' && !isDiscounted && !item.foraDaBase && !item.ehInativo) {
        acc.somaPresenca += Number(item.porcentagemPresenca || 0);
        acc.countPresenca += 1;
      }
    }

    return Array.from(map.values())
      .map((ed) => {
        let baseFormacoes = 0;
        let emDia = 0;
        let descontados = 0;
        let novosCount = 0;
        let atrasados = 0;
        let inativos = 0;

        for (const item of ed.items) {
          const isDiscounted = Boolean(item.ehDescontadoBase || item.ehIngles || item.ehRobotica || item.ehRenovacaoFutura);
          if (isDiscounted) {
            descontados += 1;
            continue;
          }
          if (item.alunoNovo === 'Sim') {
            novosCount += 1;
            continue;
          }

          baseFormacoes += 1;
          if (item.ehInativo) {
            inativos += 1;
          } else if (item.emDiaPacote) {
            emDia += 1;
          } else {
            atrasados += 1;
          }
        }

        const pctOficial = baseFormacoes > 0
          ? Math.round(((emDia / baseFormacoes) * 100 + Number.EPSILON) * 100) / 100
          : 0;
        const dbacad = dbacadMap[ed.educador] || null;

        return {
          educador: ed.educador,
          totalBase: baseFormacoes,
          emDia,
          descontados,
          atrasados,
          inativos,
          novos: novosCount,
          mediaPacote: pctOficial,
          mediaPresenca: ed.countPresenca ? Math.round((ed.somaPresenca / ed.countPresenca) * 100) / 100 : 0,
          dbacad8Mais: dbacad ? dbacad.totalOitoOuMais : null,
        };
      })
      .filter((ed) => ed.totalBase > 0 || ed.novos > 0 || ed.descontados > 0)
      .sort((a, b) => b.totalBase - a.totalBase || b.mediaPacote - a.mediaPacote);
  }, [snapshot]);

  const rows = useMemo(() => {
    const filtered = baseItems.filter((item) => {
      const aulas = item.qtdAulaRealizada ?? 0;
      const isNew = item.alunoNovo === 'Sim';
      const isDiscounted = Boolean(item.ehDescontadoBase || item.ehIngles || item.ehRobotica || item.ehRenovacaoFutura);
      const outOfBase = Boolean(isNew || isDiscounted || item.foraDaBase);

      if (viewTab === 'todos') return !outOfBase;
      if (viewTab === 'atrasados') return !outOfBase && !item.ehInativo && !item.emDiaPacote;
      if (viewTab === 'zerados') return !outOfBase && !item.ehInativo && aulas === 0;
      if (viewTab === 'em_dia') return !outOfBase && Boolean(item.emDiaPacote);
      if (viewTab === 'ingles') return Boolean(item.ehIngles);
      if (viewTab === 'outros_descontados') return Boolean((item.ehRobotica || item.ehRenovacaoFutura) && !item.ehIngles);
      if (viewTab === 'inativos') return !outOfBase && Boolean(item.ehInativo);
      if (viewTab === 'novos') return isNew;
      if (viewTab === 'todos_geral') return true;
      return true;
    });

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      if (orderBy === 'pacote') {
        cmp = (a.percentualPacote || 0) - (b.percentualPacote || 0);
      } else if (orderBy === 'presenca') {
        cmp = (a.porcentagemPresenca || 0) - (b.porcentagemPresenca || 0);
      } else if (orderBy === 'educador') {
        cmp = String(a.educador || '').localeCompare(String(b.educador || ''), 'pt-BR');
      } else if (orderBy === 'estimativa') {
        cmp = String(a.estimativaConclusaoAulas || '').localeCompare(String(b.estimativaConclusaoAulas || ''), 'pt-BR');
      } else {
        cmp = String(a.aluno || '').localeCompare(String(b.aluno || ''), 'pt-BR');
      }
      return orderDir === 'asc' ? cmp : -cmp;
    });
  }, [baseItems, viewTab, orderBy, orderDir]);

  // Métricas oficiais sobre a Base Fixa da abertura do mês (apenas aulas concluídas no pacote; meta oficial de 90%)
  const kpis = useMemo(() => {
    if (educatorFilter === 'TODOS' && !search.trim() && snapshot?.resumo) {
      const r = snapshot.resumo;
      const baseFixa = r.totalBaseFixa ?? r.totalContratosDistintos ?? 0;
      const emDia = r.totalEmDiaNaBase ?? r.totalDentroOuAcimaEstimado ?? 0;
      const mediaPacote = r.percentualPacoteOficial ?? r.mediaPercentualPacote ?? 0;
      const mediaPresenca = r.mediaPercentualPresenca ?? 0;
      const metaMinima90 = r.metaMinimaFormacoes90 ?? Math.ceil(baseFixa * 0.9);
      const faltamMeta90 = r.faltamParaMeta90 ?? Math.max(0, metaMinima90 - emDia);
      const diffPresencaPacote = r.diferencaPresencaPacote ?? Math.round((mediaPresenca - mediaPacote) * 100) / 100;
      return {
        isFiltered: false,
        baseFixa,
        baseTravada: Boolean(r.baseTravada || snapshot?.baseMensalInfo?.travada),
        veteranos: r.totalContratosVeteranos ?? baseFixa,
        novos: r.totalAlunosNovos ?? 0,
        descontados: r.totalDescontadosVeteranos ?? 0,
        inglesDescontados: r.totalInglesDescontados ?? 0,
        roboticaDescontados: r.totalRoboticaDescontados ?? 0,
        renovacaoFuturaDescontados: r.totalRenovacaoFuturaDescontados ?? 0,
        mediaPacote,
        emDia,
        dinamicaEmDia: r.totalDinamicaVeteranosEmDia ?? emDia,
        metaMinima90,
        faltamMeta90,
        diffPresencaPacote,
        aguardandoMarcoDBAcad: Boolean(r.aguardandoMarcoDBAcad),
        abaixo: r.totalVeteranosAtrasados ?? ((r.totalAbaixoOuMuitoAbaixo ?? 0) + (r.totalInativosVeteranos ?? 0)),
        abaixoAtivos: r.totalVeteranosAtrasadosAtivos ?? r.totalAbaixoOuMuitoAbaixo ?? 0,
        inativos: r.totalInativosVeteranos ?? 0,
        mediaPresenca,
      };
    }

    let vetBase = 0;
    let novosCnt = 0;
    let descontadosCnt = 0;
    let ingDescCnt = 0;
    let robDescCnt = 0;
    let renDescCnt = 0;
    let dinEmDia = 0;
    let inatVet = 0;
    let atrAtivos = 0;

    for (const it of baseItems) {
      const isDiscounted = Boolean(it.ehDescontadoBase || it.ehIngles || it.ehRobotica || it.ehRenovacaoFutura);
      if (isDiscounted) {
        descontadosCnt += 1;
        if (it.ehRenovacaoFutura) renDescCnt += 1;
        else if (it.ehIngles) ingDescCnt += 1;
        else if (it.ehRobotica) robDescCnt += 1;
        continue;
      }
      if (it.alunoNovo === 'Sim') {
        novosCnt += 1;
        continue;
      }
      vetBase += 1;
      if (it.ehInativo) {
        inatVet += 1;
      } else if (it.emDiaPacote) {
        dinEmDia += 1;
      } else {
        atrAtivos += 1;
      }
    }

    const pct = vetBase > 0 ? Math.round(((dinEmDia / vetBase) * 100 + Number.EPSILON) * 100) / 100 : 0;
    const ativosVet = baseItems.filter(
      (it) =>
        it.alunoNovo !== 'Sim' &&
        !it.ehInativo &&
        !(it.ehDescontadoBase || it.ehIngles || it.ehRobotica || it.ehRenovacaoFutura || it.foraDaBase)
    );
    const mediaPresenca = ativosVet.length
      ? Math.round((ativosVet.reduce((s, it) => s + (it.porcentagemPresenca || 0), 0) / ativosVet.length) * 100) / 100
      : 0;
    const metaMinima90 = Math.ceil(vetBase * 0.9);
    const faltamMeta90 = Math.max(0, metaMinima90 - dinEmDia);
    const diffPresencaPacote = Math.round((mediaPresenca - pct) * 100) / 100;

    return {
      isFiltered: true,
      baseFixa: vetBase,
      baseTravada: false,
      veteranos: vetBase,
      novos: novosCnt,
      descontados: descontadosCnt,
      inglesDescontados: ingDescCnt,
      roboticaDescontados: robDescCnt,
      renovacaoFuturaDescontados: renDescCnt,
      mediaPacote: pct,
      emDia: dinEmDia,
      dinamicaEmDia: dinEmDia,
      metaMinima90,
      faltamMeta90,
      diffPresencaPacote,
      aguardandoMarcoDBAcad: false,
      abaixo: atrAtivos + inatVet,
      abaixoAtivos: atrAtivos,
      inativos: inatVet,
      mediaPresenca,
    };
  }, [educatorFilter, search, snapshot, baseItems]);

  useEffect(() => {
    setPage(0);
  }, [viewTab, educatorFilter, search, month, year, franchiseId]);

  const handleSort = (column) => {
    if (orderBy === column) {
      setOrderDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setOrderBy(column);
      setOrderDir(column === 'pacote' || column === 'presenca' ? 'desc' : 'asc');
    }
  };

  const handleOpenReposicao = (item) => {
    const prevista = item.qtdAulaPrevistaPacote || 8;
    const exibida = Math.min(prevista, item.qtdAulaRealizada ?? 0);
    const faltam = Math.max(0, prevista - exibida);
    setSelectedItem(null);
    setReposicaoTarget({
      nome: item.aluno,
      dia: inferDiaReposicao(item.diasAgendamento),
      categoria: (item.faltas || 0) > 0 ? 'FALTA' : 'COMPLEMENTAÇÃO',
      status: 'PENDENTE',
      horarioDetalhe: item.educador ? `Educador: ${item.educador}` : '',
      obs: `Pacote ${MONTHS[month - 1]}/${year} · Contrato #${item.contrato} · Atual: ${exibida}/${prevista} aulas (faltam ${faltam})`,
    });
  };

  const paginatedRows = useMemo(
    () => rows.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage),
    [rows, page, rowsPerPage]
  );

  const lastUpdated = snapshot?.ultimaSincronizacaoEm
    ? new Date(snapshot.ultimaSincronizacaoEm).toLocaleString('pt-BR')
    : null;

  return (
    <Stack spacing={2.25}>
      {/* Cabeçalho */}
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: { xs: 'flex-start', md: 'center' },
          gap: 2,
          flexWrap: 'wrap',
        }}>
        <Box>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <Typography variant="h5" fontWeight={700}>Pacotes de Aula</Typography>
            {snapshot && (
              <>
                <Chip
                  size="small"
                  color="primary"
                  variant="outlined"
                  label={`Semana ${snapshot.numeroSemanaConsiderada || 4} · Esperado: ${snapshot.qtdAulaDisponivelPadrao || 8} aulas`}
                />
                <Chip
                  size="small"
                  color={kpis.baseTravada ? 'success' : 'info'}
                  variant="outlined"
                  icon={kpis.baseTravada ? <LockIcon sx={{ fontSize: '14px !important' }} /> : undefined}
                  label={`Base fixa: ${snapshot.resumo?.totalBaseFixa ?? kpis.baseFixa} contratos`}
                />
                {snapshot.origemContagemAulas === 'Evolução DBAcad (API)' && (
                  <Chip
                    size="small"
                    color="success"
                    variant="outlined"
                    label="Aulas reais · DBAcad API"
                  />
                )}
              </>
            )}
          </Stack>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
            Cálculo oficial sobre a base fixa da abertura do mês (Ativos + Inativos na abertura; Matrículas do mês excluídas; Inglês, Robótica e Renovação futura descontados).
          </Typography>
        </Box>

        {user?.role === 'admin' && (
          <Button
            variant="contained"
            startIcon={refreshing ? <CircularProgress size={18} color="inherit" /> : <RefreshIcon />}
            disabled={!franchiseId || refreshing || loading}
            onClick={handleRefresh}>
            {refreshing ? `Sincronizando MoveEdu… (${elapsedSec}s)` : 'Atualizar dados'}
          </Button>
        )}
      </Box>

      {refreshing && <LinearProgress sx={{ borderRadius: 2 }} />}

      {/* Barra de Filtros */}
      <Card>
        <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} alignItems={{ md: 'center' }} flexWrap="wrap" useFlexGap>
            {franchises.length ? (
              <FormControl size="small" sx={{ minWidth: 230 }}>
                <InputLabel id="pacotes-franquia-label">Franquia</InputLabel>
                <Select
                  labelId="pacotes-franquia-label"
                  value={franchiseId}
                  label="Franquia"
                  onChange={(e) => setFranchiseId(e.target.value)}>
                  {franchises.map((item) => (
                    <MenuItem key={item.codigoFranquia} value={String(item.codigoFranquia)}>
                      {item.nomeFranquia} · {item.codigoFranquia}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            ) : (
              <TextField
                size="small"
                label="Código da franquia"
                type="number"
                value={franchiseId}
                onChange={(e) => setFranchiseId(e.target.value)}
                sx={{ width: 180 }}
              />
            )}

            <FormControl size="small" sx={{ minWidth: 145 }}>
              <InputLabel id="pacotes-mes-label">Mês</InputLabel>
              <Select
                labelId="pacotes-mes-label"
                value={month}
                label="Mês"
                onChange={(e) => setMonth(Number(e.target.value))}>
                {MONTHS.map((name, index) => (
                  <MenuItem key={name} value={index + 1}>{name}</MenuItem>
                ))}
              </Select>
            </FormControl>

            <TextField
              size="small"
              label="Ano"
              type="number"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              sx={{ width: 105 }}
            />

            <FormControl size="small" sx={{ minWidth: 205 }}>
              <InputLabel id="pacotes-educador-label">Educador</InputLabel>
              <Select
                labelId="pacotes-educador-label"
                value={educatorFilter}
                label="Educador"
                onChange={(e) => setEducatorFilter(e.target.value)}>
                <MenuItem value="TODOS">Todos os educadores</MenuItem>
                {(snapshot?.educadoresDisponiveis || []).map((ed) => (
                  <MenuItem key={ed} value={ed}>{ed}</MenuItem>
                ))}
              </Select>
            </FormControl>

            <TextField
              size="small"
              placeholder="Buscar aluno, contrato ou matéria…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              sx={{ flex: 1, minWidth: 220 }}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" color="action" />
                  </InputAdornment>
                ),
                endAdornment: search ? (
                  <InputAdornment position="end">
                    <IconButton size="small" onClick={() => setSearch('')}>
                      <CloseIcon fontSize="small" />
                    </IconButton>
                  </InputAdornment>
                ) : null,
              }}
            />
          </Stack>

          {lastUpdated && (
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1, mt: 1.5, pt: 1.25, borderTop: 1, borderColor: 'divider' }}>
              <Typography variant="caption" color="text.secondary">
                {snapshot?.nomeFranquia} · Sincronizado em {lastUpdated}
              </Typography>
              {educatorFilter !== 'TODOS' && (
                <Chip
                  size="small"
                  label={`Educador: ${educatorFilter}`}
                  onDelete={() => setEducatorFilter('TODOS')}
                  color="primary"
                  variant="outlined"
                />
              )}
            </Box>
          )}
        </CardContent>
      </Card>

      {error && <Alert severity="error">{error}</Alert>}
      {loading && <Box sx={{ py: 5, textAlign: 'center' }}><CircularProgress /></Box>}

      {!loading && !snapshot && !error && (
        <Card>
          <CardContent sx={{ py: 5, textAlign: 'center' }}>
            <SchoolIcon sx={{ fontSize: 44, color: 'primary.main', mb: 1 }} />
            <Typography variant="h6" fontWeight={700} gutterBottom>
              Sem cópia salva para {MONTHS[month - 1]} de {year}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 480, mx: 'auto', mb: 2 }}>
              Clique em <strong>Atualizar dados</strong> para buscar os contratos e aulas realizadas diretamente no MoveEdu.
            </Typography>
          </CardContent>
        </Card>
      )}

      {snapshot && !loading && (
        <>
          {kpis.aguardandoMarcoDBAcad && (
            <Alert severity="warning">
              <strong>Atenção:</strong> Presenças na escola não contam como aulas concluídas no pacote. Como este mês ainda não possuía o marco acumulado do DBAcad na abertura do dia 1º para esta franquia, a contagem real de aulas concluídas iniciará automaticamente a partir da virada do dia 1º.
            </Alert>
          )}

          {/* Cards Executivos */}
          <Grid container spacing={1.75}>
            <Grid item xs={12} sm={6} lg={3}>
              <StatCard
                icon={<GroupsIcon />}
                label={kpis.isFiltered ? 'Formações na base (filtro)' : 'Base fixa de compromisso'}
                value={kpis.baseFixa}
                color={colors.primaryLight}
                action={
                  !kpis.isFiltered && user?.role === 'admin' ? (
                    <Tooltip title="Ajustar base fixa do início do mês">
                      <IconButton size="small" onClick={handleOpenBaseModal}>
                        <EditIcon sx={{ fontSize: 16 }} />
                      </IconButton>
                    </Tooltip>
                  ) : null
                }
                sub={
                  kpis.isFiltered
                    ? `${kpis.novos} matrícula(s) no mês · ${kpis.descontados} descontado(s)`
                    : `Ativos + Inativos abertura · ${kpis.novos} novo(s) · ${kpis.descontados} descontado(s)`
                }
              />
            </Grid>
            <Grid item xs={12} sm={6} lg={3}>
              <StatCard
                icon={<TrendingUpIcon />}
                label="Entrega de pacotes (Meta 90%)"
                value={`${kpis.mediaPacote}%`}
                color={kpis.mediaPacote >= 90 ? colors.sim : colors.secondary}
                progress={kpis.mediaPacote}
                sub={
                  kpis.faltamMeta90 > 0
                    ? `${kpis.emDia}/${kpis.baseFixa} entregues · Meta 90%: ${kpis.metaMinima90} (faltam ${kpis.faltamMeta90})`
                    : `${kpis.emDia}/${kpis.baseFixa} entregues · Meta de 90% (${kpis.metaMinima90}) atingida!`
                }
              />
            </Grid>
            <Grid item xs={12} sm={6} lg={3}>
              <StatCard
                icon={<CheckCircleIcon />}
                label="Formações entregues vs Presença"
                value={kpis.emDia}
                color={colors.sim}
                sub={`Presença: ${kpis.mediaPresenca}% (Meta 90%) · Dif. Presença/Pacote: ${kpis.diffPresencaPacote > 0 ? '+' : ''}${kpis.diffPresencaPacote} p.p.`}
              />
            </Grid>
            <Grid item xs={12} sm={6} lg={3}>
              <StatCard
                icon={<WarningAmberIcon />}
                label="Atenção na base (veteranos)"
                value={kpis.abaixo}
                color={kpis.abaixo > 0 ? colors.pendente : colors.sim}
                sub={`${kpis.abaixoAtivos} atrasado(s) · ${kpis.inativos} inativo(s) na base`}
              />
            </Grid>
          </Grid>

          {/* Tabela Principal com Abas Operacionais */}
          <Card>
            <Box sx={{ borderBottom: 1, borderColor: 'divider', px: 1.5, pt: 0.5 }}>
              <Tabs
                value={viewTab}
                onChange={(_e, next) => setViewTab(next)}
                variant="scrollable"
                scrollButtons="auto">
                <Tab value="todos" label={`Base do mês (${tabCounts.veteranos})`} />
                <Tab value="atrasados" label={`Abaixo do ritmo (${tabCounts.atrasados})`} />
                <Tab value="zerados" label={`Sem aula no mês (${tabCounts.zerados})`} />
                <Tab value="em_dia" label={`Em dia (${tabCounts.emDia})`} />
                <Tab value="ingles" label={`Inglês · descontado (${tabCounts.ingles})`} />
                {tabCounts.outrosDescontados > 0 && (
                  <Tab value="outros_descontados" label={`Robótica / Renov. futura (${tabCounts.outrosDescontados})`} />
                )}
                <Tab value="inativos" label={`Inativos na base (${tabCounts.inativos})`} />
                <Tab value="novos" label={`Matrículas no mês (${tabCounts.novos})`} />
                <Tab value="todos_geral" label={`Todos geral (${tabCounts.todos})`} />
                <Tab value="educadores" label={`Por educador (${educatorsSummary.length})`} />
              </Tabs>
            </Box>

            {viewTab === 'novos' && (
              <Alert severity="info" sx={{ m: 1.5, mb: 0 }}>
                Matrículas realizadas durante {MONTHS[month - 1]}/{year} são <strong>excluídas da base de abertura</strong> e não entram na porcentagem mensal do pacote.
              </Alert>
            )}

            {(viewTab === 'ingles' || viewTab === 'outros_descontados') && (
              <Alert severity="info" sx={{ m: 1.5, mb: 0 }}>
                Formações de <strong>Inglês</strong>, <strong>Robótica</strong> e <strong>Renovação futura</strong> são <strong>descontadas</strong> da base de abertura do mês (não entram na Base Fixa nem somam nos contratos em dia). Em contratos combo, apenas a formação descontada é ignorada.
              </Alert>
            )}

            {viewTab === 'educadores' ? (
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Educador</TableCell>
                      <TableCell align="right">Base elegível</TableCell>
                      <TableCell sx={{ minWidth: 210 }}>% Pacote (base)</TableCell>
                      <TableCell align="right">Em dia na base</TableCell>
                      <TableCell align="right">DBAcad (8+ aulas)</TableCell>
                      <TableCell align="right">Atrasados</TableCell>
                      <TableCell align="right">Novos / Desc.</TableCell>
                      <TableCell align="right">Presença média</TableCell>
                      <TableCell align="right">Ação</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {educatorsSummary.map((ed) => (
                      <TableRow key={ed.educador} hover>
                        <TableCell>
                          <Typography variant="body2" fontWeight={700}>{ed.educador}</Typography>
                        </TableCell>
                        <TableCell align="right">
                          <Typography variant="body2" fontWeight={600}>{ed.totalBase}</Typography>
                        </TableCell>
                        <TableCell>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <Box sx={{ flex: 1 }}>
                              <LinearProgress
                                variant="determinate"
                                value={Math.min(100, ed.mediaPacote)}
                                sx={{
                                  height: 7,
                                  borderRadius: 4,
                                  '& .MuiLinearProgress-bar': {
                                    bgcolor: ed.mediaPacote >= 90 ? '#10B981' : '#38BDF8',
                                  },
                                }}
                              />
                            </Box>
                            <Typography variant="body2" fontWeight={700} sx={{ minWidth: 54, fontFamily: '"IBM Plex Mono", monospace' }}>
                              {ed.mediaPacote}%
                            </Typography>
                          </Box>
                        </TableCell>
                        <TableCell align="right">
                          <Chip
                            size="small"
                            color="success"
                            variant="outlined"
                            label={ed.emDia}
                          />
                        </TableCell>
                        <TableCell align="right">
                          {ed.dbacad8Mais !== null ? (
                            <Chip size="small" color="info" variant="outlined" label={ed.dbacad8Mais} />
                          ) : (
                            <Typography variant="caption" color="text.secondary">—</Typography>
                          )}
                        </TableCell>
                        <TableCell align="right">
                          <Chip
                            size="small"
                            color={ed.atrasados + ed.inativos > 0 ? 'warning' : 'default'}
                            variant="outlined"
                            label={ed.inativos > 0 ? `${ed.atrasados} (+${ed.inativos} inat)` : ed.atrasados}
                          />
                        </TableCell>
                        <TableCell align="right">
                          <Chip
                            size="small"
                            variant="outlined"
                            label={ed.descontados > 0 ? `${ed.novos} nov · ${ed.descontados} desc` : ed.novos}
                          />
                        </TableCell>
                        <TableCell align="right">{ed.mediaPresenca}%</TableCell>
                        <TableCell align="right">
                          <Button
                            size="small"
                            endIcon={<ChevronRightIcon fontSize="small" />}
                            onClick={() => {
                              setEducatorFilter(ed.educador);
                              setViewTab('todos');
                            }}>
                            Ver alunos
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            ) : (
              <>
                <TableContainer sx={{ maxHeight: 620 }}>
                  <Table stickyHeader size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>
                          <TableSortLabel
                            active={orderBy === 'aluno'}
                            direction={orderBy === 'aluno' ? orderDir : 'asc'}
                            onClick={() => handleSort('aluno')}>
                            Aluno
                          </TableSortLabel>
                        </TableCell>
                        <TableCell>
                          <TableSortLabel
                            active={orderBy === 'educador'}
                            direction={orderBy === 'educador' ? orderDir : 'asc'}
                            onClick={() => handleSort('educador')}>
                            Educador
                          </TableSortLabel>
                        </TableCell>
                        <TableCell>Formação / Agendamento</TableCell>
                        <TableCell sx={{ minWidth: 185 }}>
                          <TableSortLabel
                            active={orderBy === 'pacote'}
                            direction={orderBy === 'pacote' ? orderDir : 'asc'}
                            onClick={() => handleSort('pacote')}>
                            Progresso do Pacote
                          </TableSortLabel>
                        </TableCell>
                        <TableCell>
                          <TableSortLabel
                            active={orderBy === 'presenca'}
                            direction={orderBy === 'presenca' ? orderDir : 'asc'}
                            onClick={() => handleSort('presenca')}>
                            Frequência
                          </TableSortLabel>
                        </TableCell>
                        <TableCell>
                          <TableSortLabel
                            active={orderBy === 'estimativa'}
                            direction={orderBy === 'estimativa' ? orderDir : 'asc'}
                            onClick={() => handleSort('estimativa')}>
                            Estimativa
                          </TableSortLabel>
                        </TableCell>
                        <TableCell align="right">Ações</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {paginatedRows.map((item) => {
                        const prevista = item.qtdAulaPrevistaPacote || 8;
                        const recebida = item.qtdAulaRealizadaRecebida ?? item.qtdAulaRealizada ?? 0;
                        const exibidaPacote = Math.min(prevista, item.qtdAulaRealizada ?? 0);
                        const extras = item.qtdAulaExtra ?? Math.max(0, recebida - prevista);
                        const estStyle = getEstimativaStyle(item.estimativaConclusaoAulas);
                        const rawPhone = item.telefoneAluno || item.telefoneResponsavel || '';
                        const waPhone = cleanPhoneForWhatsApp(rawPhone);
                        const barColor =
                          item.percentualPacote >= 100
                            ? '#10B981'
                            : exibidaPacote >= (snapshot?.qtdAulaDisponivelPadrao || prevista)
                              ? '#38BDF8'
                              : '#F59E0B';
                        const auditTooltip = `Recebido da MoveEdu: ${recebida} · Meta: ${prevista} · No pacote: ${exibidaPacote}${extras > 0 ? ` · Extras: +${extras}` : ''}`;

                        return (
                          <TableRow
                            key={`${item.contratoCurso}-${item.contrato}`}
                            hover
                            onClick={() => setSelectedItem(item)}
                            sx={{ cursor: 'pointer' }}>
                            <TableCell sx={{ maxWidth: 245 }}>
                              <Stack direction="row" spacing={0.5} alignItems="center" flexWrap="wrap" useFlexGap>
                                <Typography variant="body2" fontWeight={700} noWrap>
                                  {item.aluno}
                                </Typography>
                                {item.alunoNovo === 'Sim' && (
                                  <Chip size="small" color="secondary" variant="outlined" label="Novo" sx={{ height: 18, fontSize: '0.62rem' }} />
                                )}
                                {item.ehIngles && (
                                  <Chip size="small" color="info" variant="outlined" label="Inglês" sx={{ height: 18, fontSize: '0.62rem' }} />
                                )}
                                {item.ehRobotica && (
                                  <Chip size="small" color="info" variant="outlined" label="Robótica" sx={{ height: 18, fontSize: '0.62rem' }} />
                                )}
                                {item.ehRenovacaoFutura && (
                                  <Chip size="small" color="warning" variant="outlined" label="Renov. futura" sx={{ height: 18, fontSize: '0.62rem' }} />
                                )}
                                {item.ehInativo && (
                                  <Chip size="small" color="error" variant="outlined" label="Inativo" sx={{ height: 18, fontSize: '0.62rem' }} />
                                )}
                              </Stack>
                              <Typography variant="caption" color="text.secondary">
                                Contrato {item.contrato}
                              </Typography>
                            </TableCell>

                            <TableCell sx={{ maxWidth: 180 }}>
                              <Typography variant="body2" noWrap>
                                {item.educador}
                              </Typography>
                            </TableCell>

                            <TableCell sx={{ maxWidth: 250 }}>
                              <Tooltip title={item.cursos || item.formacao || ''} arrow placement="top-start">
                                <Typography variant="body2" noWrap>
                                  {item.formacao}
                                </Typography>
                              </Tooltip>
                              <Typography variant="caption" color="text.secondary" noWrap display="block">
                                {item.diasAgendamento
                                  ? `${item.diasAgendamento}${item.horasAgendamento ? ` · ${item.horasAgendamento.replace(/:00\b/g, '')}` : ''}`
                                  : 'Sem agendamento fixo'}
                              </Typography>
                            </TableCell>

                            <TableCell>
                              <Tooltip title={auditTooltip} arrow>
                                <Box>
                                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                    <Box sx={{ flex: 1, minWidth: 64 }}>
                                      <LinearProgress
                                        variant="determinate"
                                        value={Math.min(100, item.percentualPacote || 0)}
                                        sx={{
                                          height: 6,
                                          borderRadius: 3,
                                          '& .MuiLinearProgress-bar': { bgcolor: barColor, borderRadius: 3 },
                                        }}
                                      />
                                    </Box>
                                    <Typography
                                      variant="body2"
                                      fontWeight={700}
                                      sx={{ fontFamily: '"IBM Plex Mono", monospace', whiteSpace: 'nowrap' }}>
                                      {exibidaPacote}/{prevista}
                                    </Typography>
                                    <Chip
                                      size="small"
                                      label={`${item.percentualPacote}%`}
                                      color={item.percentualPacote >= 100 ? 'success' : 'default'}
                                      variant="outlined"
                                      sx={{ height: 20 }}
                                    />
                                  </Box>
                                  {(item.ehDescontadoBase || item.ehIngles || item.ehRobotica || item.ehRenovacaoFutura) && (
                                    <Typography variant="caption" color="text.secondary" display="block">
                                      Descontado da base ({item.motivoDescontoBase || (item.ehRenovacaoFutura ? 'Renovação futura' : item.ehRobotica ? 'Robótica' : 'Inglês')})
                                    </Typography>
                                  )}
                                  {extras > 0 && !(item.ehDescontadoBase || item.ehIngles || item.ehRobotica || item.ehRenovacaoFutura) && (
                                    <Typography variant="caption" color="success.main" display="block">
                                      +{extras} aula(s) extra
                                    </Typography>
                                  )}
                                  {(item.deltaRetencao || 0) > 0 && (
                                    <Typography variant="caption" color="warning.main" display="block">
                                      {item.presencas} presenças vs {recebida} concluídas
                                    </Typography>
                                  )}
                                </Box>
                              </Tooltip>
                            </TableCell>

                            <TableCell sx={{ whiteSpace: 'nowrap' }}>
                              <Typography variant="body2">
                                {item.presencas}P /{' '}
                                <Box
                                  component="span"
                                  sx={{
                                    color: item.faltas > 0 ? 'error.main' : 'inherit',
                                    fontWeight: item.faltas > 0 ? 700 : 400,
                                  }}>
                                  {item.faltas}F
                                </Box>
                                {item.reposicoes > 0 ? ` / ${item.reposicoes}R` : ''}
                              </Typography>
                              <Typography variant="caption" color="text.secondary">
                                {item.porcentagemPresenca}% presença
                              </Typography>
                            </TableCell>

                            <TableCell>
                              <Chip
                                size="small"
                                label={item.estimativaConclusaoAulas || '-'}
                                sx={{
                                  bgcolor: estStyle.bg,
                                  color: estStyle.color,
                                  border: `1px solid ${estStyle.color}44`,
                                  height: 22,
                                }}
                              />
                            </TableCell>

                            <TableCell align="right" onClick={(e) => e.stopPropagation()} sx={{ whiteSpace: 'nowrap' }}>
                              <Box
                                sx={{
                                  display: 'inline-grid',
                                  gridTemplateColumns: canManage ? 'repeat(3, 32px)' : 'repeat(2, 32px)',
                                  gap: 0.75,
                                  alignItems: 'center',
                                  justifyItems: 'center',
                                }}>
                                <Tooltip
                                  title={
                                    waPhone
                                      ? `Chamar no WhatsApp (${rawPhone})`
                                      : 'Telefone pendente — clique em "Atualizar dados" para sincronizar do MoveEdu'
                                  }>
                                  <span>
                                    <IconButton
                                      size="small"
                                      color="success"
                                      disabled={!waPhone}
                                      component={waPhone ? 'a' : 'button'}
                                      href={waPhone ? buildWhatsAppUrl(waPhone, item.aluno) : undefined}
                                      target={waPhone ? '_blank' : undefined}
                                      rel={waPhone ? 'noopener noreferrer' : undefined}
                                      sx={{
                                        width: 30,
                                        height: 30,
                                        bgcolor: waPhone ? 'rgba(34, 197, 94, 0.12)' : 'transparent',
                                        '&:hover': { bgcolor: waPhone ? 'rgba(34, 197, 94, 0.24)' : 'transparent' },
                                      }}>
                                      <WhatsAppIcon sx={{ fontSize: 18 }} />
                                    </IconButton>
                                  </span>
                                </Tooltip>

                                {canManage && (
                                  <Tooltip
                                    title={
                                      exibidaPacote < prevista
                                        ? 'Agendar reposição'
                                        : 'Pacote concluído (100%)'
                                    }>
                                    <span>
                                      <IconButton
                                        size="small"
                                        color="primary"
                                        disabled={exibidaPacote >= prevista}
                                        onClick={() => handleOpenReposicao(item)}
                                        sx={{
                                          width: 30,
                                          height: 30,
                                          bgcolor: exibidaPacote < prevista ? 'rgba(56, 189, 248, 0.12)' : 'transparent',
                                          '&:hover': {
                                            bgcolor: exibidaPacote < prevista ? 'rgba(56, 189, 248, 0.24)' : 'transparent',
                                          },
                                        }}>
                                        <EventRepeatIcon sx={{ fontSize: 18 }} />
                                      </IconButton>
                                    </span>
                                  </Tooltip>
                                )}

                                <Tooltip title="Ver detalhes e histórico do aluno">
                                  <IconButton
                                    size="small"
                                    onClick={() => setSelectedItem(item)}
                                    sx={{ width: 30, height: 30 }}>
                                    <ChevronRightIcon sx={{ fontSize: 18 }} />
                                  </IconButton>
                                </Tooltip>
                              </Box>
                            </TableCell>
                          </TableRow>
                        );
                      })}

                      {!paginatedRows.length && (
                        <TableRow>
                          <TableCell colSpan={7} align="center" sx={{ py: 4 }}>
                            <Typography variant="body2" color="text.secondary">
                              Nenhum aluno encontrado para os filtros selecionados.
                            </Typography>
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </TableContainer>

                <TablePagination
                  component="div"
                  count={rows.length}
                  page={page}
                  onPageChange={(_e, nextPage) => setPage(nextPage)}
                  rowsPerPage={rowsPerPage}
                  onRowsPerPageChange={(e) => {
                    setRowsPerPage(parseInt(e.target.value, 10));
                    setPage(0);
                  }}
                  rowsPerPageOptions={[15, 25, 50, 100]}
                  labelRowsPerPage="Linhas por página:"
                  labelDisplayedRows={({ from, to, count }) => `${from}–${to} de ${count}`}
                />
              </>
            )}
          </Card>
        </>
      )}

      {/* Gaveta lateral com o histórico individual sob demanda (sem renderizar milhares de linhas na tela) */}
      <StudentPackageDrawer
        item={selectedItem}
        detailedLessons={snapshot?.pacotesDetalhado}
        monthName={MONTHS[month - 1]}
        year={year}
        canManage={canManage}
        onClose={() => setSelectedItem(null)}
        onCreateReposicao={handleOpenReposicao}
      />

      <NewReposicaoDialog
        open={Boolean(reposicaoTarget)}
        initialData={reposicaoTarget}
        onClose={() => setReposicaoTarget(null)}
        onCreated={() => {
          setReposicaoTarget(null);
          showToast?.('Reposição criada com sucesso!', 'success');
        }}
      />

      <Dialog open={baseModalOpen} onClose={() => !savingBase && setBaseModalOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Base fixa do mês ({MONTHS[month - 1]}/{year})</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Typography variant="body2" color="text.secondary">
              A base fixa corresponde aos contratos <strong>Ativos + Inativos</strong> na abertura do mês, excluindo matrículas realizadas durante o mês e descontando <strong>Inglês</strong>, <strong>Robótica</strong> e <strong>Renovação futura</strong>.
            </Typography>
            {snapshot?.baseMensalInfo?.totalBaseCalculada > 0 && (
              <Alert severity="info" sx={{ py: 0.5 }}>
                Contratos veteranos detectados na API: <strong>{snapshot.baseMensalInfo.totalBaseCalculada}</strong>
              </Alert>
            )}
            <TextField
              label="Quantidade da base fixa do início do mês"
              type="number"
              size="small"
              fullWidth
              value={baseInput}
              onChange={(e) => setBaseInput(e.target.value)}
              helperText="Ex.: 301. Deixe vazio ou clique em 'Usar automático' para usar a contagem automática."
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button disabled={savingBase} onClick={() => setBaseModalOpen(false)}>
            Cancelar
          </Button>
          <Button
            disabled={savingBase}
            color="inherit"
            onClick={() => handleSaveBaseMensal(null)}>
            Usar automático
          </Button>
          <Button
            variant="contained"
            disabled={savingBase || !baseInput}
            onClick={() => handleSaveBaseMensal(Number(baseInput))}>
            {savingBase ? 'Salvando…' : 'Salvar base fixa'}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
