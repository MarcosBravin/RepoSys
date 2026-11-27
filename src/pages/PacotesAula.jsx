import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Drawer,
  FormControl,
  FormControlLabel,
  Grid,
  IconButton,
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
import LockIcon from '@mui/icons-material/Lock';
import LockOpenIcon from '@mui/icons-material/LockOpen';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import GroupsIcon from '@mui/icons-material/Groups';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import PersonAddAlt1Icon from '@mui/icons-material/PersonAddAlt1';
import WhatsAppIcon from '@mui/icons-material/WhatsApp';
import AddTaskIcon from '@mui/icons-material/AddTask';
import VisibilityIcon from '@mui/icons-material/Visibility';
import CloseIcon from '@mui/icons-material/Close';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import EmojiEventsIcon from '@mui/icons-material/EmojiEvents';
import SchoolIcon from '@mui/icons-material/School';
import TranslateIcon from '@mui/icons-material/Translate';
import { api, getErrorMessage, resolveDia } from '../services/api';
import { getColors } from '../theme/theme';
import NewReposicaoDialog from '../components/NewReposicaoDialog';

const MONTHS = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

const ORIGEM_BASE_LABELS = {
  PLANILHA_COMERCIAL: 'Planilha Comercial · Dia 1º ("ativ")',
  QUANTIDADE_MANUAL: 'Quantidade Oficial Informada',
  MOVEEDU_DIA_1: 'Travada via MoveEdu',
  AUTO_PRIMEIRA_SYNC: 'Congelada na 1ª Sincronização',
  PLANILHA_GESTAO_PACOTES: 'Planilha Gestão de Pacotes',
  DINAMICA: 'Dinâmica (ainda não travada)',
};

const MOVIMENTACAO_CONFIG = {
  BASE_ATIVO: {
    label: 'Ativo · Na Base',
    color: '#10B981',
    bg: 'rgba(16, 185, 129, 0.14)',
    tooltip: 'Aluno ativo contabilizado na Base Fixa do mês.',
  },
  BASE_INATIVO: {
    label: 'Inativo · Na Base',
    color: '#F59E0B',
    bg: 'rgba(245, 158, 11, 0.14)',
    tooltip: 'Estava inativo no início do mês (filtro "ativ") e compõe a Base Fixa.',
  },
  FICOU_INATIVO: {
    label: 'Ficou Inativo · Na Base',
    color: '#F97316',
    bg: 'rgba(249, 115, 22, 0.14)',
    tooltip: 'Iniciou ativo e ficou inativo durante o mês; permanece na Base Fixa.',
  },
  MANTIDO_CONCLUIDO: {
    label: 'Concluído no mês · Na Base',
    color: '#38BDF8',
    bg: 'rgba(56, 189, 248, 0.14)',
    tooltip: 'Concluiu durante o mês. Pela regra do pacote, permanece na Base Fixa até o final do mês.',
  },
  MANTIDO_CANCELADO: {
    label: 'Cancelado no mês · Na Base',
    color: '#EF4444',
    bg: 'rgba(239, 68, 68, 0.14)',
    tooltip: 'Cancelou/desistiu durante o mês. Pela regra do pacote, permanece na Base Fixa até o final do mês.',
  },
  ALUNO_NOVO: {
    label: 'Aluno Novo · Fora da Base',
    color: '#A855F7',
    bg: 'rgba(168, 85, 247, 0.14)',
    tooltip: 'Matriculado neste mês. Não entra na contagem da Base deste mês (entra a partir do próximo).',
  },
  FORA_DA_BASE: {
    label: 'Fora da Base Travada',
    color: '#94A3B8',
    bg: 'rgba(148, 163, 184, 0.14)',
    tooltip: 'Contrato não presente na lista travada do início do mês.',
  },
};

function getEstimativaColor(estimativa = '') {
  const norm = String(estimativa || '').toLowerCase();
  if (norm.includes('inglês') || norm.includes('ingles')) return '#06D6A0';
  if (norm.includes('muito acima') || norm.includes('acima')) return '#10B981';
  if (norm.includes('dentro')) return '#38BDF8';
  if (norm.startsWith('abaixo')) return '#F59E0B';
  if (norm.includes('muito abaixo') || norm.includes('não realizou') || norm.includes('nao realizou')) return '#EF4444';
  return '#94A3B8';
}

function cleanPhoneForWhatsApp(raw = '') {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length >= 10 && digits.length <= 11) return `55${digits}`;
  if (digits.startsWith('55') && digits.length >= 12) return digits;
  return '';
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

function KpiCard({ icon, label, value, color, sub, progress = null }) {
  return (
    <Card sx={{ height: '100%' }}>
      <CardContent sx={{ p: 2.25 }}>
        <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', mb: 1 }}>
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
            {React.cloneElement(icon, { sx: { color, fontSize: 21 } })}
          </Box>
          <Typography
            variant="h4"
            fontWeight={700}
            sx={{ color, fontFamily: '"IBM Plex Mono", monospace', lineHeight: 1.1 }}>
            {value}
          </Typography>
        </Box>
        <Typography variant="body2" fontWeight={700} sx={{ mb: 0.4 }}>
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
              bgcolor: 'action.hover',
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

function MovimentacaoBadge({ code }) {
  const cfg = MOVIMENTACAO_CONFIG[code] || MOVIMENTACAO_CONFIG.BASE_ATIVO;
  return (
    <Tooltip title={cfg.tooltip} arrow>
      <Chip
        size="small"
        label={cfg.label}
        sx={{
          bgcolor: cfg.bg,
          color: cfg.color,
          border: `1px solid ${cfg.color}44`,
          fontWeight: 700,
          height: 22,
        }}
      />
    </Tooltip>
  );
}

function BaseConfigDialog({
  open,
  onClose,
  franchiseId,
  franchiseName,
  month,
  year,
  baseMensal,
  hasSnapshot,
  onSuccess,
  showToast,
}) {
  const [tab, setTab] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [apenasAtiv, setApenasAtiv] = useState(true);
  const [selectedFile, setSelectedFile] = useState(null);
  const [manualCount, setManualCount] = useState('');
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setError('');
      setSelectedFile(null);
      setManualCount(baseMensal?.qtdManualOverride || baseMensal?.totalBase || '');
      setTab(0);
    }
  }, [open, baseMensal]);

  const handleUploadBase = async () => {
    if (!selectedFile) {
      setError('Selecione o arquivo .xls ou .xlsx exportado em Comercial -> Contrato.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('codigoFranquia', String(franchiseId || 1));
      formData.append('nomeFranquia', franchiseName || '');
      formData.append('mes', String(month));
      formData.append('ano', String(year));
      formData.append('apenasContendoAtiv', String(apenasAtiv));

      const response = await api.importarBasePacotesAula(formData);
      showToast?.(response.message || 'Base Fixa do mês travada com sucesso!', 'success');
      onSuccess(response.snapshot);
      onClose();
    } catch (err) {
      setError(getErrorMessage(err, 'Falha ao importar a planilha de Base Inicial.'));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveManualCount = async (clearOverride = false) => {
    if (!clearOverride && (!manualCount || Number(manualCount) <= 0)) {
      setError('Informe uma quantidade maior que zero para a Base do Mês.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const updated = await api.configurarBasePacotesAula({
        codigoFranquia: Number(franchiseId || 1),
        nomeFranquia: franchiseName || '',
        mes: month,
        ano: year,
        travada: true,
        qtdManualOverride: clearOverride ? null : Number(manualCount),
      });
      showToast?.(
        clearOverride
          ? 'Quantidade manual removida; usando contagem automática da lista da base.'
          : `Base Fixa travada em ${manualCount} alunos para ${MONTHS[month - 1]}/${year}.`,
        'success'
      );
      onSuccess(updated);
      onClose();
    } catch (err) {
      setError(getErrorMessage(err, 'Não foi possível salvar a quantidade da base.'));
    } finally {
      setSaving(false);
    }
  };

  const handleLockFromCurrent = async () => {
    setSaving(true);
    setError('');
    try {
      const updated = await api.fecharBasePacotesMoveEdu({
        codigoFranquia: Number(franchiseId || 1),
        mes: month,
        ano: year,
      });
      showToast?.('Base Fixa recapturada a partir dos contratos Ativos + Inativos!', 'success');
      onSuccess(updated);
      onClose();
    } catch (err) {
      setError(getErrorMessage(err, 'Não foi possível fechar a base a partir dos dados atuais.'));
    } finally {
      setSaving(false);
    }
  };

  const handleUnlockBase = async () => {
    setSaving(true);
    setError('');
    try {
      const updated = await api.removerBasePacotesAula({
        codigoFranquia: Number(franchiseId || 1),
        mes: month,
        ano: year,
      });
      showToast?.('Base travada deste mês foi removida.', 'info');
      onSuccess(updated);
      onClose();
    } catch (err) {
      setError(getErrorMessage(err, 'Erro ao destravar a base.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ fontWeight: 700, pb: 1 }}>
        Base Fixa do Mês · {MONTHS[month - 1]} de {year}
      </DialogTitle>
      <DialogContent dividers>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

        <Tabs
          value={tab}
          onChange={(_e, next) => { setTab(next); setError(''); }}
          variant="scrollable"
          scrollButtons="auto"
          sx={{ mb: 2.5, borderBottom: 1, borderColor: 'divider' }}>
          <Tab label="1. Planilha Comercial ('ativ')" />
          <Tab label="2. Quantidade do Dia 1º" />
          <Tab label="3. Gerenciar Trava" />
        </Tabs>

        {tab === 0 && (
          <Stack spacing={2}>
            <Alert severity="info" icon={<InfoOutlinedIcon />}>
              <Typography variant="body2" fontWeight={600} gutterBottom>
                Fluxo recomendado no dia 1º do mês:
              </Typography>
              <Typography variant="caption" component="div" sx={{ fontFamily: 'inherit', lineHeight: 1.5 }}>
                No HUB Escola, abra <strong>Comercial → Contrato</strong>, filtre Status contendo <strong>&quot;ativ&quot;</strong> (para listar <strong>Ativos + Inativos</strong>) e exporte a planilha (<code>.xls</code> ou <code>.xlsx</code>). O sistema vai travar esses alunos até o fim do mês (mantendo concluídos/cancelados e ignorando matrículas novas deste mês).
              </Typography>
            </Alert>

            <Box
              onClick={() => fileInputRef.current?.click()}
              sx={{
                p: 3,
                border: '2px dashed',
                borderColor: selectedFile ? 'primary.main' : 'divider',
                borderRadius: 2,
                textAlign: 'center',
                cursor: 'pointer',
                bgcolor: 'background.default',
                '&:hover': { borderColor: 'primary.main' },
              }}>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xls,.xlsx"
                hidden
                onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
              />
              <UploadFileIcon color="primary" sx={{ fontSize: 34, mb: 1 }} />
              <Typography variant="body2" fontWeight={600}>
                {selectedFile ? selectedFile.name : 'Clique para selecionar a planilha Comercial → Contrato (.xls / .xlsx)'}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Reconhece automaticamente Contrato, Aluno, Educador, Status, Data de Cadastro e Telefones
              </Typography>
            </Box>

            <FormControlLabel
              control={
                <Checkbox
                  checked={apenasAtiv}
                  onChange={(e) => setApenasAtiv(e.target.checked)}
                />
              }
              label={
                <Typography variant="body2">
                  Filtrar apenas status contendo <strong>&quot;ativ&quot;</strong> (Ativo + Inativo) e excluir alunos matriculados no próprio mês
                </Typography>
              }
            />

            <Button
              variant="contained"
              onClick={handleUploadBase}
              disabled={saving || !selectedFile}
              startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <LockIcon />}>
              {saving ? 'Processando e travando base…' : 'Importar e Travar Base Fixa'}
            </Button>
          </Stack>
        )}

        {tab === 1 && (
          <Stack spacing={2}>
            <Alert severity="info">
              Se você já filtrou <strong>&quot;ativ&quot;</strong> em <strong>Comercial → Contrato</strong> no dia 1º e pegou a quantidade exata da base (Ativos + Inativos), informe abaixo para fixar o denominador oficial do mês.
            </Alert>

            <TextField
              label="Quantidade Oficial da Base no Dia 1º (Ativos + Inativos)"
              type="number"
              size="small"
              fullWidth
              value={manualCount}
              onChange={(e) => setManualCount(e.target.value)}
              helperText={
                manualCount > 0
                  ? `Meta de 100% no mês = ${Number(manualCount) * 8} aulas (${manualCount} alunos × 8 aulas)`
                  : 'Ex.: 313 contratos entre ativos e inativos no início do mês'
              }
            />

            <Stack direction="row" spacing={1.5}>
              <Button
                variant="contained"
                fullWidth
                onClick={() => handleSaveManualCount(false)}
                disabled={saving}
                startIcon={<LockIcon />}>
                Salvar Quantidade Fixa
              </Button>
              {baseMensal?.qtdManualOverride && (
                <Button
                  variant="outlined"
                  onClick={() => handleSaveManualCount(true)}
                  disabled={saving}>
                  Usar Contagem da Lista
                </Button>
              )}
            </Stack>
          </Stack>
        )}

        {tab === 2 && (
          <Stack spacing={2}>
            <Box sx={{ p: 2, borderRadius: 1.5, bgcolor: 'background.default', border: 1, borderColor: 'divider' }}>
              <Typography variant="body2" fontWeight={700} gutterBottom>
                Status atual da Base em {MONTHS[month - 1]}/{year}:
              </Typography>
              {baseMensal ? (
                <Stack spacing={0.5}>
                  <Typography variant="body2">
                    • Origem: <strong>{ORIGEM_BASE_LABELS[baseMensal.origem] || baseMensal.origem}</strong>
                  </Typography>
                  <Typography variant="body2">
                    • Total na Base Fixa: <strong>{baseMensal.totalBase} contratos</strong>
                    {baseMensal.totalContratosLista > 0 && ` (${baseMensal.totalAtivosInicio} ativos + ${baseMensal.totalInativosInicio} inativos na abertura)`}
                  </Typography>
                  {baseMensal.arquivoOrigem && (
                    <Typography variant="body2">• Arquivo: <strong>{baseMensal.arquivoOrigem}</strong></Typography>
                  )}
                  {baseMensal.fechadaEm && (
                    <Typography variant="body2">
                      • Travada em: <strong>{new Date(baseMensal.fechadaEm).toLocaleString('pt-BR')}</strong>
                    </Typography>
                  )}
                </Stack>
              ) : (
                <Typography variant="body2" color="text.secondary">
                  Nenhuma base foi travada manualmente para este mês ainda.
                </Typography>
              )}
            </Box>

            {hasSnapshot && (
              <Button
                variant="outlined"
                onClick={handleLockFromCurrent}
                disabled={saving}
                startIcon={<LockIcon />}>
                Travar Base Usando os Ativos + Inativos Atuais do MoveEdu
              </Button>
            )}

            {baseMensal && (
              <Button
                variant="outlined"
                color="error"
                onClick={handleUnlockBase}
                disabled={saving}
                startIcon={<LockOpenIcon />}>
                Remover / Destravar Base Deste Mês
              </Button>
            )}
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>Fechar</Button>
      </DialogActions>
    </Dialog>
  );
}

function InglesConfigDialog({
  open,
  onClose,
  franchiseId,
  month,
  year,
  educators = [],
  allItems = [],
  franquiaConfig,
  onSuccess,
  showToast,
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [selectedEducators, setSelectedEducators] = useState([]);
  const [selectedContracts, setSelectedContracts] = useState([]);
  const [excludedContracts, setExcludedContracts] = useState([]);

  useEffect(() => {
    if (open) {
      setError('');
      setSelectedEducators(franquiaConfig?.educadoresIngles || []);
      setSelectedContracts((franquiaConfig?.contratosIngles || []).map(Number));
      setExcludedContracts((franquiaConfig?.contratosExcluidosIngles || []).map(Number));
    }
  }, [open, franquiaConfig]);

  const toggleEducator = (ed) => {
    setSelectedEducators((prev) =>
      prev.includes(ed) ? prev.filter((item) => item !== ed) : [...prev, ed]
    );
  };

  const toggleContract = (contrato) => {
    const id = Number(contrato);
    setSelectedContracts((prev) => {
      const has = prev.includes(id);
      if (has) {
        setExcludedContracts((ex) => Array.from(new Set([...ex, id])));
        return prev.filter((c) => c !== id);
      }
      setExcludedContracts((ex) => ex.filter((c) => c !== id));
      return [...prev, id];
    });
  };

  // Alunos ativos na Base que não saíram no Gestão de Pacotes (candidatos naturais a formações de Inglês)
  const candidatosAusentes = useMemo(
    () =>
      allItems.filter(
        (it) =>
          it.pertenceBaseFixa &&
          (it.ausenteGestaoPacotes || it.ehIngles) &&
          !String(it.statusContrato || '').toLowerCase().includes('inativ')
      ),
    [allItems]
  );

  const handleSave = async () => {
    setSaving(true);
    setError('');
    try {
      const updated = await api.configurarInglesPacotesAula({
        codigoFranquia: Number(franchiseId || 1),
        mes: month,
        ano: year,
        educadoresIngles: selectedEducators,
        contratosIngles: selectedContracts,
        contratosExcluidosIngles: excludedContracts,
      });
      showToast?.('Configuração de formações em Inglês salva! Pacotes recalculados com 100% (8/8).', 'success');
      onSuccess(updated);
      onClose();
    } catch (err) {
      setError(getErrorMessage(err, 'Não foi possível salvar a configuração de Inglês.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ fontWeight: 700 }}>
        Formações em Inglês · Pacote 100% Automático
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2.25}>
          {error && <Alert severity="error">{error}</Alert>}
          <Alert severity="info" icon={<TranslateIcon />}>
            Pela regra do pacote, alunos da Base Fixa com <strong>formações em Inglês</strong> entram automaticamente com <strong>pacote 100% válido (8/8 aulas)</strong> na porcentagem final (mesmo sem aparecerem na listagem do Gestão de Pacotes).
          </Alert>

          <Box>
            <Typography variant="subtitle2" fontWeight={700} gutterBottom>
              1. Educadores dedicados a Inglês (toda a carteira da base entra como 100%):
            </Typography>
            <Stack spacing={0.5} sx={{ maxHeight: 180, overflowY: 'auto', pl: 0.5 }}>
              {educators.map((ed) => (
                <FormControlLabel
                  key={ed}
                  control={
                    <Checkbox
                      size="small"
                      checked={selectedEducators.includes(ed)}
                      onChange={() => toggleEducator(ed)}
                    />
                  }
                  label={<Typography variant="body2">{ed}</Typography>}
                />
              ))}
              {!educators.length && (
                <Typography variant="caption" color="text.secondary">
                  Carregue a base ou planilha para listar os educadores.
                </Typography>
              )}
            </Stack>
          </Box>

          {candidatosAusentes.length > 0 && (
            <Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.75 }}>
                <Typography variant="subtitle2" fontWeight={700}>
                  2. Contratos ativos na Base fora do Gestão de Pacotes ({candidatosAusentes.length}):
                </Typography>
                <Button
                  size="small"
                  onClick={() => {
                    const ids = candidatosAusentes.map((c) => Number(c.contrato));
                    setSelectedContracts((prev) => Array.from(new Set([...prev, ...ids])));
                    setExcludedContracts((ex) => ex.filter((id) => !ids.includes(id)));
                  }}>
                  Marcar todos
                </Button>
              </Box>
              <Stack spacing={0.5} sx={{ maxHeight: 220, overflowY: 'auto', p: 1, border: 1, borderColor: 'divider', borderRadius: 1 }}>
                {candidatosAusentes.map((it) => {
                  const byEducator = selectedEducators.includes(it.educador);
                  const checked = byEducator || selectedContracts.includes(Number(it.contrato));
                  return (
                    <FormControlLabel
                      key={it.contrato}
                      control={
                        <Checkbox
                          size="small"
                          checked={checked}
                          disabled={byEducator}
                          onChange={() => toggleContract(it.contrato)}
                        />
                      }
                      label={
                        <Typography variant="caption" sx={{ fontFamily: 'inherit' }}>
                          <strong>{it.aluno}</strong> (#{it.contrato}) · {it.educador}
                          {byEducator ? ' · via educador' : ''}
                        </Typography>
                      }
                    />
                  );
                })}
              </Stack>
            </Box>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>Cancelar</Button>
        <Button variant="contained" onClick={handleSave} disabled={saving} startIcon={<TranslateIcon />}>
          {saving ? 'Salvando…' : 'Salvar e Recalcular %'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function StudentDetailDrawer({ item, detailedLessons, monthName, year, canManage, onClose, onCreateReposicao }) {
  if (!item) return null;

  const studentLessons = (detailedLessons || []).filter(
    (entry) => Number(entry.contrato) === Number(item.contrato)
  );
  const waPhone = cleanPhoneForWhatsApp(item.telefoneAluno || item.telefoneResponsavel);

  return (
    <Drawer anchor="right" open={Boolean(item)} onClose={onClose} PaperProps={{ sx: { width: { xs: '100%', sm: 460 }, p: 2.5 } }}>
      <Stack spacing={2}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1 }}>
          <Box>
            <Typography variant="h6" fontWeight={700}>{item.aluno}</Typography>
            <Typography variant="caption" color="text.secondary">
              Contrato #{item.contrato} · Educador: {item.educador || 'Sem educador'}
            </Typography>
          </Box>
          <IconButton size="small" onClick={onClose}><CloseIcon /></IconButton>
        </Box>

        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          <MovimentacaoBadge code={item.movimentacaoMes} />
          <Chip size="small" variant="outlined" label={`Status atual: ${item.statusContrato}`} />
          {item.statusInicialBase && item.statusInicialBase !== item.statusContrato && (
            <Chip size="small" variant="outlined" label={`No dia 1º: ${item.statusInicialBase}`} />
          )}
        </Stack>

        <Card variant="outlined">
          <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
              <Typography variant="body2" fontWeight={700}>
                Pacote em {monthName}/{year}
              </Typography>
              <Typography variant="h6" fontWeight={700} color={item.percentualPacote >= 100 ? 'success.main' : 'primary.main'}>
                {item.qtdAulaRealizada}/8 aulas ({item.percentualPacote}%)
              </Typography>
            </Box>
            <LinearProgress
              variant="determinate"
              value={Math.min(100, item.percentualPacote || 0)}
              sx={{ height: 8, borderRadius: 4, mb: 1.5 }}
            />
            <Grid container spacing={1}>
              <Grid item xs={4}>
                <Typography variant="caption" color="text.secondary">Presenças</Typography>
                <Typography variant="body2" fontWeight={700}>{item.presencas}</Typography>
              </Grid>
              <Grid item xs={4}>
                <Typography variant="caption" color="text.secondary">Faltas</Typography>
                <Typography variant="body2" fontWeight={700} color={item.faltas > 0 ? 'error.main' : 'text.primary'}>
                  {item.faltas}
                </Typography>
              </Grid>
              <Grid item xs={4}>
                <Typography variant="caption" color="text.secondary">Reposições</Typography>
                <Typography variant="body2" fontWeight={700}>{item.reposicoes}</Typography>
              </Grid>
            </Grid>
          </CardContent>
        </Card>

        <Box>
          <Typography variant="caption" color="text.secondary">Formação e Matérias</Typography>
          <Typography variant="body2" fontWeight={600}>{item.formacao || '-'}</Typography>
          {item.cursos && (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5, fontFamily: 'inherit' }}>
              {item.cursos}
            </Typography>
          )}
        </Box>

        <Box>
          <Typography variant="caption" color="text.secondary">Agendamento Fixo</Typography>
          <Typography variant="body2">
            {item.diasAgendamento || 'Sem dias fixos'} {item.horasAgendamento ? `· ${item.horasAgendamento}` : ''}
          </Typography>
        </Box>

        <Stack direction="row" spacing={1}>
          {canManage && (
            <Button
              variant="contained"
              size="small"
              fullWidth
              startIcon={<AddTaskIcon />}
              onClick={() => onCreateReposicao(item)}>
              Agendar Reposição
            </Button>
          )}
          {waPhone && (
            <Button
              variant="outlined"
              color="success"
              size="small"
              fullWidth
              startIcon={<WhatsAppIcon />}
              component="a"
              href={`https://wa.me/${waPhone}`}
              target="_blank"
              rel="noopener noreferrer">
              WhatsApp
            </Button>
          )}
        </Stack>

        <Divider />

        <Box>
          <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>
            Aulas concluídas no mês ({studentLessons.length})
          </Typography>
          {studentLessons.length === 0 ? (
            <Alert severity="warning" sx={{ py: 0.5 }}>
              Nenhuma aula registrada no detalhamento deste mês.
            </Alert>
          ) : (
            <TableContainer sx={{ maxHeight: 280, border: 1, borderColor: 'divider', borderRadius: 1 }}>
              <Table size="small" stickyHeader>
                <TableHead>
                  <TableRow>
                    <TableCell>Curso</TableCell>
                    <TableCell>#</TableCell>
                    <TableCell>Data</TableCell>
                    <TableCell>Tipo</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {studentLessons.map((lesson, idx) => (
                    <TableRow key={`${lesson.curso}-${lesson.aula}-${idx}`}>
                      <TableCell>{lesson.curso}</TableCell>
                      <TableCell>{lesson.aula}</TableCell>
                      <TableCell>{new Date(lesson.dataRegistro).toLocaleDateString('pt-BR')}</TableCell>
                      <TableCell>{lesson.tipoAula}</TableCell>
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

export default function PacotesAula({
  user,
  permissions,
  searchValue = '',
  realtimeEvent = null,
  showToast,
}) {
  const theme = useTheme();
  const colors = getColors(theme.palette.mode);
  const canManage = permissions?.canManageReposicoes ?? (user?.role === 'admin' || user?.role === 'manager');

  const today = new Date();
  const [franchises, setFranchises] = useState([]);
  const [franchiseId, setFranchiseId] = useState('');
  const [month, setMonth] = useState(today.getMonth() + 1);
  const [year, setYear] = useState(today.getFullYear());
  const [snapshot, setSnapshot] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [importingGestao, setImportingGestao] = useState(false);
  const [syncProgress, setSyncProgress] = useState(null);
  const [error, setError] = useState('');

  // Filtros e navegação de abas
  const [activeTab, setActiveTab] = useState('base');
  const [localSearch, setLocalSearch] = useState('');
  const [educatorFilter, setEducatorFilter] = useState('TODOS');
  const [orderBy, setOrderBy] = useState('aluno');
  const [orderDir, setOrderDir] = useState('asc');
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(25);

  // Modais e gavetas
  const [baseDialogOpen, setBaseDialogOpen] = useState(false);
  const [inglesDialogOpen, setInglesDialogOpen] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [reposicaoTarget, setReposicaoTarget] = useState(null);
  const gestaoFileRef = useRef(null);

  useEffect(() => {
    let active = true;
    api.getPacotesAulaFranquias()
      .then((items) => {
        if (!active) return;
        const list = items || [];
        setFranchises(list);
        if (list.length) setFranchiseId(String(list[0].codigoFranquia));
        else setFranchiseId('1');
      })
      .catch((requestError) => {
        if (active) setError(getErrorMessage(requestError, 'Não foi possível carregar as franquias.'));
      });
    return () => { active = false; };
  }, []);

  const loadSnapshot = useCallback(async () => {
    if (!franchiseId) {
      setSnapshot(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const result = await api.getPacotesAula({
        codigoFranquia: Number(franchiseId),
        mes: month,
        ano: year,
      });
      setSnapshot(result);
    } catch (requestError) {
      setSnapshot(null);
      if (requestError?.response?.status !== 404) {
        setError(getErrorMessage(requestError, 'Não foi possível consultar os pacotes deste período.'));
      }
    } finally {
      setLoading(false);
    }
  }, [franchiseId, month, year]);

  useEffect(() => {
    loadSnapshot();
  }, [loadSnapshot]);

  // Eventos em tempo real via Socket.IO
  useEffect(() => {
    if (!realtimeEvent) return;
    const sameTarget =
      Number(realtimeEvent.codigoFranquia) === Number(franchiseId) &&
      Number(realtimeEvent.mes) === Number(month) &&
      Number(realtimeEvent.ano) === Number(year);
    if (!sameTarget) return;

    if (realtimeEvent.type === 'progress') {
      setSyncProgress(realtimeEvent);
      if (realtimeEvent.stage === 'done') {
        setTimeout(() => setSyncProgress(null), 1500);
      }
    } else if (realtimeEvent.type === 'updated' && !refreshing) {
      loadSnapshot();
    }
  }, [realtimeEvent, franchiseId, month, year, refreshing, loadSnapshot]);

  const handleRefresh = async () => {
    setRefreshing(true);
    setSyncProgress({ percent: 5, message: 'Iniciando conexão com o MoveEdu…' });
    setError('');
    try {
      const result = await api.atualizarPacotesAula({
        codigoFranquia: Number(franchiseId),
        mes: month,
        ano: year,
      });
      setSnapshot(result);
      showToast?.('Pacotes e Base do Mês sincronizados com sucesso!', 'success');
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Não foi possível sincronizar pelo MoveEdu. A cópia anterior foi mantida.'));
    } finally {
      setRefreshing(false);
      setSyncProgress(null);
    }
  };

  const handleImportGestaoSheet = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;

    setImportingGestao(true);
    setError('');
    try {
      const formData = new FormData();
      files.forEach((f) => formData.append('files', f));
      formData.append('codigoFranquia', String(franchiseId || 1));
      formData.append('nomeFranquia', currentFranchiseName);
      formData.append('mes', String(month));
      formData.append('ano', String(year));

      const result = await api.importarPlanilhaGestaoPacotes(formData);
      setSnapshot(result);
      showToast?.('Aulas Concluídas (Gestão de Pacotes) atualizadas e cruzadas com a Base Fixa!', 'success');
    } catch (err) {
      setError(getErrorMessage(err, 'Não foi possível importar a planilha de Gestão de Pacotes.'));
    } finally {
      setImportingGestao(false);
    }
  };

  const currentFranchiseName = useMemo(() => {
    const found = franchises.find((f) => String(f.codigoFranquia) === String(franchiseId));
    return snapshot?.nomeFranquia || found?.nomeFranquia || `Franquia #${franchiseId || 1}`;
  }, [franchises, franchiseId, snapshot]);

  const allItems = useMemo(() => snapshot?.pacotesCompilado || [], [snapshot]);
  const resumo = snapshot?.resumo || {};
  const baseMensal = snapshot?.baseMensal || null;
  const availableTarget = snapshot?.qtdAulaDisponivelPadrao || 8;
  const currentWeek = snapshot?.numeroSemanaConsiderada || 4;

  // Contadores de abas operacionais
  const tabCounts = useMemo(() => {
    let base = 0;
    let atrasados = 0;
    let retencao = 0;
    let zerados = 0;
    let mantidos = 0;
    let concluidosPacote = 0;
    let ingles = 0;
    let novos = 0;

    for (const item of allItems) {
      if (item.alunoNovo === 'Sim') {
        novos += 1;
        continue;
      }
      if (!item.pertenceBaseFixa) continue;

      base += 1;
      if (item.pacoteValidoIngles) ingles += 1;
      if (item.qtdAulaRealizada >= 8) concluidosPacote += 1;
      if (item.qtdAulaRealizada === 0) zerados += 1;
      if ((item.deltaRetencao || 0) > 0) retencao += 1;
      if (item.movimentacaoMes === 'MANTIDO_CONCLUIDO' || item.movimentacaoMes === 'MANTIDO_CANCELADO') {
        mantidos += 1;
      }
      if (
        item.qtdAulaRealizada < availableTarget &&
        (item.aulaSemanalRealizada === 'Não' ||
          ['Abaixo do estimado', 'Muito abaixo do estimado', 'Não realizou aula no mês'].includes(item.estimativaConclusaoAulas))
      ) {
        atrasados += 1;
      }
    }

    return {
      base,
      atrasados,
      retencao,
      zerados,
      mantidos,
      concluidosPacote,
      ingles,
      novos,
      educadores: (snapshot?.porEducador || []).length,
    };
  }, [allItems, availableTarget, snapshot]);

  const combinedSearch = `${searchValue || ''} ${localSearch || ''}`.trim().toLocaleLowerCase('pt-BR');

  const filteredRows = useMemo(() => {
    const filtered = allItems.filter((item) => {
      if (activeTab === 'base' && !item.pertenceBaseFixa) return false;
      if (activeTab === 'novos' && item.alunoNovo !== 'Sim') return false;
      if (activeTab === 'ingles' && !item.pacoteValidoIngles) return false;
      if (activeTab === 'retencao' && (!item.pertenceBaseFixa || (item.deltaRetencao || 0) <= 0)) return false;
      if (activeTab === 'zerados' && (!item.pertenceBaseFixa || item.qtdAulaRealizada !== 0)) return false;
      if (activeTab === 'concluidos_pacote' && (!item.pertenceBaseFixa || item.qtdAulaRealizada < 8)) return false;
      if (
        activeTab === 'mantidos' &&
        (!item.pertenceBaseFixa || !['MANTIDO_CONCLUIDO', 'MANTIDO_CANCELADO'].includes(item.movimentacaoMes))
      ) {
        return false;
      }
      if (activeTab === 'atrasados') {
        if (!item.pertenceBaseFixa || item.qtdAulaRealizada >= availableTarget) return false;
        const atrasado =
          item.aulaSemanalRealizada === 'Não' ||
          ['Abaixo do estimado', 'Muito abaixo do estimado', 'Não realizou aula no mês'].includes(item.estimativaConclusaoAulas);
        if (!atrasado) return false;
      }

      if (educatorFilter !== 'TODOS' && item.educador !== educatorFilter) return false;

      if (combinedSearch) {
        const hay = [
          item.aluno,
          item.educador,
          item.formacao,
          item.cursos,
          item.contrato,
          item.statusContrato,
        ]
          .map((v) => String(v ?? '').toLocaleLowerCase('pt-BR'))
          .join(' ');
        if (!hay.includes(combinedSearch)) return false;
      }

      return true;
    });

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      if (orderBy === 'percentualPacote' || orderBy === 'qtdAulaRealizada') {
        cmp = (a.qtdAulaRealizada || 0) - (b.qtdAulaRealizada || 0);
      } else if (orderBy === 'presencas') {
        cmp = (a.porcentagemPresenca || 0) - (b.porcentagemPresenca || 0);
      } else if (orderBy === 'educador') {
        cmp = String(a.educador || '').localeCompare(String(b.educador || ''), 'pt-BR');
      } else if (orderBy === 'movimentacao') {
        cmp = String(a.movimentacaoMes || '').localeCompare(String(b.movimentacaoMes || ''), 'pt-BR');
      } else {
        cmp = String(a.aluno || '').localeCompare(String(b.aluno || ''), 'pt-BR');
      }
      return orderDir === 'asc' ? cmp : -cmp;
    });
  }, [allItems, activeTab, educatorFilter, combinedSearch, orderBy, orderDir, availableTarget]);

  useEffect(() => {
    setPage(0);
  }, [activeTab, educatorFilter, combinedSearch, month, year, franchiseId]);

  const handleSort = (column) => {
    if (orderBy === column) {
      setOrderDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setOrderBy(column);
      setOrderDir(column === 'percentualPacote' ? 'desc' : 'asc');
    }
  };

  const handleOpenReposicao = (item) => {
    const faltam = Math.max(0, 8 - (item.qtdAulaRealizada || 0));
    const aulasPorDia = item.aulasPorDia || 2;
    const faltasLiquidas = Math.max(0, (item.faltas || 0) - (item.reposicoes || 0));
    setSelectedStudent(null);
    setReposicaoTarget({
      nome: item.aluno,
      dia: inferDiaReposicao(item.diasAgendamento),
      categoria: faltasLiquidas > 0 ? 'FALTA' : 'COMPLEMENTAÇÃO',
      status: 'PENDENTE',
      horarioDetalhe: `${item.educador ? `Educador: ${item.educador}` : ''} · Rotina: ${aulasPorDia} aula(s)/dia`.replace(/^ · /, ''),
      obs: `Pacote ${MONTHS[month - 1]}/${year} · Contrato #${item.contrato} · Concluídas: ${item.qtdAulaRealizada}/8 (faltam ${faltam} aula(s))${faltasLiquidas > 0 ? ` · ${faltasLiquidas} falta(s) gerada(s) (1 por aula perdida)` : ''}`,
    });
  };

  const handleToggleStudentIngles = async (item) => {
    try {
      const updated = await api.configurarInglesPacotesAula({
        codigoFranquia: Number(franchiseId || 1),
        mes: month,
        ano: year,
        toggleContrato: Number(item.contrato),
        ehIngles: !item.ehIngles,
      });
      setSnapshot(updated);
      showToast?.(
        !item.ehIngles
          ? `${item.aluno} marcado como Formação Inglês (Pacote 100% válido)!`
          : `${item.aluno} removido da regra automática de Inglês.`,
        'success'
      );
    } catch (err) {
      showToast?.(getErrorMessage(err, 'Erro ao atualizar status de Inglês.'), 'error');
    }
  };

  const paginatedRows = useMemo(
    () => filteredRows.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage),
    [filteredRows, page, rowsPerPage]
  );

  const lastUpdated = snapshot?.ultimaSincronizacaoEm
    ? new Date(snapshot.ultimaSincronizacaoEm).toLocaleString('pt-BR')
    : null;

  const saldoSemana = resumo.saldoAulasSemana ?? 0;

  return (
    <Stack spacing={2.25}>
      {/* Cabeçalho e Ações */}
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: { xs: 'flex-start', md: 'center' },
          gap: 2,
          flexWrap: 'wrap',
        }}>
        <Box>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
            <Typography variant="h5" fontWeight={700}>
              Pacotes de Aula
            </Typography>
            <Chip
              size="small"
              icon={resumo.baseTravada ? <LockIcon sx={{ fontSize: '14px !important' }} /> : <LockOpenIcon sx={{ fontSize: '14px !important' }} />}
              label={resumo.baseTravada ? 'Base Fixa Ativa' : 'Base Dinâmica'}
              color={resumo.baseTravada ? 'success' : 'warning'}
              variant="outlined"
            />
          </Stack>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.3 }}>
            Base fixa no início do mês (Ativos + Inativos) · Concluídos/Cancelados permanecem na base · Alunos novos não entram na meta do mês.
          </Typography>
        </Box>

        {canManage && (
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            <input
              ref={gestaoFileRef}
              type="file"
              accept=".xlsx,.xls"
              multiple
              hidden
              onChange={handleImportGestaoSheet}
            />
            <Button
              variant="outlined"
              size="small"
              startIcon={resumo.baseTravada ? <LockIcon /> : <UploadFileIcon />}
              onClick={() => setBaseDialogOpen(true)}>
              {resumo.baseTravada ? 'Base do Dia 1º (Travada)' : '1º · Travar Base ("ativ")'}
            </Button>
            <Tooltip title="Configurar Educadores ou Contratos de Inglês (entram automaticamente como pacote 100% válido na porcentagem final)">
              <Button
                variant="outlined"
                size="small"
                color={(resumo.totalAusentesGestaoSemIngles || 0) > 0 ? 'warning' : 'primary'}
                startIcon={<TranslateIcon />}
                onClick={() => setInglesDialogOpen(true)}>
                Inglês 100% ({resumo.totalInglesBase ?? 0})
              </Button>
            </Tooltip>
            <Tooltip title="Consulta status dos contratos, telefones e faltas na API MoveEdu (preserva as Aulas Concluídas caso já tenham sido importadas do Gestão de Pacotes)">
              <Button
                variant="outlined"
                size="small"
                startIcon={refreshing ? <CircularProgress size={16} color="inherit" /> : <RefreshIcon />}
                disabled={!franchiseId || refreshing || loading}
                onClick={handleRefresh}>
                {refreshing ? 'Sincronizando…' : 'Complementar via API'}
              </Button>
            </Tooltip>
            <Tooltip title="Fonte oficial de Aulas Concluídas: exporte em Pedagógico → Gestão de Pacotes (.xlsx). Você também pode selecionar os 2 arquivos (Comercial Contrato + Gestão de Pacotes) de uma vez!">
              <Button
                variant="contained"
                size="small"
                disabled={importingGestao || refreshing}
                startIcon={importingGestao ? <CircularProgress size={16} color="inherit" /> : <UploadFileIcon />}
                onClick={() => gestaoFileRef.current?.click()}>
                {importingGestao ? 'Importando Gestão de Pacotes…' : 'Atualizar Aulas (Gestão de Pacotes)'}
              </Button>
            </Tooltip>
          </Stack>
        )}
      </Box>

      {/* Barra de progresso ao vivo da sincronização MoveEdu */}
      {(refreshing || syncProgress) && (
        <Card sx={{ borderColor: 'primary.main' }}>
          <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.75 }}>
              <Typography variant="body2" fontWeight={600}>
                {syncProgress?.message || 'Sincronizando contratos com o MoveEdu…'}
              </Typography>
              <Typography variant="caption" fontWeight={700}>
                {syncProgress?.percent ? `${syncProgress.percent}%` : ''}
              </Typography>
            </Box>
            <LinearProgress
              variant={syncProgress?.percent ? 'determinate' : 'indeterminate'}
              value={syncProgress?.percent || 0}
              sx={{ height: 6, borderRadius: 3 }}
            />
          </CardContent>
        </Card>
      )}

      {/* Barra de Filtros */}
      <Card>
        <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} alignItems={{ md: 'center' }} flexWrap="wrap" useFlexGap>
            {franchises.length > 0 ? (
              <FormControl size="small" sx={{ minWidth: 230 }}>
                <InputLabel>Franquia</InputLabel>
                <Select value={franchiseId} label="Franquia" onChange={(e) => setFranchiseId(e.target.value)}>
                  {franchises.map((item) => (
                    <MenuItem key={item.codigoFranquia} value={String(item.codigoFranquia)}>
                      {item.nomeFranquia} · #{item.codigoFranquia}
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
                sx={{ width: 170 }}
              />
            )}

            <FormControl size="small" sx={{ minWidth: 145 }}>
              <InputLabel>Mês</InputLabel>
              <Select value={month} label="Mês" onChange={(e) => setMonth(Number(e.target.value))}>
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

            <FormControl size="small" sx={{ minWidth: 200 }}>
              <InputLabel>Educador</InputLabel>
              <Select value={educatorFilter} label="Educador" onChange={(e) => setEducatorFilter(e.target.value)}>
                <MenuItem value="TODOS">Todos os educadores</MenuItem>
                {(snapshot?.educadoresDisponiveis || []).map((ed) => (
                  <MenuItem key={ed} value={ed}>{ed}</MenuItem>
                ))}
              </Select>
            </FormControl>

            <TextField
              size="small"
              label="Buscar aluno, contrato ou curso"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              sx={{ flex: 1, minWidth: 210 }}
            />
          </Stack>

          {/* Faixa de transparência da Base Fixa */}
          {snapshot && (
            <Box
              sx={{
                mt: 1.75,
                pt: 1.5,
                borderTop: 1,
                borderColor: 'divider',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 1,
              }}>
              <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                <Chip
                  size="small"
                  color={snapshot.fonteAulas === 'GESTAO_PACOTES' ? 'success' : 'warning'}
                  label={
                    snapshot.fonteAulas === 'GESTAO_PACOTES'
                      ? 'Aulas Concluídas: Gestão de Pacotes (Oficial)'
                      : 'Aulas: Estimativa por Frequência (importe o Gestão de Pacotes p/ aulas concluídas exatas)'
                  }
                />
                <Chip
                  size="small"
                  color="primary"
                  variant="outlined"
                  label={`Base: ${ORIGEM_BASE_LABELS[resumo.origemBase] || 'Automática'}`}
                />
                <Chip
                  size="small"
                  variant="outlined"
                  label={`Ativos na Base: ${resumo.totalAtivosAtuaisNaBase ?? 0}`}
                />
                <Chip
                  size="small"
                  variant="outlined"
                  color="warning"
                  label={`Inativos na Base: ${resumo.totalInativosAtuaisNaBase ?? 0}`}
                />
                {(resumo.totalMantidosSaidaMes ?? 0) > 0 && (
                  <Tooltip title="Alunos que concluíram ou cancelaram ao longo do mês e continuam contando na Base Fixa até o último dia do mês.">
                    <Chip
                      size="small"
                      variant="outlined"
                      color="info"
                      label={`Concluídos/Cancelados mantidos: ${resumo.totalMantidosSaidaMes} (${resumo.totalConcluidosMantidos || 0} concl. / ${resumo.totalCanceladosMantidos || 0} canc.)`}
                    />
                  </Tooltip>
                )}
                {(resumo.totalInglesBase ?? 0) > 0 && (
                  <Tooltip title="Alunos de Inglês na Base Fixa já contam automaticamente com pacote 100% válido (8/8) na porcentagem final.">
                    <Chip
                      size="small"
                      variant="outlined"
                      color="success"
                      icon={<TranslateIcon sx={{ fontSize: '14px !important' }} />}
                      label={`Inglês 100% válidos: ${resumo.totalInglesBase}`}
                    />
                  </Tooltip>
                )}
                {(resumo.totalAusentesGestaoSemIngles ?? 0) > 0 && canManage && (
                  <Chip
                    size="small"
                    color="warning"
                    onClick={() => setInglesDialogOpen(true)}
                    label={`${resumo.totalAusentesGestaoSemIngles} ativo(s) fora do Gestão de Pacotes · Clique se forem Inglês`}
                  />
                )}
                {(resumo.totalAlunosNovos ?? 0) > 0 && (
                  <Tooltip title="Matriculados dentro deste mês — ficam fora da contagem da Base atual e entram no próximo mês.">
                    <Chip
                      size="small"
                      variant="outlined"
                      sx={{ borderColor: '#A855F7', color: '#A855F7' }}
                      label={`Alunos Novos (fora da base): ${resumo.totalAlunosNovos}`}
                    />
                  </Tooltip>
                )}
              </Stack>

              <Typography variant="caption" color="text.secondary">
                {lastUpdated ? `Última atualização de aulas: ${lastUpdated}` : 'Aulas ainda não sincronizadas neste mês'}
              </Typography>
            </Box>
          )}
        </CardContent>
      </Card>

      {error && <Alert severity="error">{error}</Alert>}
      {loading && <Box sx={{ py: 5, textAlign: 'center' }}><CircularProgress /></Box>}

      {!loading && !snapshot && !error && (
        <Card>
          <CardContent sx={{ p: 4, textAlign: 'center' }}>
            <SchoolIcon sx={{ fontSize: 46, color: 'primary.main', mb: 1 }} />
            <Typography variant="h6" fontWeight={700} gutterBottom>
              Nenhum dado carregado para {MONTHS[month - 1]} de {year}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 650, mx: 'auto', mb: 2.5 }}>
              1º Trave a <strong>Base Fixa do Dia 1º</strong> (planilha de <em>Comercial → Contrato</em> filtrada por &quot;ativ&quot;) e 2º Atualize as <strong>Aulas Concluídas</strong> com a planilha de <em>Pedagógico → Gestão de Pacotes</em> (você também pode selecionar as duas planilhas juntas de uma só vez!).
            </Typography>
            {canManage && (
              <Stack direction="row" spacing={1.5} justifyContent="center" flexWrap="wrap">
                <Button variant="contained" startIcon={<UploadFileIcon />} onClick={() => gestaoFileRef.current?.click()}>
                  Importar Gestão de Pacotes (.xlsx)
                </Button>
                <Button variant="outlined" startIcon={<LockIcon />} onClick={() => setBaseDialogOpen(true)}>
                  Definir / Travar Base do Dia 1º
                </Button>
                <Button variant="outlined" startIcon={<RefreshIcon />} onClick={handleRefresh}>
                  Complementar via API MoveEdu
                </Button>
              </Stack>
            )}
          </CardContent>
        </Card>
      )}

      {snapshot && !loading && (
        <>
          {/* 4 Cards Estratégicos da Regra do Pacote */}
          <Grid container spacing={1.75}>
            <Grid item xs={12} sm={6} lg={3}>
              <KpiCard
                icon={<GroupsIcon />}
                label="Base Fixa do Mês"
                value={resumo.totalBaseFixa ?? 0}
                color={colors.primaryLight}
                sub={`${resumo.totalAtivosInicio ?? 0} ativos + ${resumo.totalInativosInicio ?? 0} inativos no início · Meta total: ${resumo.totalAulasMetaMes ?? 0} aulas`}
              />
            </Grid>
            <Grid item xs={12} sm={6} lg={3}>
              <KpiCard
                icon={<TrendingUpIcon />}
                label="% Pacote da Base (Oficial)"
                value={`${resumo.percentualPacoteBase ?? 0}%`}
                color={
                  (resumo.percentualPacoteBase ?? 0) >= (resumo.percentualEsperadoSemana ?? 100)
                    ? colors.sim
                    : colors.pendente
                }
                progress={resumo.percentualPacoteBase ?? 0}
                sub={`${resumo.totalAulasPacoteBase ?? 0} de ${resumo.totalAulasMetaMes ?? 0} aulas da base realizadas${(resumo.totalAulasExtrasBase || 0) > 0 ? ` (+${resumo.totalAulasExtrasBase} extras)` : ''}`}
              />
            </Grid>
            <Grid item xs={12} sm={6} lg={3}>
              <KpiCard
                icon={<EmojiEventsIcon />}
                label={`Ritmo · Semana ${currentWeek} de 4`}
                value={`${resumo.percentualEsperadoSemana ?? 100}%`}
                color={saldoSemana >= 0 ? colors.sim : colors.secondary}
                sub={
                  saldoSemana >= 0
                    ? `Esperado hoje: ${availableTarget}/8 aulas · +${saldoSemana} aulas acima do ritmo semanal`
                    : `Esperado hoje: ${availableTarget}/8 aulas · Faltam ${Math.abs(saldoSemana)} aulas p/ alcançar a semana (e ${resumo.faltamPara80Pct ?? 0} p/ 80%)`
                }
              />
            </Grid>
            <Grid item xs={12} sm={6} lg={3}>
              <KpiCard
                icon={(resumo.totalAtrasadosSemana ?? 0) > 0 ? <WarningAmberIcon /> : <CheckCircleIcon />}
                label="Pacotes 8/8 vs Atenção"
                value={`${resumo.totalPacotesConcluidos8Aulas ?? 0}`}
                color={(resumo.totalAtrasadosSemana ?? 0) > 0 ? colors.pendente : colors.sim}
                sub={`${resumo.totalAtrasadosSemana ?? 0} atrasados na semana · ${resumo.totalSemAulaNoMes ?? 0} zerados (0 aulas no mês)`}
              />
            </Grid>
          </Grid>

          {/* Navegação de Abas Operacionais */}
          <Card>
            <Box sx={{ borderBottom: 1, borderColor: 'divider', px: 1.5, pt: 0.5 }}>
              <Tabs
                value={activeTab}
                onChange={(_e, next) => setActiveTab(next)}
                variant="scrollable"
                scrollButtons="auto">
                <Tab value="base" label={`Base do Mês (${tabCounts.base})`} />
                <Tab value="atrasados" label={`Atrasados na Semana (${tabCounts.atrasados})`} />
                <Tab value="retencao" label={`Retenção · Presença s/ Aula (${tabCounts.retencao})`} />
                <Tab value="zerados" label={`Zerados · 0 Aulas (${tabCounts.zerados})`} />
                <Tab value="mantidos" label={`Concluídos/Cancelados na Base (${tabCounts.mantidos})`} />
                <Tab value="concluidos_pacote" label={`Pacote 100% · 8/8 (${tabCounts.concluidosPacote})`} />
                <Tab
                  value="ingles"
                  icon={<TranslateIcon sx={{ fontSize: 16 }} />}
                  iconPosition="start"
                  label={`Formações Inglês (${tabCounts.ingles})`}
                />
                <Tab
                  value="novos"
                  icon={<PersonAddAlt1Icon sx={{ fontSize: 17 }} />}
                  iconPosition="start"
                  label={`Alunos Novos · Fora da Base (${tabCounts.novos})`}
                />
                <Tab value="educadores" label={`Meta por Educador (${tabCounts.educadores})`} />
              </Tabs>
            </Box>

            {activeTab === 'novos' && (
              <Alert severity="info" sx={{ borderRadius: 0 }}>
                <strong>Regra de Alunos Novos:</strong> Estes alunos entraram em {MONTHS[month - 1]}/{year}. Eles aparecem aqui para acompanhamento de boas-vindas, mas <strong>não entram na Base Fixa nem na % de Pacote deste mês</strong> (entrarão na base do próximo mês).
              </Alert>
            )}

            {activeTab === 'mantidos' && (
              <Alert severity="info" sx={{ borderRadius: 0 }}>
                <strong>Regra de Permanência na Base:</strong> Estes alunos estavam na base do início do mês e foram <strong>Concluídos</strong> ou <strong>Cancelados</strong> ao longo de {MONTHS[month - 1]}/{year}. Eles permanecem na contagem da Base Fixa até o fechamento do mês.
              </Alert>
            )}

            {activeTab === 'retencao' && (
              <Alert severity="warning" sx={{ borderRadius: 0 }}>
                <strong>Compareceu no seu dia mas não concluiu as 2 aulas:</strong> Quando o aluno vai à unidade no seu dia, o correto é concluir as <strong>2 aulas</strong> (salvo perfil de 1 aula/dia ou 3+ agendamentos). Estes alunos tiveram mais presenças lançadas do que aulas concluídas ({resumo.totalAulasRetidasBase || 0} aula(s) não concluídas em sala).
              </Alert>
            )}

            {activeTab === 'ingles' && (
              <Alert severity="success" sx={{ borderRadius: 0 }}>
                <strong>Regra de Inglês:</strong> Alunos da Base Fixa com formações em Inglês entram automaticamente como <strong>pacote 100% válido (8/8 aulas)</strong> na porcentagem final do mês.
              </Alert>
            )}

            {/* Visão Ranking por Educador */}
            {activeTab === 'educadores' ? (
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Educador</TableCell>
                      <TableCell align="right">Base Fixa</TableCell>
                      <TableCell>Progresso do Pacote (Base)</TableCell>
                      <TableCell align="right">Pacotes 8/8</TableCell>
                      <TableCell align="right">Atrasados</TableCell>
                      <TableCell align="right">Zerados (0)</TableCell>
                      <TableCell align="right">Concl./Canc. Mantidos</TableCell>
                      <TableCell align="right">Novos (Fora)</TableCell>
                      <TableCell align="right">Ação</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {(snapshot.porEducador || []).map((ed) => (
                      <TableRow key={ed.educador} hover>
                        <TableCell>
                          <Typography variant="body2" fontWeight={700}>{ed.educador}</Typography>
                        </TableCell>
                        <TableCell align="right">
                          <Typography variant="body2" fontWeight={700}>{ed.totalBase}</Typography>
                          <Typography variant="caption" color="text.secondary">
                            {ed.ativosBase} atv · {ed.inativosBase} inat
                          </Typography>
                        </TableCell>
                        <TableCell sx={{ minWidth: 200 }}>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <Box sx={{ flex: 1 }}>
                              <LinearProgress
                                variant="determinate"
                                value={Math.min(100, ed.percentualPacote)}
                                sx={{
                                  height: 7,
                                  borderRadius: 4,
                                  '& .MuiLinearProgress-bar': {
                                    bgcolor: ed.percentualPacote >= (resumo.percentualEsperadoSemana || 75) ? '#10B981' : '#F59E0B',
                                  },
                                }}
                              />
                            </Box>
                            <Typography variant="body2" fontWeight={700} sx={{ minWidth: 52, fontFamily: '"IBM Plex Mono", monospace' }}>
                              {ed.percentualPacote}%
                            </Typography>
                          </Box>
                          <Typography variant="caption" color="text.secondary">
                            {ed.aulasRealizadasBase} / {ed.aulasMetaBase} aulas da base
                          </Typography>
                        </TableCell>
                        <TableCell align="right">
                          <Chip size="small" color="success" variant="outlined" label={ed.concluidos8Aulas} />
                        </TableCell>
                        <TableCell align="right">
                          <Chip
                            size="small"
                            color={ed.atrasados > 0 ? 'warning' : 'default'}
                            variant="outlined"
                            label={ed.atrasados}
                          />
                        </TableCell>
                        <TableCell align="right">
                          <Chip
                            size="small"
                            color={ed.zerados > 0 ? 'error' : 'default'}
                            variant="outlined"
                            label={ed.zerados}
                          />
                        </TableCell>
                        <TableCell align="right">{ed.mantidosConcluidosCancelados}</TableCell>
                        <TableCell align="right">{ed.alunosNovos}</TableCell>
                        <TableCell align="right">
                          <Button
                            size="small"
                            onClick={() => {
                              setEducatorFilter(ed.educador);
                              setActiveTab('base');
                            }}>
                            Ver carteira
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            ) : (
              <>
                <TableContainer sx={{ maxHeight: 640 }}>
                  <Table stickyHeader size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>
                          <TableSortLabel
                            active={orderBy === 'aluno'}
                            direction={orderBy === 'aluno' ? orderDir : 'asc'}
                            onClick={() => handleSort('aluno')}>
                            Aluno / Contrato
                          </TableSortLabel>
                        </TableCell>
                        <TableCell>
                          <TableSortLabel
                            active={orderBy === 'movimentacao'}
                            direction={orderBy === 'movimentacao' ? orderDir : 'asc'}
                            onClick={() => handleSort('movimentacao')}>
                            Situação na Base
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
                            <TableCell sx={{ minWidth: 165 }}>
                          <TableSortLabel
                            active={orderBy === 'percentualPacote'}
                            direction={orderBy === 'percentualPacote' ? orderDir : 'asc'}
                            onClick={() => handleSort('percentualPacote')}>
                            Aulas Concluídas (Meta 8)
                          </TableSortLabel>
                        </TableCell>
                        <TableCell>
                          <TableSortLabel
                            active={orderBy === 'presencas'}
                            direction={orderBy === 'presencas' ? orderDir : 'asc'}
                            onClick={() => handleSort('presencas')}>
                            Frequência
                          </TableSortLabel>
                        </TableCell>
                        <TableCell>Agendamento</TableCell>
                        <TableCell>Ritmo na Semana</TableCell>
                        <TableCell align="right">Ações</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {paginatedRows.map((item) => {
                        const estColor = getEstimativaColor(item.estimativaConclusaoAulas);
                        const waPhone = cleanPhoneForWhatsApp(item.telefoneAluno || item.telefoneResponsavel);

                        return (
                          <TableRow
                            key={`${item.contratoCurso}-${item.contrato}`}
                            hover
                            sx={{ cursor: 'pointer' }}
                            onClick={() => setSelectedStudent(item)}>
                            <TableCell>
                              <Typography variant="body2" fontWeight={700}>
                                {item.aluno}
                              </Typography>
                              <Typography variant="caption" color="text.secondary">
                                #{item.contrato} · {item.formacao || 'Contrato'}
                              </Typography>
                            </TableCell>
                            <TableCell>
                              <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
                                <MovimentacaoBadge code={item.movimentacaoMes} />
                                {item.pacoteValidoIngles && (
                                  <Chip
                                    size="small"
                                    icon={<TranslateIcon sx={{ fontSize: '13px !important' }} />}
                                    label="Inglês · 100%"
                                    color="success"
                                    sx={{ height: 22 }}
                                  />
                                )}
                              </Stack>
                            </TableCell>
                            <TableCell>
                              <Typography variant="body2" noWrap sx={{ maxWidth: 180 }}>
                                {item.educador}
                              </Typography>
                            </TableCell>
                            <TableCell>
                              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                <Box sx={{ flex: 1, minWidth: 64 }}>
                                  <LinearProgress
                                    variant="determinate"
                                    value={Math.min(100, item.percentualPacote || 0)}
                                    sx={{
                                      height: 6,
                                      borderRadius: 3,
                                      '& .MuiLinearProgress-bar': {
                                        bgcolor:
                                          item.percentualPacote >= 100
                                            ? '#10B981'
                                            : item.qtdAulaRealizada >= availableTarget
                                              ? '#38BDF8'
                                              : '#F59E0B',
                                      },
                                    }}
                                  />
                                </Box>
                                <Typography variant="body2" fontWeight={700} sx={{ fontFamily: '"IBM Plex Mono", monospace', whiteSpace: 'nowrap' }}>
                                  {item.qtdAulaRealizada}/8
                                </Typography>
                                <Chip
                                  size="small"
                                  label={`${item.percentualPacote}%`}
                                  color={item.percentualPacote >= 100 ? 'success' : 'default'}
                                  variant="outlined"
                                  sx={{ height: 20 }}
                                />
                              </Box>
                              {item.qtdAulaExtra > 0 && (
                                <Typography variant="caption" color="success.main">
                                  +{item.qtdAulaExtra} aula(s) extra
                                </Typography>
                              )}
                            </TableCell>
                            <TableCell sx={{ whiteSpace: 'nowrap' }}>
                              <Stack direction="row" spacing={0.75} alignItems="center">
                                <Typography variant="body2">
                                  {item.presencas}P / <Tooltip title={item.faltas > 0 ? `${item.faltas} falta(s) gerada(s) (1 falta para cada aula perdida)` : 'Sem faltas'}><Box component="span" sx={{ color: item.faltas > 0 ? 'error.main' : 'inherit', fontWeight: item.faltas > 0 ? 700 : 400 }}>{item.faltas}F</Box></Tooltip>
                                  {item.reposicoes > 0 ? ` / ${item.reposicoes}R` : ''}
                                </Typography>
                                {(item.deltaRetencao || 0) > 0 && (
                                  <Tooltip title={`Foi no seu dia (${item.presencas}P), onde o correto é concluir ${item.aulasPorDia || 2} aula(s)/ida, mas concluiu apenas ${item.qtdAulaRealizadaTotal ?? item.qtdAulaRealizada} aula(s).`}>
                                    <Chip
                                      size="small"
                                      label={`Sem concluir -${item.deltaRetencao}`}
                                      sx={{
                                        height: 19,
                                        bgcolor: 'rgba(168, 85, 247, 0.14)',
                                        color: '#A855F7',
                                        border: '1px solid rgba(168, 85, 247, 0.35)',
                                      }}
                                    />
                                  </Tooltip>
                                )}
                              </Stack>
                              <Typography variant="caption" color="text.secondary">
                                {item.porcentagemPresenca}% presença
                              </Typography>
                            </TableCell>
                            <TableCell sx={{ maxWidth: 195 }}>
                              <Typography variant="caption" sx={{ display: 'block', fontFamily: 'inherit' }} noWrap>
                                {item.diasAgendamento || (item.pacoteValidoIngles ? 'Turma Inglês' : 'Sem agendamento')}
                              </Typography>
                              <Stack direction="row" spacing={0.5} alignItems="center" flexWrap="wrap" sx={{ mt: 0.25 }}>
                                <Chip
                                  size="small"
                                  variant="outlined"
                                  color={item.tipoRotina === 'MAIS_AGENDAMENTOS' ? 'info' : item.tipoRotina === 'UMA_AULA_POR_DIA' ? 'warning' : 'default'}
                                  label={item.labelRotina || '2 aulas/dia'}
                                  sx={{ height: 18, fontSize: '0.62rem' }}
                                />
                                {!item.pacoteValidoIngles && (item.idasRestantesPacote || 0) > 0 && (
                                  <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.65rem' }}>
                                    · faltam ~{item.idasRestantesPacote} ida(s)
                                  </Typography>
                                )}
                              </Stack>
                            </TableCell>
                            <TableCell>
                              <Chip
                                size="small"
                                label={item.estimativaConclusaoAulas || '-'}
                                sx={{
                                  bgcolor: `${estColor}1F`,
                                  color: estColor,
                                  border: `1px solid ${estColor}44`,
                                  height: 22,
                                }}
                              />
                            </TableCell>
                            <TableCell align="right" onClick={(e) => e.stopPropagation()}>
                              <Stack direction="row" spacing={0.5} justifyContent="flex-end">
                                {waPhone && (
                                  <Tooltip title="Chamar no WhatsApp">
                                    <IconButton
                                      size="small"
                                      color="success"
                                      component="a"
                                      href={`https://wa.me/${waPhone}`}
                                      target="_blank"
                                      rel="noopener noreferrer">
                                      <WhatsAppIcon fontSize="small" />
                                    </IconButton>
                                  </Tooltip>
                                )}
                                {canManage && item.pertenceBaseFixa && (
                                  <Tooltip title={item.ehIngles ? 'Remover marcação de Formação Inglês' : 'Marcar como Formação Inglês (Pacote 100% válido)'}>
                                    <IconButton
                                      size="small"
                                      color={item.ehIngles ? 'success' : 'default'}
                                      onClick={() => handleToggleStudentIngles(item)}>
                                      <TranslateIcon fontSize="small" />
                                    </IconButton>
                                  </Tooltip>
                                )}
                                {canManage && !item.pacoteValidoIngles && (
                                  <Tooltip title="Criar Reposição para fechar pacote">
                                    <IconButton
                                      size="small"
                                      color="primary"
                                      onClick={() => handleOpenReposicao(item)}>
                                      <AddTaskIcon fontSize="small" />
                                    </IconButton>
                                  </Tooltip>
                                )}
                                <Tooltip title="Ver histórico de aulas no mês">
                                  <IconButton size="small" onClick={() => setSelectedStudent(item)}>
                                    <VisibilityIcon fontSize="small" />
                                  </IconButton>
                                </Tooltip>
                              </Stack>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                      {!paginatedRows.length && (
                        <TableRow>
                          <TableCell colSpan={8} align="center" sx={{ py: 4 }}>
                            <Typography variant="body2" color="text.secondary">
                              Nenhum aluno encontrado para este recorte/filtro.
                            </Typography>
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </TableContainer>

                <TablePagination
                  component="div"
                  count={filteredRows.length}
                  page={page}
                  onPageChange={(_e, nextPage) => setPage(nextPage)}
                  rowsPerPage={rowsPerPage}
                  onRowsPerPageChange={(e) => {
                    setRowsPerPage(parseInt(e.target.value, 10));
                    setPage(0);
                  }}
                  rowsPerPageOptions={[15, 25, 50, 100]}
                  labelRowsPerPage="Linhas:"
                  labelDisplayedRows={({ from, to, count }) => `${from}–${to} de ${count}`}
                />
              </>
            )}
          </Card>
        </>
      )}

      {/* Modal de Configuração / Congelamento da Base Fixa */}
      <BaseConfigDialog
        open={baseDialogOpen}
        onClose={() => setBaseDialogOpen(false)}
        franchiseId={franchiseId}
        franchiseName={currentFranchiseName}
        month={month}
        year={year}
        baseMensal={baseMensal}
        hasSnapshot={Boolean(snapshot?.pacotesCompilado?.length)}
        onSuccess={(updatedSnapshot) => setSnapshot(updatedSnapshot)}
        showToast={showToast}
      />

      {/* Modal de Formações em Inglês */}
      <InglesConfigDialog
        open={inglesDialogOpen}
        onClose={() => setInglesDialogOpen(false)}
        franchiseId={franchiseId}
        month={month}
        year={year}
        educators={snapshot?.educadoresDisponiveis || []}
        allItems={allItems}
        franquiaConfig={snapshot?.franquiaConfig}
        onSuccess={(updatedSnapshot) => setSnapshot(updatedSnapshot)}
        showToast={showToast}
      />

      {/* Gaveta de Detalhes do Aluno */}
      <StudentDetailDrawer
        item={selectedStudent}
        detailedLessons={snapshot?.pacotesDetalhado}
        monthName={MONTHS[month - 1]}
        year={year}
        canManage={canManage}
        onClose={() => setSelectedStudent(null)}
        onCreateReposicao={handleOpenReposicao}
      />

      {/* Integração rápida com Reposições do RepoSys */}
      <NewReposicaoDialog
        open={Boolean(reposicaoTarget)}
        initialData={reposicaoTarget}
        onClose={() => setReposicaoTarget(null)}
        onCreated={() => {
          setReposicaoTarget(null);
          showToast?.('Reposição criada com sucesso a partir do painel de Pacotes!', 'success');
        }}
      />
    </Stack>
  );
}
