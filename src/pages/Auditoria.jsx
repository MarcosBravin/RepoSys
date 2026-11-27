import React, { useCallback, useEffect, useState, useRef } from 'react';
import {
  Box,
  Card,
  CardContent,
  Typography,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TablePagination,
  Chip,
  IconButton,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Stack,
  Tooltip,
  Button,
  LinearProgress,
  Alert,
  TextField,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Divider,
  Paper,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import EventBusyIcon from '@mui/icons-material/EventBusy';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import GroupsIcon from '@mui/icons-material/Groups';
import WhatsAppIcon from '@mui/icons-material/WhatsApp';
import AddTaskIcon from '@mui/icons-material/AddTask';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import FilterListIcon from '@mui/icons-material/FilterList';
import RefreshIcon from '@mui/icons-material/Refresh';
import CloudUploadOutlinedIcon from '@mui/icons-material/CloudUploadOutlined';
import {
  api,
  AUDITORIA_CLASSIFICACAO_CONFIG,
  getErrorMessage,
  resolveDia,
} from '../services/api';
import { getColors } from '../theme/theme';
import NewReposicaoDialog from '../components/NewReposicaoDialog';

function StatCard({ icon, label, value, color, sub }) {
  return (
    <Card sx={{ height: '100%' }}>
      <CardContent sx={{ p: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', mb: 1 }}>
          <Box
            sx={{
              width: 38,
              height: 38,
              borderRadius: 1.5,
              bgcolor: color + '22',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
            {React.cloneElement(icon, { sx: { color, fontSize: 20 } })}
          </Box>
          <Typography variant="h5" fontWeight={700} color={color} sx={{ fontFamily: '"IBM Plex Mono", monospace' }}>
            {value}
          </Typography>
        </Box>
        <Typography variant="body2" color="text.secondary" fontWeight={600} noWrap>
          {label}
        </Typography>
        {sub && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
            {sub}
          </Typography>
        )}
      </CardContent>
    </Card>
  );
}

function ClassificacaoChip({ classificacao }) {
  const config = AUDITORIA_CLASSIFICACAO_CONFIG[classificacao] || {
    label: classificacao || 'Não avaliado',
    color: '#94A3B8',
    bg: 'rgba(148, 163, 184, 0.12)',
  };

  return (
    <Chip
      size="small"
      label={config.label}
      sx={{
        bgcolor: config.bg,
        color: config.color,
        fontWeight: 600,
        fontSize: '0.72rem',
        border: `1px solid ${config.color}33`,
      }}
    />
  );
}

function normalizePhoneDigits(phone = '') {
  return String(phone || '').replace(/\D/g, '');
}

function parseFirstDia(diasStr) {
  if (!diasStr) return 'SEGUNDA';
  const first = String(diasStr).split(/[,;/]/)[0].trim().toUpperCase();
  if (first.includes('SEG')) return 'SEGUNDA';
  if (first.includes('TER')) return 'TERÇA';
  if (first.includes('QUA')) return 'QUARTA';
  if (first.includes('QUI')) return 'QUINTA';
  if (first.includes('SEX')) return 'SEXTA';
  if (first.includes('SAB') || first.includes('SÁB')) return 'SÁBADO';
  return 'SEGUNDA';
}

function parseFirstHora(horasStr) {
  if (!horasStr) return '14:00';
  const match = String(horasStr).match(/(\d{1,2}:\d{2})/);
  return match ? match[1] : '14:00';
}

export default function Auditoria({ searchValue = '', permissions = {}, onNavigate, showToast }) {
  const theme = useTheme();
  const COLORS = getColors(theme.palette.mode);
  const fileInputRef = useRef(null);

  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [items, setItems] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [summary, setSummary] = useState(null);
  const [educadoresList, setEducadoresList] = useState([]);
  const [turnosList, setTurnosList] = useState([]);

  // Filters & pagination
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const [filterEducador, setFilterEducador] = useState('TODOS');
  const [filterClassificacao, setFilterClassificacao] = useState('TODOS');
  const [filterTurno, setFilterTurno] = useState('TODOS');
  const [localSearch, setLocalSearch] = useState(searchValue || '');
  const [isDragging, setIsDragging] = useState(false);

  // Modals
  const [detailModalItem, setDetailModalItem] = useState(null);
  const [reposicaoModalOpen, setReposicaoModalOpen] = useState(false);
  const [reposicaoInitialData, setReposicaoInitialData] = useState(null);

  const loadRelatorio = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = {
        page,
        limit: rowsPerPage,
        search: localSearch.trim(),
      };
      if (filterEducador !== 'TODOS') params.educador = filterEducador;
      if (filterClassificacao !== 'TODOS') params.classificacao = filterClassificacao;
      if (filterTurno !== 'TODOS') params.turno = filterTurno;

      const res = await api.getRelatorioAuditoria(params);
      setItems(res.items || []);
      setTotalCount(res.total || 0);
      setSummary(res.summary || null);
      if (res.educadores && res.educadores.length > 0) setEducadoresList(res.educadores);
      if (res.turnos && res.turnos.length > 0) setTurnosList(res.turnos);
    } catch (err) {
      setError(getErrorMessage(err, 'Falha ao carregar relatório de auditoria acadêmica.'));
    } finally {
      setLoading(false);
    }
  }, [page, rowsPerPage, filterEducador, filterClassificacao, filterTurno, localSearch]);

  useEffect(() => {
    loadRelatorio();
  }, [loadRelatorio]);

  useEffect(() => {
    setLocalSearch(searchValue || '');
  }, [searchValue]);

  const handleFileUpload = async (files) => {
    const fileList = Array.from(files || []).filter((f) => f.name.match(/\.(xlsx|xls)$/i));
    if (fileList.length === 0) {
      setError('Formato inválido. Por favor envie arquivos com extensão .xlsx ou .xls.');
      return;
    }

    setUploading(true);
    setError('');
    setSuccessMsg('');

    const formData = new FormData();
    fileList.forEach((file) => {
      formData.append('files', file);
    });

    try {
      const result = await api.uploadPlanilhaAuditoria(formData);
      setSuccessMsg(result.message || 'Planilhas importadas com sucesso.');
      if (showToast) {
        showToast(result.message || 'Planilhas importadas e cruzadas com sucesso!', 'success');
      }
      setPage(0);
      await loadRelatorio();
    } catch (err) {
      const msg = getErrorMessage(err, 'Erro durante o processamento das planilhas.');
      setError(msg);
      if (showToast) showToast(msg, 'error');
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    const droppedFiles = e.dataTransfer.files;
    if (droppedFiles && droppedFiles.length > 0) {
      handleFileUpload(droppedFiles);
    }
  };

  const handleOpenGerarReposicao = (aluno) => {
    const dia = resolveDia(parseFirstDia(aluno.dias_agendamento));
    const hora = parseFirstHora(aluno.horas_agendamento);
    setReposicaoInitialData({
      nome: aluno.aluno,
      dia,
      hora,
      data: new Date().toISOString().split('T')[0],
      categoria: 'FALTA',
      status: 'PENDENTE',
      obs: `Auditoria Acadêmica:\nContrato: ${aluno.contrato} | Educador: ${aluno.educador}\nFaltas líquidas apuradas: ${aluno.faltas_liquidas}\nStatus de Risco: ${aluno.classificacao}`,
    });
    setReposicaoModalOpen(true);
  };

  const handleReposicaoCreated = () => {
    setReposicaoModalOpen(false);
    if (showToast) showToast('Reposição agendada com sucesso!', 'success');
    loadRelatorio();
  };

  const handleOpenWhatsApp = (aluno) => {
    const rawPhone = aluno.telefone_aluno || aluno.telefone_responsavel;
    const digits = normalizePhoneDigits(rawPhone);
    if (!digits || digits.length < 10) {
      if (showToast) showToast('Número de telefone inválido ou incompleto.', 'warning');
      return;
    }
    const message = encodeURIComponent(
      `Olá, tudo bem? Entramos em contato a respeito das aulas de ${aluno.aluno} no curso de formação.`
    );
    window.open(`https://wa.me/55${digits}?text=${message}`, '_blank');
  };

  const formatLastUpdated = (dateStr) => {
    if (!dateStr) return 'Nenhuma importação registrada';
    try {
      const d = new Date(dateStr);
      return `Última importação: ${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
    } catch (_e) {
      return '';
    }
  };

  return (
    <Box sx={{ pb: 4 }}>
      {/* Top Banner / Upload Zone */}
      <Paper
        elevation={0}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        sx={{
          p: { xs: 2, sm: 3 },
          mb: 3,
          borderRadius: 2,
          bgcolor: isDragging ? 'rgba(30,107,196,0.12)' : COLORS.surface,
          border: isDragging ? `2px dashed ${COLORS.primaryLight}` : `1px solid ${COLORS.border}`,
          transition: 'all 0.2s ease',
        }}>
        <Box sx={{ display: 'flex', flexDirection: { xs: 'column', md: 'row' }, justifyContent: 'space-between', alignItems: { xs: 'flex-start', md: 'center' }, gap: 2 }}>
          <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
              <Box
                sx={{
                  width: 44,
                  height: 44,
                  borderRadius: 2,
                  bgcolor: 'rgba(30,107,196,0.15)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: COLORS.primaryLight,
                }}>
                <CloudUploadOutlinedIcon fontSize="medium" />
              </Box>
              <Box>
                <Typography variant="h5" fontWeight={700} color="text.primary">
                  Auditoria Acadêmica & Retenção
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Cruzamento inteligente de dados pedagógicos e cadastrais (.xlsx/.xls). Selecione até 2 arquivos de uma vez para unificar acompanhamento de aulas e telefones de contato.
                </Typography>
              </Box>
            </Box>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1, fontFamily: '"IBM Plex Mono", monospace' }}>
              {formatLastUpdated(summary?.ultimaAtualizacao)}
            </Typography>
          </Box>

          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', width: { xs: '100%', md: 'auto' } }}>
            <input
              type="file"
              ref={fileInputRef}
              accept=".xlsx,.xls"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => handleFileUpload(e.target.files)}
            />
            <Button
              variant="contained"
              startIcon={<UploadFileIcon />}
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading || !permissions.canManageReposicoes}
              sx={{
                bgcolor: COLORS.primaryLight,
                fontWeight: 600,
                px: 2.5,
                py: 1,
                boxShadow: 'none',
                '&:hover': { bgcolor: COLORS.primary },
              }}>
              {uploading ? 'Cruzando Planilhas...' : 'Importar / Cruzar Planilhas'}
            </Button>
            <Tooltip title="Atualizar dados">
              <span>
                <IconButton onClick={loadRelatorio} disabled={loading} sx={{ border: `1px solid ${COLORS.border}`, borderRadius: 1.5 }}>
                  <RefreshIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>
          </Box>
        </Box>

        {uploading && (
          <Box sx={{ width: '100%', mt: 2.5 }}>
            <LinearProgress sx={{ borderRadius: 1 }} />
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5, textAlign: 'center' }}>
              Processando arquivos, unificando contratos e cruzando dados pedagógicos com contatos...
            </Typography>
          </Box>
        )}

        {error && (
          <Alert severity="error" sx={{ mt: 2 }} onClose={() => setError('')}>
            {error}
          </Alert>
        )}

        {successMsg && (
          <Alert severity="success" sx={{ mt: 2 }} onClose={() => setSuccessMsg('')}>
            {successMsg}
          </Alert>
        )}
      </Paper>

      {/* KPI Cards */}
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: {
            xs: '1fr',
            sm: 'repeat(2, 1fr)',
            md: 'repeat(3, 1fr)',
            lg: 'repeat(6, 1fr)',
          },
          gap: 2,
          mb: 3,
        }}>
        <StatCard
          icon={<GroupsIcon />}
          label="Total Processado"
          value={summary?.total ?? 0}
          color="#38BDF8"
          sub="Contratos unificados"
        />
        <StatCard
          icon={<CheckCircleIcon />}
          label="100% Em Dia"
          value={summary?.emDia ?? 0}
          color="#10B981"
          sub="Frequência e ritmo plenos"
        />
        <StatCard
          icon={<EventBusyIcon />}
          label="Faltas Pendentes"
          value={summary?.faltasPendentes ?? 0}
          color="#F97316"
          sub="Faltas líquidas > 0"
        />
        <StatCard
          icon={<WarningAmberIcon />}
          label="Falsa Presença"
          value={summary?.retencaoSala ?? 0}
          color="#A855F7"
          sub="Presença sem avanço de lição"
        />
        <StatCard
          icon={<ErrorOutlineIcon />}
          label="Crítico / Abandono"
          value={summary?.criticos ?? 0}
          color="#EF4444"
          sub="0% Presença ou sem aula"
        />
        <StatCard
          icon={<WhatsAppIcon />}
          label="Com WhatsApp"
          value={summary?.comTelefone ?? 0}
          color="#22C55E"
          sub="Telefones vinculados"
        />
      </Box>

      {/* Filters Bar */}
      <Card sx={{ p: 2, mb: 3 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5 }}>
          <FilterListIcon fontSize="small" sx={{ color: 'text.secondary' }} />
          <Typography variant="body2" fontWeight={700} color="text.secondary">
            FILTROS DE AUDITORIA
          </Typography>
        </Box>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems="center">
          <TextField
            size="small"
            placeholder="Pesquisar por Nome ou Contrato..."
            value={localSearch}
            onChange={(e) => setLocalSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadRelatorio()}
            sx={{ flex: 1.5, minWidth: 200 }}
          />

          <FormControl size="small" sx={{ flex: 1, minWidth: 170 }}>
            <InputLabel>Educador</InputLabel>
            <Select
              value={filterEducador}
              label="Educador"
              onChange={(e) => {
                setFilterEducador(e.target.value);
                setPage(0);
              }}>
              <MenuItem value="TODOS">Todos os Educadores</MenuItem>
              {educadoresList.map((edu) => (
                <MenuItem key={edu} value={edu}>
                  {edu}
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          <FormControl size="small" sx={{ flex: 1, minWidth: 170 }}>
            <InputLabel>Classificação</InputLabel>
            <Select
              value={filterClassificacao}
              label="Classificação"
              onChange={(e) => {
                setFilterClassificacao(e.target.value);
                setPage(0);
              }}>
              <MenuItem value="TODOS">Todas as Situações</MenuItem>
              <MenuItem value="CRITICO">Crítico / Abandono</MenuItem>
              <MenuItem value="ALERTA_FREQUENCIA">Alerta Frequência (&lt;75%)</MenuItem>
              <MenuItem value="ATRASO_CURRICULAR">Atraso Curricular</MenuItem>
              <MenuItem value="RETENCAO_SALA">Retenção em Sala (&Delta;&gt;0)</MenuItem>
              <MenuItem value="PENDENCIA_SEMANAL">Pendência Semanal</MenuItem>
              <MenuItem value="EM_DIA">100% Em Dia</MenuItem>
            </Select>
          </FormControl>

          {turnosList.length > 0 && (
            <FormControl size="small" sx={{ flex: 0.8, minWidth: 130 }}>
              <InputLabel>Turno</InputLabel>
              <Select
                value={filterTurno}
                label="Turno"
                onChange={(e) => {
                  setFilterTurno(e.target.value);
                  setPage(0);
                }}>
                <MenuItem value="TODOS">Todos Turnos</MenuItem>
                {turnosList.map((t) => (
                  <MenuItem key={t} value={t}>
                    {t}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          )}

          <Button
            variant="outlined"
            size="medium"
            onClick={loadRelatorio}
            sx={{ minWidth: 90, height: 40, borderColor: COLORS.border, color: 'text.primary' }}>
            Filtrar
          </Button>
        </Stack>
      </Card>

      {/* Main Table */}
      <Card>
        <TableContainer>
          <Table size="medium">
            <TableHead sx={{ bgcolor: COLORS.surfaceAlt }}>
              <TableRow>
                <TableCell sx={{ fontWeight: 700, fontSize: '0.8rem' }}>CONTRATO</TableCell>
                <TableCell sx={{ fontWeight: 700, fontSize: '0.8rem' }}>ALUNO</TableCell>
                <TableCell sx={{ fontWeight: 700, fontSize: '0.8rem' }}>EDUCADOR</TableCell>
                <TableCell align="center" sx={{ fontWeight: 700, fontSize: '0.8rem' }}>PRESENÇAS</TableCell>
                <TableCell align="center" sx={{ fontWeight: 700, fontSize: '0.8rem' }}>AULAS REALIZADAS</TableCell>
                <TableCell align="center" sx={{ fontWeight: 700, fontSize: '0.8rem' }}>FALTAS LÍQUIDAS</TableCell>
                <TableCell sx={{ fontWeight: 700, fontSize: '0.8rem' }}>STATUS DE RISCO</TableCell>
                <TableCell align="right" sx={{ fontWeight: 700, fontSize: '0.8rem' }}>AÇÕES</TableCell>
              </TableRow>
            </TableHead>

            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={8} sx={{ py: 6, textAlign: 'center' }}>
                    <LinearProgress sx={{ width: '40%', mx: 'auto', mb: 2 }} />
                    <Typography variant="body2" color="text.secondary">
                      Carregando dados da auditoria...
                    </Typography>
                  </TableCell>
                </TableRow>
              ) : items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} sx={{ py: 6, textAlign: 'center' }}>
                    <Typography variant="body1" fontWeight={600} color="text.secondary">
                      Nenhum aluno encontrado para os filtros selecionados.
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      Importe uma nova planilha .xlsx ou altere os termos da busca acima.
                    </Typography>
                  </TableCell>
                </TableRow>
              ) : (
                items.map((row) => {
                  const hasPhone = Boolean(row.telefone_aluno || row.telefone_responsavel);
                  return (
                    <TableRow
                      key={row.contrato}
                      hover
                      sx={{
                        '&:last-child td, &:last-child th': { border: 0 },
                        transition: 'background-color 0.15s',
                      }}>
                      <TableCell sx={{ fontFamily: '"IBM Plex Mono", monospace', fontSize: '0.85rem' }}>
                        {row.contrato}
                      </TableCell>

                      <TableCell sx={{ fontWeight: 600 }}>
                        <Box sx={{ display: 'flex', flexDirection: 'column' }}>
                          <Typography variant="body2" fontWeight={600}>
                            {row.aluno}
                          </Typography>
                          {row.dias_agendamento && (
                            <Typography variant="caption" color="text.secondary">
                              {row.dias_agendamento} {row.horas_agendamento ? `• ${row.horas_agendamento}` : ''}
                            </Typography>
                          )}
                        </Box>
                      </TableCell>

                      <TableCell sx={{ color: 'text.secondary', fontSize: '0.875rem' }}>
                        {row.educador || '-'}
                      </TableCell>

                      <TableCell align="center">
                        <Typography
                          variant="body2"
                          sx={{
                            fontFamily: '"IBM Plex Mono", monospace',
                            fontWeight: 600,
                          }}>
                          {row.presencas ?? 0}
                        </Typography>
                      </TableCell>

                      <TableCell align="center">
                        <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                          <Typography
                            variant="body2"
                            sx={{
                              fontFamily: '"IBM Plex Mono", monospace',
                              fontWeight: 600,
                            }}>
                            {row.qtd_aula_realizada ?? 0}
                          </Typography>
                          {row.delta_retencao > 0 && (
                            <Tooltip title={`Falsa presença: ${row.delta_retencao} aula(s) computada(s) sem conclusão.`}>
                              <Chip
                                size="small"
                                label={`&Delta; +${row.delta_retencao}`}
                                sx={{
                                  height: 20,
                                  fontSize: '0.65rem',
                                  bgcolor: 'rgba(168,85,247,0.15)',
                                  color: '#A855F7',
                                  fontFamily: '"IBM Plex Mono", monospace',
                                }}
                              />
                            </Tooltip>
                          )}
                        </Box>
                      </TableCell>

                      <TableCell align="center">
                        <Chip
                          size="small"
                          label={row.faltas_liquidas ?? 0}
                          sx={{
                            fontFamily: '"IBM Plex Mono", monospace',
                            fontWeight: 700,
                            bgcolor: (row.faltas_liquidas || 0) > 0 ? 'rgba(249,115,22,0.15)' : 'rgba(16,185,129,0.12)',
                            color: (row.faltas_liquidas || 0) > 0 ? '#F97316' : '#10B981',
                          }}
                        />
                      </TableCell>

                      <TableCell>
                        <ClassificacaoChip classificacao={row.classificacao} />
                      </TableCell>

                      <TableCell align="right">
                        <Stack direction="row" spacing={1} justifyContent="flex-end">
                          <Tooltip title="Detalhes do Contrato">
                            <IconButton
                              size="small"
                              onClick={() => setDetailModalItem(row)}
                              sx={{ color: 'text.secondary' }}>
                              <InfoOutlinedIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>

                          <Tooltip title={hasPhone ? 'Abrir conversa no WhatsApp' : 'Telefone não disponível'}>
                            <span>
                              <IconButton
                                size="small"
                                color="success"
                                disabled={!hasPhone}
                                onClick={() => handleOpenWhatsApp(row)}
                                sx={{
                                  bgcolor: hasPhone ? 'rgba(34,197,94,0.1)' : 'transparent',
                                  '&:hover': { bgcolor: 'rgba(34,197,94,0.2)' },
                                }}>
                                <WhatsAppIcon fontSize="small" />
                              </IconButton>
                            </span>
                          </Tooltip>

                          <Tooltip title="Gerar Reposição para este aluno">
                            <span>
                            <Button
                              size="small"
                              variant="outlined"
                              startIcon={<AddTaskIcon fontSize="small" />}
                              onClick={() => handleOpenGerarReposicao(row)}
                              disabled={!permissions.canManageReposicoes}
                              sx={{
                                fontSize: '0.75rem',
                                py: 0.4,
                                px: 1.2,
                                borderColor: 'rgba(30,107,196,0.3)',
                                color: COLORS.primaryLight,
                                textTransform: 'none',
                                fontWeight: 600,
                              }}>
                              Reposição
                            </Button>
                            </span>
                          </Tooltip>
                        </Stack>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </TableContainer>

        <TablePagination
          component="div"
          count={totalCount}
          page={page}
          onPageChange={(_e, newPage) => setPage(newPage)}
          rowsPerPage={rowsPerPage}
          onRowsPerPageChange={(e) => {
            setRowsPerPage(parseInt(e.target.value, 10));
            setPage(0);
          }}
          rowsPerPageOptions={[10, 25, 50, 100]}
          labelRowsPerPage="Linhas por página:"
          labelDisplayedRows={({ from, to, count }) => `${from}–${to} de ${count !== -1 ? count : `mais de ${to}`}`}
        />
      </Card>

      {/* Modal de Detalhes do Aluno */}
      <Dialog
        open={Boolean(detailModalItem)}
        onClose={() => setDetailModalItem(null)}
        maxWidth="sm"
        fullWidth
        PaperProps={{ sx: { bgcolor: 'background.paper', borderRadius: 2 } }}>
        <DialogTitle sx={{ fontWeight: 700, pb: 1 }}>
          Detalhes do Aluno & Contrato
        </DialogTitle>
        <DialogContent dividers>
          {detailModalItem && (
            <Stack spacing={2}>
              <Box>
                <Typography variant="h6" fontWeight={700}>
                  {detailModalItem.aluno}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Contrato #{detailModalItem.contrato} • Status: {detailModalItem.status_contrato || 'Ativo'}
                </Typography>
              </Box>

              <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                <Typography variant="body2" fontWeight={600}>Classificação:</Typography>
                <ClassificacaoChip classificacao={detailModalItem.classificacao} />
              </Box>

              <Divider />

              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
                <Box>
                  <Typography variant="caption" color="text.secondary">Educador</Typography>
                  <Typography variant="body2" fontWeight={600}>{detailModalItem.educador || '-'}</Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary">Turno</Typography>
                  <Typography variant="body2" fontWeight={600}>{detailModalItem.turno || '-'}</Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary">Dias Agendamento</Typography>
                  <Typography variant="body2">{detailModalItem.dias_agendamento || '-'}</Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary">Horas Agendamento</Typography>
                  <Typography variant="body2">{detailModalItem.horas_agendamento || '-'}</Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary">Estimativa Conclusão Aulas</Typography>
                  <Typography variant="body2">{detailModalItem.estimativa_conclusao || '-'}</Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary">Aula Semanal Realizada?</Typography>
                  <Typography variant="body2">{detailModalItem.aula_semanal_realizada || '-'}</Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary">Presenças / Faltas / Reposições</Typography>
                  <Typography variant="body2" sx={{ fontFamily: '"IBM Plex Mono", monospace' }}>
                    {detailModalItem.presencas}P / {detailModalItem.faltas}F / {detailModalItem.reposicoes}R
                  </Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary">Aulas Realizadas / Delta</Typography>
                  <Typography variant="body2" sx={{ fontFamily: '"IBM Plex Mono", monospace' }}>
                    {detailModalItem.qtd_aula_realizada} aulas (&Delta; {detailModalItem.delta_retencao})
                  </Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary">Telefone Aluno</Typography>
                  <Typography variant="body2">{detailModalItem.telefone_aluno || '-'}</Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary">Telefone Responsável</Typography>
                  <Typography variant="body2">{detailModalItem.telefone_responsavel || '-'}</Typography>
                </Box>
              </Box>

              {detailModalItem.formacao && (
                <Box>
                  <Typography variant="caption" color="text.secondary">Formação</Typography>
                  <Typography variant="body2">{detailModalItem.formacao}</Typography>
                </Box>
              )}

              {detailModalItem.cursos && (
                <Box>
                  <Typography variant="caption" color="text.secondary">Cursos</Typography>
                  <Typography variant="body2" sx={{ maxHeight: 100, overflowY: 'auto', fontSize: '0.8rem', color: 'text.secondary' }}>
                    {detailModalItem.cursos}
                  </Typography>
                </Box>
              )}
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          {detailModalItem && (detailModalItem.telefone_aluno || detailModalItem.telefone_responsavel) && (
            <Button
              startIcon={<WhatsAppIcon />}
              color="success"
              onClick={() => handleOpenWhatsApp(detailModalItem)}>
              WhatsApp
            </Button>
          )}
          <Button
            variant="contained"
            onClick={() => {
              const item = detailModalItem;
              setDetailModalItem(null);
              handleOpenGerarReposicao(item);
            }}
            disabled={!permissions.canManageReposicoes}
            sx={{ bgcolor: COLORS.primaryLight }}>
            Gerar Reposição
          </Button>
          <Button onClick={() => setDetailModalItem(null)}>Fechar</Button>
        </DialogActions>
      </Dialog>

      {/* Modal para Gerar Nova Reposição */}
      <NewReposicaoDialog
        open={reposicaoModalOpen}
        onClose={() => setReposicaoModalOpen(false)}
        onCreated={handleReposicaoCreated}
        initialData={reposicaoInitialData}
      />
    </Box>
  );
}

