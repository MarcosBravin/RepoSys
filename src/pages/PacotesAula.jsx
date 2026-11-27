import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, Box, Button, Card, CardContent,
  Chip, CircularProgress, FormControl, Grid, InputLabel, MenuItem, Select, Stack,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import RefreshIcon from '@mui/icons-material/Refresh';
import { api, getErrorMessage } from '../services/api';

const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

function SummaryCard({ label, value, hint }) {
  return (
    <Card sx={{ height: '100%' }}>
      <CardContent>
        <Typography variant="body2" color="text.secondary">{label}</Typography>
        <Typography variant="h5" fontWeight={700} sx={{ mt: 0.5 }}>{value}</Typography>
        {hint && <Typography variant="caption" color="text.secondary">{hint}</Typography>}
      </CardContent>
    </Card>
  );
}

export default function PacotesAula({ user, showToast }) {
  const today = new Date();
  const [franchises, setFranchises] = useState([]);
  const [franchiseId, setFranchiseId] = useState('');
  const [month, setMonth] = useState(today.getMonth() + 1);
  const [year, setYear] = useState(today.getFullYear());
  const [snapshot, setSnapshot] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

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
      if (requestError?.response?.status !== 404) setError(getErrorMessage(requestError, 'Não foi possível consultar a cópia local.'));
    } finally {
      setLoading(false);
    }
  }, [franchiseId, month, year]);

  useEffect(() => { loadSnapshot(); }, [loadSnapshot]);

  const handleRefresh = async () => {
    setRefreshing(true);
    setError('');
    try {
      const result = await api.atualizarPacotesAula({ codigoFranquia: Number(franchiseId), mes: month, ano: year });
      setSnapshot(result);
      showToast?.('Cópia de pacotes atualizada com sucesso.', 'success');
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Não foi possível atualizar os dados do MoveEdu. A cópia anterior foi mantida.'));
    } finally {
      setRefreshing(false);
    }
  };

  const rows = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('pt-BR');
    return (snapshot?.pacotesCompilado || []).filter((item) => !term ||
      [item.aluno, item.educador, item.formacao, item.cursos, item.contrato]
        .some((value) => String(value ?? '').toLocaleLowerCase('pt-BR').includes(term)));
  }, [snapshot, search]);

  const franchiseSelect = franchises.length ? (
    <FormControl size="small" sx={{ minWidth: 230 }}>
      <InputLabel id="pacotes-franquia-label">Franquia</InputLabel>
      <Select labelId="pacotes-franquia-label" value={franchiseId} label="Franquia" onChange={(event) => setFranchiseId(event.target.value)}>
        {franchises.map((item) => <MenuItem key={item.codigoFranquia} value={String(item.codigoFranquia)}>{item.nomeFranquia} · {item.codigoFranquia}</MenuItem>)}
      </Select>
    </FormControl>
  ) : (
    <TextField size="small" label="Código da franquia" type="number" value={franchiseId} onChange={(event) => setFranchiseId(event.target.value)} sx={{ width: 190 }} />
  );

  const lastUpdated = snapshot?.ultimaSincronizacaoEm
    ? new Date(snapshot.ultimaSincronizacaoEm).toLocaleString('pt-BR')
    : null;

  return (
    <Stack spacing={2.5}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: { xs: 'flex-start', md: 'center' }, gap: 2, flexWrap: 'wrap' }}>
        <Box>
          <Typography variant="h5" fontWeight={700}>Pacotes de aula</Typography>
          <Typography variant="body2" color="text.secondary">Consulta a cópia local; o MoveEdu só é acessado ao atualizar.</Typography>
        </Box>
        {user?.role === 'admin' && (
          <Button variant="contained" startIcon={refreshing ? <CircularProgress size={18} color="inherit" /> : <RefreshIcon />}
            disabled={!franchiseId || refreshing || loading} onClick={handleRefresh}>
            {refreshing ? 'Atualizando no MoveEdu…' : 'Atualizar dados'}
          </Button>
        )}
      </Box>

      <Card>
        <CardContent>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} alignItems={{ md: 'center' }}>
            {franchiseSelect}
            <FormControl size="small" sx={{ minWidth: 160 }}>
              <InputLabel id="pacotes-mes-label">Mês</InputLabel>
              <Select labelId="pacotes-mes-label" value={month} label="Mês" onChange={(event) => setMonth(Number(event.target.value))}>
                {MONTHS.map((name, index) => <MenuItem key={name} value={index + 1}>{name}</MenuItem>)}
              </Select>
            </FormControl>
            <TextField size="small" label="Ano" type="number" value={year} onChange={(event) => setYear(Number(event.target.value))} sx={{ width: 120 }} />
            <TextField size="small" label="Buscar aluno, educador ou curso" value={search} onChange={(event) => setSearch(event.target.value)} sx={{ flex: 1, minWidth: 220 }} />
          </Stack>
          {lastUpdated && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.5 }}>Cópia atualizada em {lastUpdated}</Typography>}
        </CardContent>
      </Card>

      {error && <Alert severity="error">{error}</Alert>}
      {loading && <Box sx={{ py: 4, textAlign: 'center' }}><CircularProgress /></Box>}
      {!loading && !snapshot && !error && (
        <Alert severity="info">Ainda não há uma cópia local para este período. Um administrador pode carregar os dados pelo botão “Atualizar dados”.</Alert>
      )}

      {snapshot && !loading && (
        <>
                    <Grid container spacing={1.5}>
            <Grid item xs={12} sm={6} md={3}><SummaryCard label="Formações" value={snapshot.resumo?.totalFormacoes ?? 0} /></Grid>
            <Grid item xs={12} sm={6} md={3}><SummaryCard label="Contratos" value={snapshot.resumo?.totalContratosDistintos ?? 0} /></Grid>
            <Grid item xs={12} sm={6} md={3}><SummaryCard label="Média do pacote" value={`${snapshot.resumo?.mediaPercentualPacote ?? 0}%`} hint={`${snapshot.resumo?.totalPacotesConcluidos8Aulas ?? 0} com 8 aulas ou mais`} /></Grid>
            <Grid item xs={12} sm={6} md={3}><SummaryCard label="Presença média" value={`${snapshot.resumo?.mediaPercentualPresenca ?? 0}%`} /></Grid>
          </Grid>

          <Card>
            <CardContent sx={{ pb: 1 }}>
              <Typography variant="h6" fontWeight={700}>{snapshot.nomeFranquia}</Typography>
              <Typography variant="body2" color="text.secondary">{rows.length} formação(ões) · {MONTHS[month - 1]} de {year}</Typography>
            </CardContent>
            <TableContainer sx={{ maxHeight: 620 }}>
              <Table stickyHeader size="small">
                <TableHead><TableRow>
                  {['Aluno', 'Educador', 'Formação / cursos', 'Aulas', 'Pacote', 'Presenças / faltas', 'Estimativa'].map((label) => <TableCell key={label} sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{label}</TableCell>)}
                </TableRow></TableHead>
                <TableBody>
                  {rows.map((item) => (
                    <TableRow key={`${item.contratoCurso}-${item.contrato}`} hover>
                      <TableCell><Typography variant="body2" fontWeight={600}>{item.aluno}</Typography><Typography variant="caption" color="text.secondary">Contrato {item.contrato}</Typography></TableCell>
                      <TableCell>{item.educador}</TableCell>
                      <TableCell><Typography variant="body2">{item.formacao}</Typography><Typography variant="caption" color="text.secondary">{item.cursos}</Typography></TableCell>
                      <TableCell>{item.qtdAulaRealizada}{item.qtdAulaExtra > 0 ? ` (+${item.qtdAulaExtra})` : ''}</TableCell>
                      <TableCell><Chip size="small" label={`${item.percentualPacote}%`} color={item.percentualPacote >= 100 ? 'success' : 'primary'} variant="outlined" /></TableCell>
                      <TableCell>{item.presencas}P / {item.faltas}F · {item.porcentagemPresenca}%</TableCell>
                      <TableCell>{item.estimativaConclusaoAulas}</TableCell>
                    </TableRow>
                  ))}
                  {!rows.length && <TableRow><TableCell colSpan={7} align="center">Nenhum resultado para esta busca.</TableCell></TableRow>}
                </TableBody>
              </Table>
            </TableContainer>
          </Card>

          <Accordion>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}><Typography fontWeight={600}>Aulas realizadas no mês ({snapshot.pacotesDetalhado?.length || 0})</Typography></AccordionSummary>
            <AccordionDetails sx={{ p: 0 }}>
              <TableContainer sx={{ maxHeight: 420 }}>
                <Table size="small" stickyHeader>
                  <TableHead><TableRow>{['Aluno', 'Curso', 'Aula', 'Data', 'Tipo'].map((label) => <TableCell key={label} sx={{ fontWeight: 700 }}>{label}</TableCell>)}</TableRow></TableHead>
                  <TableBody>
                    {(snapshot.pacotesDetalhado || []).map((item, index) => <TableRow key={`${item.contratoCurso}-${item.curso}-${item.aula}-${index}`}>
                      <TableCell>{item.aluno}</TableCell><TableCell>{item.curso}</TableCell><TableCell>{item.aula}</TableCell>
                      <TableCell>{new Date(item.dataRegistro).toLocaleDateString('pt-BR')}</TableCell><TableCell>{item.tipoAula}</TableCell>
                    </TableRow>)}
                    {!snapshot.pacotesDetalhado?.length && <TableRow><TableCell colSpan={5} align="center">Sem aulas no período.</TableCell></TableRow>}
                  </TableBody>
                </Table>
              </TableContainer>
            </AccordionDetails>
          </Accordion>
        </>
      )}
    </Stack>
  );
}
