import React, { useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Divider,
  LinearProgress,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  Typography,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import HourglassEmptyIcon from '@mui/icons-material/HourglassEmpty';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import DescriptionIcon from '@mui/icons-material/Description';
import FiberManualRecordIcon from '@mui/icons-material/FiberManualRecord';
import GroupsIcon from '@mui/icons-material/Groups';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import AutoStoriesIcon from '@mui/icons-material/AutoStories';
import EventBusyIcon from '@mui/icons-material/EventBusy';
import LockIcon from '@mui/icons-material/Lock';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import SyncIcon from '@mui/icons-material/Sync';
import { getColors } from '../theme/theme';
import { normalizeDiaLabel } from '../services/api';

const MONTHS = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

function StatCard({ icon, label, value, color, sub, progress = null, onClick = null }) {
  return (
    <Card
      onClick={onClick || undefined}
      sx={{
        height: '100%',
        cursor: onClick ? 'pointer' : 'default',
        transition: 'transform 0.15s ease, border-color 0.15s ease',
        ...(onClick
          ? {
              '&:hover': {
                transform: 'translateY(-2px)',
                borderColor: color,
              },
            }
          : {}),
      }}>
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
          <Typography
            variant="h4"
            fontWeight={700}
            sx={{ color, fontFamily: '"IBM Plex Mono", monospace', lineHeight: 1.1 }}>
            {value}
          </Typography>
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

function BarSegment({ label, value, total, color, colors }) {
  const pct = total > 0 ? (value / total) * 100 : 0;
  return (
    <Box sx={{ mb: 1.5 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>
        <Typography variant="caption" color="text.secondary">{label}</Typography>
        <Typography variant="caption" color="text.primary" fontWeight={600} sx={{ fontFamily: '"IBM Plex Mono", monospace' }}>
          {value} <span style={{ color: colors.textMuted }}>({pct.toFixed(0)}%)</span>
        </Typography>
      </Box>
      <LinearProgress
        variant="determinate"
        value={pct}
        sx={{
          height: 6,
          borderRadius: 3,
          bgcolor: `${color}20`,
          '& .MuiLinearProgress-bar': { bgcolor: color, borderRadius: 3 },
        }}
      />
    </Box>
  );
}

const CAT_COLORS = {
  FALTA: '#F97316',
  COMPLEMENTAÇÃO: '#60A5FA',
  'TEM DOCUMENTO': '#34D399',
  AGUARDANDO: '#F59E0B',
  'AGUARDANDO DOC': '#FB923C',
  ESCALA: '#A78BFA',
  'NÃO CONTATAR': '#EF4444',
  GERAL: '#94A3B8',
};

const DIA_COLORS = {
  SÁBADO: '#A78BFA',
  SEGUNDA: '#60A5FA',
  TERÇA: '#34D399',
  QUARTA: '#F59E0B',
  QUINTA: '#FB923C',
  SEXTA: '#F472B6',
  EXTRA: '#94A3B8',
};

export default function Dashboard({ stats, activityFeed, onNavigate }) {
  const theme = useTheme();
  const COLORS = getColors(theme.palette.mode);
  const [activityPage, setActivityPage] = useState(0);
  const activityRowsPerPage = 6;

  const ACTIVITY_ICONS = {
    CREATE: { icon: <TrendingUpIcon />, color: COLORS.sim },
    UPDATE: { icon: <TaskAltIcon />, color: COLORS.secondary },
    DELETE: { icon: <DescriptionIcon />, color: '#EF4444' },
    FALTA_CREATE: { icon: <EventBusyIcon />, color: COLORS.pendente },
    FALTA_UPDATE: { icon: <TaskAltIcon />, color: COLORS.secondary },
    FALTA_DELETE: { icon: <DescriptionIcon />, color: '#EF4444' },
    FALTA_REPOSICAO_CREATE: { icon: <TrendingUpIcon />, color: COLORS.primaryLight },
    MOVEEDU_SYNC: { icon: <SyncIcon />, color: COLORS.sim },
    MOVEEDU_AUTO_DIA1: { icon: <LockIcon />, color: COLORS.sim },
    PACOTE_BASE_UPDATE: { icon: <GroupsIcon />, color: COLORS.primaryLight },
    AUDITORIA_IMPORT: { icon: <AutoStoriesIcon />, color: COLORS.secondary },
    NOTE_CREATE: { icon: <DescriptionIcon />, color: COLORS.primaryLight },
    NOTE_UPDATE: { icon: <TaskAltIcon />, color: COLORS.secondary },
    NOTE_DELETE: { icon: <DescriptionIcon />, color: '#EF4444' },
    LOGIN: { icon: <CheckCircleIcon />, color: COLORS.primaryLight },
    USER_CREATE: { icon: <CheckCircleIcon />, color: COLORS.secondary },
    USER_UPDATE: { icon: <TaskAltIcon />, color: COLORS.pendente },
    SYSTEM: { icon: <FiberManualRecordIcon />, color: COLORS.textMuted },
  };

  const recentActivity = useMemo(() => activityFeed || [], [activityFeed]);
  const paginatedActivity = recentActivity.slice(
    activityPage * activityRowsPerPage,
    activityPage * activityRowsPerPage + activityRowsPerPage
  );

  if (!stats) {
    return (
      <Box sx={{ p: 4 }}>
        <LinearProgress />
      </Box>
    );
  }

  const pac = stats.pacotesMes;
  const pacResumo = pac?.resumo;
  const faltasMes = stats.faltasResumo;
  const pacMonthLabel = pac ? `${MONTHS[(pac.mes || 1) - 1]}/${pac.ano}` : null;
  const pacLastSync = pac?.ultimaSincronizacaoEm
    ? new Date(pac.ultimaSincronizacaoEm).toLocaleString('pt-BR')
    : null;

  return (
    <Stack spacing={2.75} sx={{ width: '100%' }}>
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
            <Typography variant="h5" fontWeight={700} color="text.primary">
              Dashboard Executivo
            </Typography>
            {pac && (
              <>
                <Chip
                  size="small"
                  color="primary"
                  variant="outlined"
                  label={`${pac.nomeFranquia} · ${pacMonthLabel}`}
                />
                <Chip
                  size="small"
                  color={pacResumo?.baseTravada ? 'success' : 'info'}
                  variant="outlined"
                  icon={pacResumo?.baseTravada ? <LockIcon sx={{ fontSize: '14px !important' }} /> : undefined}
                  label={`Base fixa: ${pacResumo?.totalBaseFixa ?? 0} contratos`}
                />
              </>
            )}
          </Stack>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
            Meta oficial de pacotes de aula, desempenho por educador e operação diária de reposições e faltas.
          </Typography>
        </Box>

        {onNavigate && (
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            <Button
              size="small"
              variant="outlined"
              endIcon={<ArrowForwardIcon fontSize="small" />}
              onClick={() => onNavigate('tabela')}>
              Reposições
            </Button>
            <Button
              size="small"
              variant="contained"
              startIcon={<AutoStoriesIcon fontSize="small" />}
              onClick={() => onNavigate('pacotes-aula')}>
              Pacotes de Aula
            </Button>
          </Stack>
        )}
      </Box>

      {/* Seção 1: Meta Oficial de Pacotes de Aula (MoveEdu) */}
      {pac && pacResumo ? (
        <Stack spacing={2}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
            <Typography variant="subtitle1" fontWeight={700} color="text.primary">
              Meta Oficial de Pacotes — {pacMonthLabel}
            </Typography>
            {pacLastSync && (
              <Typography variant="caption" color="text.secondary">
                Semana {pac.numeroSemanaConsiderada} ({pac.qtdAulaDisponivelPadrao} aulas esperadas) · Sincronizado em {pacLastSync}
              </Typography>
            )}
          </Box>

          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: {
                xs: '1fr',
                sm: 'repeat(2, minmax(0, 1fr))',
                xl: 'repeat(4, minmax(0, 1fr))',
              },
              gap: { xs: 1.5, sm: 2 },
            }}>
            <StatCard
              icon={<TrendingUpIcon />}
              label="Entrega de pacotes (Meta 90%)"
              value={`${pacResumo.percentualPacoteOficial}%`}
              color={pacResumo.percentualPacoteOficial >= 90 ? COLORS.sim : COLORS.secondary}
              progress={pacResumo.percentualPacoteOficial}
              sub={
                (pacResumo.faltamParaMeta90 || 0) > 0
                  ? `${pacResumo.totalEmDiaNaBase}/${pacResumo.totalBaseFixa} entregues · Meta 90%: ${pacResumo.metaMinimaFormacoes90} (faltam ${pacResumo.faltamParaMeta90})`
                  : `${pacResumo.totalEmDiaNaBase}/${pacResumo.totalBaseFixa} entregues · Meta de 90% atingida!`
              }
              onClick={onNavigate ? () => onNavigate('pacotes-aula') : null}
            />
            <StatCard
              icon={<GroupsIcon />}
              label="Base fixa do início do mês"
              value={pacResumo.totalBaseFixa}
              color={COLORS.primaryLight}
              sub={`Ativos + Inativos na abertura · ${pacResumo.totalAlunosNovos} novo(s)${(pacResumo.totalDescontadosVeteranos || 0) > 0 ? ` · ${pacResumo.totalDescontadosVeteranos} descontado(s)` : ''}`}
              onClick={onNavigate ? () => onNavigate('pacotes-aula') : null}
            />
            <StatCard
              icon={<CheckCircleIcon />}
              label="Formações entregues vs Presença"
              value={pacResumo.totalEmDiaNaBase}
              color={COLORS.sim}
              sub={`Presença: ${pacResumo.mediaPercentualPresenca}% (Meta 90%) · Dif.: ${(pacResumo.diferencaPresencaPacote || 0) > 0 ? '+' : ''}${pacResumo.diferencaPresencaPacote ?? 0} p.p.`}
              onClick={onNavigate ? () => onNavigate('pacotes-aula') : null}
            />
            <StatCard
              icon={<WarningAmberIcon />}
              label="Atenção na base (veteranos)"
              value={pacResumo.totalVeteranosAtrasados}
              color={pacResumo.totalVeteranosAtrasados > 0 ? '#F59E0B' : COLORS.sim}
              sub={`${pacResumo.totalVeteranosAtrasadosAtivos} atrasado(s) · ${pacResumo.totalInativosVeteranos} inativo(s) na base`}
              onClick={onNavigate ? () => onNavigate('pacotes-aula') : null}
            />
          </Box>

          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', lg: '7fr 5fr' },
              gap: { xs: 1.5, sm: 2 },
              alignItems: 'stretch',
            }}>
            {/* Desempenho por Educador */}
            <Card sx={{ height: '100%' }}>
              <CardContent sx={{ p: 2.25 }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}>
                  <Box>
                    <Typography variant="subtitle2" fontWeight={700} color="text.primary">
                      Desempenho de Pacote por Educador
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      Contratos em dia sobre a carteira elegível da abertura do mês por educador (Inglês, Robótica e Renovação futura descontados)
                    </Typography>
                  </Box>
                </Box>

                <TableContainer>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Educador</TableCell>
                        <TableCell align="right">Base</TableCell>
                        <TableCell sx={{ minWidth: 155 }}>% Pacote</TableCell>
                        <TableCell align="right">Em dia</TableCell>
                        <TableCell align="right">DBAcad 8+</TableCell>
                        <TableCell align="right">Atrasados</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {(pac.porEducador || []).map((ed) => (
                        <TableRow key={ed.educador} hover>
                          <TableCell>
                            <Typography variant="body2" fontWeight={600} noWrap sx={{ maxWidth: 190 }}>
                              {ed.educador}
                            </Typography>
                          </TableCell>
                          <TableCell align="right">
                            <Typography variant="body2" fontWeight={600}>{ed.totalBase}</Typography>
                          </TableCell>
                          <TableCell>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                              <Box sx={{ flex: 1 }}>
                                <LinearProgress
                                  variant="determinate"
                                  value={Math.min(100, ed.percentualPacote)}
                                  sx={{
                                    height: 6,
                                    borderRadius: 3,
                                    '& .MuiLinearProgress-bar': {
                                      bgcolor: ed.percentualPacote >= 90 ? '#10B981' : '#38BDF8',
                                    },
                                  }}
                                />
                              </Box>
                              <Typography
                                variant="caption"
                                fontWeight={700}
                                sx={{ minWidth: 46, fontFamily: '"IBM Plex Mono", monospace' }}>
                                {ed.percentualPacote}%
                              </Typography>
                            </Box>
                          </TableCell>
                          <TableCell align="right">
                            <Chip
                              size="small"
                              color="success"
                              variant="outlined"
                              sx={{ height: 20, fontSize: '0.7rem' }}
                              label={ed.emDia}
                            />
                          </TableCell>
                          <TableCell align="right">
                            {ed.dbacad8Mais !== null ? (
                              <Chip
                                size="small"
                                color="info"
                                variant="outlined"
                                sx={{ height: 20, fontSize: '0.7rem' }}
                                label={ed.dbacad8Mais}
                              />
                            ) : (
                              <Typography variant="caption" color="text.secondary">—</Typography>
                            )}
                          </TableCell>
                          <TableCell align="right">
                            <Chip
                              size="small"
                              color={ed.atrasados + ed.inativos > 0 ? 'warning' : 'default'}
                              variant="outlined"
                              sx={{ height: 20, fontSize: '0.7rem' }}
                              label={ed.atrasados + ed.inativos}
                            />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              </CardContent>
            </Card>

            {/* Veteranos Prioritários para Acompanhamento */}
            <Card sx={{ height: '100%' }}>
              <CardContent sx={{ p: 2.25, display: 'flex', flexDirection: 'column', height: '100%' }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}>
                  <Box>
                    <Typography variant="subtitle2" fontWeight={700} color="text.primary">
                      Veteranos Atrasados no Pacote
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      Alunos ativos da base que precisam de reposição ou avanço de aula
                    </Typography>
                  </Box>
                  {onNavigate && (
                    <Button size="small" onClick={() => onNavigate('pacotes-aula')}>
                      Ver todos
                    </Button>
                  )}
                </Box>

                {(pac.alunosAtencaoTop || []).length === 0 ? (
                  <Alert severity="success" sx={{ mt: 1 }}>
                    Todos os veteranos ativos estão em dia no pacote!
                  </Alert>
                ) : (
                  <List dense disablePadding sx={{ flex: 1 }}>
                    {pac.alunosAtencaoTop.map((al, idx) => (
                      <React.Fragment key={al.contrato}>
                        <ListItem
                          disablePadding
                          sx={{
                            py: 0.75,
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 1,
                          }}>
                          <Box sx={{ minWidth: 0, flex: 1 }}>
                            <Typography variant="body2" fontWeight={600} noWrap>
                              {al.aluno}
                            </Typography>
                            <Typography variant="caption" color="text.secondary" noWrap display="block">
                              #{al.contrato} · {al.educador}
                              {al.deltaRetencao > 0 ? ` · ${al.presencas}P vs ${al.qtdAulaRealizada} concluídas` : ''}
                            </Typography>
                          </Box>
                          <Stack direction="row" spacing={0.75} alignItems="center">
                            {al.faltas > 0 && (
                              <Chip
                                size="small"
                                color="error"
                                variant="outlined"
                                label={`${al.faltas}F`}
                                sx={{ height: 20, fontSize: '0.68rem' }}
                              />
                            )}
                            <Chip
                              size="small"
                              color="warning"
                              variant="outlined"
                              label={`${al.qtdAulaRealizada}/${al.qtdAulaPrevistaPacote}`}
                              sx={{ height: 20, fontFamily: '"IBM Plex Mono", monospace', fontSize: '0.7rem' }}
                            />
                          </Stack>
                        </ListItem>
                        {idx < pac.alunosAtencaoTop.length - 1 && <Divider sx={{ borderColor: COLORS.border }} />}
                      </React.Fragment>
                    ))}
                  </List>
                )}
              </CardContent>
            </Card>
          </Box>
        </Stack>
      ) : (
        <Alert
          severity="info"
          action={
            onNavigate ? (
              <Button color="inherit" size="small" onClick={() => onNavigate('pacotes-aula')}>
                Sincronizar agora
              </Button>
            ) : null
          }>
          Nenhum snapshot de Pacotes de Aula encontrado para este período. Acesse <strong>Pacotes de Aula</strong> e clique em Atualizar dados para carregar os indicadores do MoveEdu.
        </Alert>
      )}

      {/* Seção 2: Operação de Reposições e Faltas */}
      <Stack spacing={2}>
        <Typography variant="subtitle1" fontWeight={700} color="text.primary">
          Operação de Reposições e Faltas
        </Typography>

        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: {
              xs: '1fr',
              sm: 'repeat(2, minmax(0, 1fr))',
              xl: 'repeat(4, minmax(0, 1fr))',
            },
            gap: { xs: 1.5, sm: 2 },
            width: '100%',
          }}>
          <StatCard
            icon={<TrendingUpIcon />}
            label="Total de reposições"
            value={stats.total}
            color={COLORS.primaryLight}
            sub={`${stats.confirmadas} confirmada(s) na agenda`}
            onClick={onNavigate ? () => onNavigate('tabela') : null}
          />
          <StatCard
            icon={<HourglassEmptyIcon />}
            label="Reposições pendentes"
            value={stats.pendentes}
            color="#F59E0B"
            sub="aguardando confirmação do aluno"
            onClick={onNavigate ? () => onNavigate('tabela') : null}
          />
          <StatCard
            icon={<TaskAltIcon />}
            label="Reposições concluídas"
            value={stats.concluidas}
            color="#60A5FA"
            sub="realizadas e lançadas"
            onClick={onNavigate ? () => onNavigate('agenda') : null}
          />
          <StatCard
            icon={<EventBusyIcon />}
            label="Faltas em aberto no mês"
            value={faltasMes?.abertas ?? 0}
            color={(faltasMes?.abertas ?? 0) > 0 ? '#EF4444' : COLORS.sim}
            sub={`${faltasMes?.totalMes ?? 0} falta(s) no mês · ${faltasMes?.reposicaoCriada ?? 0} c/ reposição`}
            onClick={onNavigate ? () => onNavigate('faltas') : null}
          />
        </Box>

        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: {
              xs: '1fr',
              lg: 'repeat(3, minmax(0, 1fr))',
            },
            gap: { xs: 1.5, sm: 2 },
            width: '100%',
            alignItems: 'start',
          }}>
          <Card sx={{ height: '100%' }}>
            <CardContent sx={{ p: 2.5 }}>
              <Typography variant="subtitle2" fontWeight={600} mb={2} color="text.primary">
                Reposições por Dia
              </Typography>
              {Object.keys(stats.porDia || {}).length === 0 ? (
                <Typography variant="caption" color="text.secondary">
                  Nenhuma reposição cadastrada.
                </Typography>
              ) : (
                Object.entries(stats.porDia || {}).map(([dia, count]) => (
                  <BarSegment
                    key={dia}
                    label={normalizeDiaLabel(dia)}
                    value={count}
                    total={stats.total}
                    color={DIA_COLORS[dia] || '#94A3B8'}
                    colors={COLORS}
                  />
                ))
              )}
            </CardContent>
          </Card>

          <Card sx={{ height: '100%' }}>
            <CardContent sx={{ p: 2.5 }}>
              <Typography variant="subtitle2" fontWeight={600} mb={2} color="text.primary">
                Reposições por Categoria
              </Typography>
              {Object.keys(stats.porCategoria || {}).length === 0 ? (
                <Typography variant="caption" color="text.secondary">
                  Nenhuma categoria registrada.
                </Typography>
              ) : (
                Object.entries(stats.porCategoria || {}).map(([cat, count]) => (
                  <BarSegment
                    key={cat}
                    label={cat}
                    value={count}
                    total={stats.total}
                    color={CAT_COLORS[cat] || '#94A3B8'}
                    colors={COLORS}
                  />
                ))
              )}
            </CardContent>
          </Card>

          <Card sx={{ height: '100%' }}>
            <CardContent sx={{ p: 2.5, pb: 1.5 }}>
              <Typography variant="subtitle2" fontWeight={600} mb={1.5} color="text.primary">
                Atividade Recente
              </Typography>

              <List dense disablePadding>
                {paginatedActivity.map((item, index) => {
                  const cfg = ACTIVITY_ICONS[item.type] || ACTIVITY_ICONS.SYSTEM;
                  const actorLabel = item.userName || (item.type === 'SYSTEM' ? 'Sistema' : 'Usuário');
                  return (
                    <React.Fragment key={item.id || index}>
                      <ListItem disablePadding sx={{ py: 0.5 }}>
                        <ListItemIcon sx={{ minWidth: 28 }}>
                          {React.cloneElement(cfg.icon, { sx: { fontSize: 14, color: cfg.color } })}
                        </ListItemIcon>
                        <ListItemText
                          primary={item.message}
                          secondary={`${actorLabel} • ${new Date(item.timestamp).toLocaleString('pt-BR')}`}
                          primaryTypographyProps={{ fontSize: '0.75rem', color: 'text.primary' }}
                          secondaryTypographyProps={{ fontSize: '0.65rem', fontFamily: '"IBM Plex Mono", monospace' }}
                        />
                      </ListItem>
                      {index < paginatedActivity.length - 1 && <Divider sx={{ borderColor: COLORS.border }} />}
                    </React.Fragment>
                  );
                })}

                {recentActivity.length === 0 && (
                  <Typography variant="caption" color="text.secondary">
                    Nenhuma atividade registrada ainda.
                  </Typography>
                )}
              </List>

              {recentActivity.length > activityRowsPerPage && (
                <TablePagination
                  component="div"
                  count={recentActivity.length}
                  page={activityPage}
                  onPageChange={(_, nextPage) => setActivityPage(nextPage)}
                  rowsPerPage={activityRowsPerPage}
                  rowsPerPageOptions={[activityRowsPerPage]}
                  labelRowsPerPage=""
                  labelDisplayedRows={({ from, to, count }) => `${from}-${to} de ${count}`}
                  sx={{
                    mt: 1,
                    borderTop: `1px solid ${COLORS.border}`,
                    '& .MuiTablePagination-toolbar': { px: 0, minHeight: 40 },
                    '& .MuiTablePagination-spacer': { display: 'none' },
                    '& .MuiTablePagination-selectLabel': { display: 'none' },
                    '& .MuiTablePagination-select': { display: 'none' },
                  }}
                />
              )}
            </CardContent>
          </Card>
        </Box>
      </Stack>
    </Stack>
  );
}
