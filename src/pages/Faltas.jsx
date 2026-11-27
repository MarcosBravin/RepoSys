import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  FormHelperText,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import AddIcon from '@mui/icons-material/Add';
import AssignmentTurnedInIcon from '@mui/icons-material/AssignmentTurnedIn';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import VisibilityIcon from '@mui/icons-material/Visibility';
import FilterListIcon from '@mui/icons-material/FilterList';
import {
  api,
  buildHorarioLabel,
  CATEGORIA_CONFIG,
  DIAS,
  FALTA_STATUS_CONFIG,
  getErrorMessage,
  inferDiaFromDateValue,
  STATUS_CONFIG,
} from '../services/api';
import { getColors } from '../theme/theme';

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

const EMPTY_FORM = {
  nome: '',
  motivo: '',
  obs: '',
  data: '',
  hora: '',
  dia: 'SEGUNDA',
  status: 'ABERTA',
  precisaReposicao: true,
};

const EMPTY_REPOSICAO_FORM = {
  data: '',
  hora: '',
  horarioDetalhe: '',
  dia: 'SEGUNDA',
  status: 'PENDENTE',
  categoria: 'FALTA',
};

function FaltaStatusChip({ status }) {
  const config = FALTA_STATUS_CONFIG[status] || FALTA_STATUS_CONFIG.ABERTA;
  return (
    <Chip
      size="small"
      label={config.label}
      sx={{
        bgcolor: config.bg,
        color: config.color,
        border: `1px solid ${config.color}33`,
      }}
    />
  );
}

function formatDateTime(item) {
  return [item.data, item.hora].filter(Boolean).join(' ').trim() || '-';
}

function FaltaDialog({ open, onClose, onSaved, item }) {
  const isEditing = Boolean(item);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) {
      setForm(EMPTY_FORM);
      setSaving(false);
      setError('');
      return;
    }

    if (item) {
      setForm({
        nome: item.nome || '',
        motivo: item.motivo || '',
        obs: item.obs || '',
        data: item.data || '',
        hora: item.hora || '',
        dia: item.dia || 'SEGUNDA',
        status: item.status || 'ABERTA',
        precisaReposicao: Boolean(item.precisa_reposicao),
      });
    } else {
      setForm(EMPTY_FORM);
    }
  }, [open, item]);

  const handleSave = async () => {
    if (!form.nome.trim()) {
      setError('Informe o nome do aluno.');
      return;
    }

    setSaving(true);
    setError('');

    try {
      const payload = {
        ...form,
        dia: inferDiaFromDateValue(form.data) || form.dia,
      };

      const saved = isEditing
        ? await api.updateFalta(item.id, payload)
        : await api.createFalta(payload);

      onSaved(saved, isEditing);
      onClose();
    } catch (err) {
      setError(getErrorMessage(err, 'Nao foi possivel salvar a falta.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{isEditing ? 'Editar falta' : 'Nova falta'}</DialogTitle>
      <DialogContent>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <Stack spacing={2} sx={{ pt: 1 }}>
          <TextField
            label="Aluno"
            value={form.nome}
            onChange={(event) => setForm((current) => ({ ...current, nome: event.target.value }))}
            fullWidth
            size="small"
          />
          <TextField
            label="Motivo"
            value={form.motivo}
            onChange={(event) => setForm((current) => ({ ...current, motivo: event.target.value }))}
            fullWidth
            size="small"
            placeholder="Ex: consulta, viagem, indisponibilidade"
          />
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              label="Data"
              type="date"
              value={form.data}
              onChange={(event) => {
                const nextDate = event.target.value;
                setForm((current) => ({
                  ...current,
                  data: nextDate,
                  dia: inferDiaFromDateValue(nextDate) || current.dia,
                }));
              }}
              fullWidth
              size="small"
              InputLabelProps={{ shrink: true }}
            />
            <TextField
              label="Hora"
              type="time"
              value={form.hora}
              onChange={(event) => setForm((current) => ({ ...current, hora: event.target.value }))}
              fullWidth
              size="small"
              InputLabelProps={{ shrink: true }}
            />
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <FormControl size="small" fullWidth>
              <InputLabel>Dia</InputLabel>
              <Select
                value={form.dia}
                label="Dia"
                disabled={Boolean(form.data)}
                onChange={(event) => setForm((current) => ({ ...current, dia: event.target.value }))}
              >
                {DIAS.map((dia) => <MenuItem key={dia} value={dia}>{dia}</MenuItem>)}
              </Select>
              <FormHelperText>
                {form.data ? 'Dia definido pela data.' : 'Selecione manualmente se nao houver data.'}
              </FormHelperText>
            </FormControl>
            <FormControl size="small" fullWidth>
              <InputLabel>Status</InputLabel>
              <Select
                value={form.status}
                label="Status"
                onChange={(event) => setForm((current) => ({ ...current, status: event.target.value }))}
              >
                {Object.entries(FALTA_STATUS_CONFIG).map(([key, value]) => (
                  <MenuItem key={key} value={key}>{value.label}</MenuItem>
                ))}
              </Select>
            </FormControl>
          </Stack>
          <TextField
            label="Observacao"
            value={form.obs}
            onChange={(event) => setForm((current) => ({ ...current, obs: event.target.value }))}
            fullWidth
            size="small"
            multiline
            rows={3}
          />
          <FormControlLabel
            control={(
              <Checkbox
                checked={form.precisaReposicao}
                onChange={(event) => setForm((current) => ({ ...current, precisaReposicao: event.target.checked }))}
              />
            )}
            label="Esta falta pode gerar reposicao"
          />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} variant="outlined">Cancelar</Button>
        <Button onClick={handleSave} variant="contained" disabled={saving}>
          {saving ? 'Salvando...' : (isEditing ? 'Salvar' : 'Criar falta')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function FaltaDetailsDialog({ item, onClose, onEdit, onDeleted, permissions }) {
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!item) {
      setError('');
      setDeleting(false);
    }
  }, [item]);

  if (!item) return null;

  const isMoveEdu = item.origem === 'MOVEEDU';

  const handleDelete = async () => {
    setDeleting(true);
    setError('');
    try {
      await api.removeFalta(item.id);
      onDeleted(item.id);
      onClose();
    } catch (err) {
      setError(getErrorMessage(err, 'Nao foi possivel excluir a falta.'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Dialog open={Boolean(item)} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Falta #{item.id}</DialogTitle>
      <DialogContent>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <Stack spacing={1.5} sx={{ pt: 1 }}>
          <Typography variant="h6" fontWeight={700}>{item.nome}</Typography>
          <Stack direction="row" spacing={1} flexWrap="wrap">
            <FaltaStatusChip status={item.status} />
            {isMoveEdu && <Chip size="small" color="primary" variant="outlined" label={`MoveEdu · franquia ${item.codigo_franquia}`} />}
            <Chip
              size="small"
              label={isMoveEdu
                ? (item.status === 'REPOSICAO_CRIADA' ? 'Reposição vinculada no MoveEdu' : 'Importada · somente leitura')
                : (item.precisa_reposicao ? 'Com reposicao' : 'Sem reposicao')}
              color={isMoveEdu ? (item.status === 'REPOSICAO_CRIADA' ? 'success' : 'default') : (item.precisa_reposicao ? 'warning' : 'default')}
            />
            <Chip size="small" label={item.dia || '-'} />
          </Stack>
          <Typography variant="body2" color="text.secondary">
            Data e hora: {formatDateTime(item)}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Motivo: {item.motivo || '-'}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Observacao: {item.obs || '-'}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Reposicao vinculada: {item.reposicao_id || '-'}
          </Typography>
          {isMoveEdu && <Alert severity="info">Registro sincronizado do MoveEdu. Atualize os dados pelo botão da seção Pacotes de Aula.</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2, justifyContent: 'space-between' }}>
        <Box>
          {permissions?.canManageReposicoes && !isMoveEdu && (
            <Button startIcon={<EditIcon />} onClick={() => onEdit(item)}>
              Editar
            </Button>
          )}
        </Box>
        <Stack direction="row" spacing={1}>
          <Button onClick={onClose} variant="outlined">Fechar</Button>
          {permissions?.canManageReposicoes && !isMoveEdu && (
            <Button color="error" variant="contained" startIcon={<DeleteIcon />} onClick={handleDelete} disabled={deleting}>
              {deleting ? 'Excluindo...' : 'Excluir'}
            </Button>
          )}
        </Stack>
      </DialogActions>
    </Dialog>
  );
}

function CreateReposicaoFromFaltasDialog({ open, onClose, selectedCount, onConfirm, saving }) {
  const [form, setForm] = useState(EMPTY_REPOSICAO_FORM);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) {
      setForm(EMPTY_REPOSICAO_FORM);
      setError('');
    }
  }, [open]);

  const handleConfirm = async () => {
    const diaResolvido = inferDiaFromDateValue(form.data) || form.dia;
    if (!diaResolvido) {
      setError('Informe o dia ou a data em que a reposicao sera feita.');
      return;
    }

    setError('');
    await onConfirm({
      dia: diaResolvido,
      status: form.status,
      categoria: form.categoria,
      horario: buildHorarioLabel({
        date: form.data,
        time: form.hora,
        details: form.horarioDetalhe,
      }),
    });
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Agendar reposicao</DialogTitle>
      <DialogContent>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Alert severity="info">
            {selectedCount} falta(s) selecionada(s). Informe quando a reposicao sera feita.
          </Alert>

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              label="Data da reposicao"
              type="date"
              value={form.data}
              onChange={(event) => {
                const nextDate = event.target.value;
                setForm((current) => ({
                  ...current,
                  data: nextDate,
                  dia: inferDiaFromDateValue(nextDate) || current.dia,
                }));
              }}
              fullWidth
              size="small"
              InputLabelProps={{ shrink: true }}
            />
            <TextField
              label="Hora"
              type="time"
              value={form.hora}
              onChange={(event) => setForm((current) => ({ ...current, hora: event.target.value }))}
              fullWidth
              size="small"
              InputLabelProps={{ shrink: true }}
            />
          </Stack>

          <TextField
            label="Complemento de horario"
            value={form.horarioDetalhe}
            onChange={(event) => setForm((current) => ({ ...current, horarioDetalhe: event.target.value }))}
            size="small"
            fullWidth
            placeholder="Ex: sala, turno, observacao curta"
          />

          <FormControl size="small" fullWidth>
            <InputLabel>Dia da reposicao</InputLabel>
            <Select
              value={form.dia}
              label="Dia da reposicao"
              disabled={Boolean(form.data)}
              onChange={(event) => setForm((current) => ({ ...current, dia: event.target.value }))}
            >
              {DIAS.map((dia) => <MenuItem key={dia} value={dia}>{dia}</MenuItem>)}
            </Select>
            <FormHelperText>
              {form.data ? 'Dia definido automaticamente pela data escolhida.' : 'Selecione manualmente quando nao houver data.'}
            </FormHelperText>
          </FormControl>

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <FormControl size="small" fullWidth>
              <InputLabel>Status</InputLabel>
              <Select
                value={form.status}
                label="Status"
                onChange={(event) => setForm((current) => ({ ...current, status: event.target.value }))}
              >
                {Object.entries(STATUS_CONFIG).map(([key, value]) => (
                  <MenuItem key={key} value={key}>{value.label}</MenuItem>
                ))}
              </Select>
            </FormControl>

            <FormControl size="small" fullWidth>
              <InputLabel>Categoria</InputLabel>
              <Select
                value={form.categoria}
                label="Categoria"
                onChange={(event) => setForm((current) => ({ ...current, categoria: event.target.value }))}
              >
                {Object.keys(CATEGORIA_CONFIG).map((category) => <MenuItem key={category} value={category}>{category}</MenuItem>)}
              </Select>
            </FormControl>
          </Stack>
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} variant="outlined" disabled={saving}>Cancelar</Button>
        <Button onClick={handleConfirm} variant="contained" disabled={saving}>
          {saving ? 'Criando...' : 'Criar reposicoes'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export default function Faltas({ searchValue, realtimeEvent, permissions }) {
  const theme = useTheme();
  const COLORS = getColors(theme.palette.mode);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filterMonth, setFilterMonth] = useState(new Date().getMonth() + 1);
  const [filterYear, setFilterYear] = useState(new Date().getFullYear());
  const [filterStatus, setFilterStatus] = useState('TODOS');
  const [filterDia, setFilterDia] = useState('TODOS');
  const [onlyWithReposicao, setOnlyWithReposicao] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [detailsItem, setDetailsItem] = useState(null);
  const [creatingReposicoes, setCreatingReposicoes] = useState(false);
  const [createReposicaoDialogOpen, setCreateReposicaoDialogOpen] = useState(false);
  const moveEduCount = rows.filter((row) => row.origem === 'MOVEEDU').length;

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = {};
      params.mes = filterMonth;
      params.ano = filterYear;
      if (searchValue) params.search = searchValue;
      if (filterStatus !== 'TODOS') params.status = filterStatus;
      if (filterDia !== 'TODOS') params.dia = filterDia;
      if (onlyWithReposicao) params.precisaReposicao = true;
      const data = await api.getFaltas(params);
      setRows(data);
      setSelectedIds((current) => current.filter((id) => data.some((row) => row.id === id)));
      setPage(0);
    } catch (err) {
      setError(getErrorMessage(err, 'Nao foi possivel carregar as faltas.'));
    } finally {
      setLoading(false);
    }
  }, [filterDia, filterMonth, filterStatus, filterYear, onlyWithReposicao, searchValue]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!realtimeEvent) return;
    load();
  }, [realtimeEvent, load]);

  const paginated = useMemo(
    () => rows.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage),
    [page, rows, rowsPerPage]
  );

  const pageSelectableIds = paginated
    .filter((row) => row.precisa_reposicao && !row.reposicao_id)
    .map((row) => row.id);
  const allPageSelected = pageSelectableIds.length > 0 && pageSelectableIds.every((id) => selectedIds.includes(id));
  const somePageSelected = pageSelectableIds.some((id) => selectedIds.includes(id));

  const handleToggleAllPageRows = (checked) => {
    if (checked) {
      setSelectedIds((current) => Array.from(new Set([...current, ...pageSelectableIds])));
      return;
    }

    setSelectedIds((current) => current.filter((id) => !pageSelectableIds.includes(id)));
  };

  const handleCreateReposicoes = async (reposicaoForm) => {
    setCreatingReposicoes(true);
    setError('');
    try {
      const response = await api.createReposicoesFromFaltas(selectedIds, reposicaoForm);
      const updatedMap = new Map((response.faltas || []).map((item) => [item.id, item]));
      setRows((current) => current.map((row) => updatedMap.get(row.id) || row));
      setSelectedIds([]);
      setCreateReposicaoDialogOpen(false);
    } catch (err) {
      setError(getErrorMessage(err, 'Nao foi possivel criar as reposicoes.'));
    } finally {
      setCreatingReposicoes(false);
    }
  };

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: { xs: 'stretch', sm: 'center' }, justifyContent: 'space-between', flexDirection: { xs: 'column', sm: 'row' }, gap: 1.5, mb: 2.5 }}>
        <Box>
          <Typography variant="h5" fontWeight={700} color="text.primary">Lancamento de Faltas</Typography>
          <Typography variant="body2" color="text.secondary">
            {loading ? '...' : `${rows.length} falta(s) registradas${moveEduCount ? ` · ${moveEduCount} do MoveEdu` : ''}`}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            Faltas do MoveEdu são sincronizadas pelo botão Atualizar dados em Pacotes de Aula.
          </Typography>
        </Box>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ width: { xs: '100%', sm: 'auto' } }}>
          <FormControl size="small" sx={{ minWidth: 140 }}>
            <InputLabel>Mês</InputLabel>
            <Select value={filterMonth} label="Mês" onChange={(event) => setFilterMonth(Number(event.target.value))}>
              {MESES.map((mes, index) => <MenuItem key={mes} value={index + 1}>{mes}</MenuItem>)}
            </Select>
          </FormControl>
          <TextField size="small" label="Ano" type="number" value={filterYear} onChange={(event) => setFilterYear(Number(event.target.value))} sx={{ width: { xs: '100%', sm: 100 } }} />
          <Button
            variant="outlined"
            size="small"
            startIcon={<FilterListIcon />}
            onClick={() => setShowFilters((value) => !value)}
            sx={{ color: showFilters ? COLORS.primaryLight : 'text.secondary', borderColor: showFilters ? COLORS.primaryLight : COLORS.border }}
          >
            Filtros
          </Button>
          {permissions?.canManageReposicoes && (
            <Button
              variant="outlined"
              size="small"
              startIcon={<AssignmentTurnedInIcon />}
              disabled={!selectedIds.length || creatingReposicoes}
              onClick={() => setCreateReposicaoDialogOpen(true)}
            >
              {creatingReposicoes ? 'Criando...' : 'Criar reposicoes'}
            </Button>
          )}
          {permissions?.canManageReposicoes && (
            <Button
              variant="contained"
              size="small"
              startIcon={<AddIcon />}
              onClick={() => {
                setEditingItem(null);
                setDialogOpen(true);
              }}
            >
              Nova falta
            </Button>
          )}
        </Stack>
      </Box>

      {selectedIds.length > 0 && (
        <Alert severity="info" sx={{ mb: 2 }}>
          {selectedIds.length} falta(s) selecionada(s) para gerar reposicao.
        </Alert>
      )}

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      {showFilters && (
        <Card sx={{ mb: 2, p: 2 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} flexWrap="wrap">
            <FormControl size="small" sx={{ minWidth: 160 }}>
              <InputLabel>Status</InputLabel>
              <Select value={filterStatus} label="Status" onChange={(event) => setFilterStatus(event.target.value)}>
                <MenuItem value="TODOS">Todos</MenuItem>
                {Object.entries(FALTA_STATUS_CONFIG).map(([key, value]) => (
                  <MenuItem key={key} value={key}>{value.label}</MenuItem>
                ))}
              </Select>
            </FormControl>
            <FormControl size="small" sx={{ minWidth: 160 }}>
              <InputLabel>Dia</InputLabel>
              <Select value={filterDia} label="Dia" onChange={(event) => setFilterDia(event.target.value)}>
                <MenuItem value="TODOS">Todos</MenuItem>
                {DIAS.map((dia) => <MenuItem key={dia} value={dia}>{dia}</MenuItem>)}
              </Select>
            </FormControl>
            <FormControlLabel
              control={<Checkbox checked={onlyWithReposicao} onChange={(event) => setOnlyWithReposicao(event.target.checked)} />}
              label="Apenas com reposicao"
            />
          </Stack>
        </Card>
      )}

      <Card>
        <TableContainer sx={{ overflowX: 'auto' }}>
          <Table size="small" sx={{ minWidth: 900 }}>
            <TableHead>
              <TableRow>
                <TableCell padding="checkbox">
                  <Checkbox
                    checked={allPageSelected}
                    indeterminate={!allPageSelected && somePageSelected}
                    onChange={(event) => handleToggleAllPageRows(event.target.checked)}
                  />
                </TableCell>
                <TableCell>Aluno</TableCell>
                <TableCell>Dia</TableCell>
                <TableCell>Data / Hora</TableCell>
                <TableCell>Motivo</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Reposicao</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {paginated.map((row) => {
                const canSelect = row.precisa_reposicao && !row.reposicao_id;
                const isChecked = selectedIds.includes(row.id);
                return (
                  <TableRow key={row.id} hover onClick={() => setDetailsItem(row)} sx={{ cursor: 'pointer' }}>
                    <TableCell padding="checkbox" onClick={(event) => event.stopPropagation()}>
                      <Checkbox
                        checked={isChecked}
                        disabled={!canSelect}
                        onChange={() => {
                          setSelectedIds((current) => (
                            current.includes(row.id)
                              ? current.filter((id) => id !== row.id)
                              : [...current, row.id]
                          ));
                        }}
                      />
                    </TableCell>
                    <TableCell>
                      <Typography variant="body2" fontWeight={600}>{row.nome}</Typography>
                    </TableCell>
                    <TableCell>
                      <Chip size="small" label={row.dia || '-'} sx={{ bgcolor: COLORS.border, color: COLORS.textMuted }} />
                    </TableCell>
                    <TableCell>
                      <Typography variant="caption" color="text.secondary">{formatDateTime(row)}</Typography>
                    </TableCell>
                    <TableCell>
                      <Stack spacing={0.5} alignItems="flex-start">
                        <Typography variant="body2" color="text.secondary">{row.motivo || '-'}</Typography>
                        {row.origem === 'MOVEEDU' && <Chip size="small" variant="outlined" color="primary" label={`MoveEdu · ${row.codigo_franquia}`} />}
                      </Stack>
                    </TableCell>
                    <TableCell>
                      <FaltaStatusChip status={row.status} />
                    </TableCell>
                    <TableCell>
                      {row.origem === 'MOVEEDU' ? (
                        <Chip size="small" color={row.status === 'REPOSICAO_CRIADA' ? 'success' : 'default'} label={row.status === 'REPOSICAO_CRIADA' ? 'MoveEdu: reposta' : 'Importada'} />
                      ) : row.reposicao_id ? (
                        <Chip size="small" color="success" label={`#${row.reposicao_id}`} />
                      ) : (
                        <Chip size="small" label={row.precisa_reposicao ? 'Pendente' : 'Nao gera'} />
                      )}
                    </TableCell>
                    <TableCell onClick={(event) => event.stopPropagation()}>
                      <Tooltip title="Ver detalhes">
                        <IconButton size="small" onClick={() => setDetailsItem(row)}>
                          <VisibilityIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                );
              })}
              {!loading && rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} sx={{ textAlign: 'center', py: 6 }}>
                    <Typography variant="body2" color="text.secondary">
                      Nenhuma falta encontrada.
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
          onPageChange={(_, value) => setPage(value)}
          rowsPerPage={rowsPerPage}
          onRowsPerPageChange={(event) => {
            setRowsPerPage(parseInt(event.target.value, 10));
            setPage(0);
          }}
          rowsPerPageOptions={[10, 25, 50, 100]}
          labelRowsPerPage="Por pagina:"
          labelDisplayedRows={({ from, to, count }) => `${from}-${to} de ${count}`}
        />
      </Card>

      <FaltaDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        item={editingItem}
        onSaved={(saved, isEditing) => {
          setRows((current) => {
            if (isEditing) {
              return current.map((row) => (row.id === saved.id ? saved : row));
            }
            return [saved, ...current];
          });
        }}
      />

      <FaltaDetailsDialog
        item={detailsItem}
        onClose={() => setDetailsItem(null)}
        onEdit={(item) => {
          setDetailsItem(null);
          setEditingItem(item);
          setDialogOpen(true);
        }}
        onDeleted={(id) => {
          setRows((current) => current.filter((row) => row.id !== id));
          setSelectedIds((current) => current.filter((selectedId) => selectedId !== id));
        }}
        permissions={permissions}
      />

      <CreateReposicaoFromFaltasDialog
        open={createReposicaoDialogOpen}
        onClose={() => setCreateReposicaoDialogOpen(false)}
        selectedCount={selectedIds.length}
        onConfirm={handleCreateReposicoes}
        saving={creatingReposicoes}
      />
    </Box>
  );
}
