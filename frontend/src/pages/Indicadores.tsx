import { useEffect, useMemo, useState } from 'react'
import {
  BadgeCheck,
  Banknote,
  BarChart3,
  BedDouble,
  Calculator,
  CheckCircle2,
  ChevronDown,
  Download,
  Info,
  TrendingUp,
  Users,
} from 'lucide-react'
import { api } from '../lib/api'
import { lerSessao } from '../lib/sessao'
import './Indicadores.css'

type PeriodoPesquisa = {
  id: string
  nome: string
  dataInicio: string
  dataFim: string
  tipoDado: string
}

type PeriodOption = PeriodoPesquisa & {
  calculado: boolean
  importado: boolean
}

type PesquisaOption = {
  id: string
  codigo: string
  titulo: string
  totalRespondidos: number
  periodos: PeriodoPesquisa[]
}

type LinhaIndicador = {
  pesquisaId: string
  periodoId: string
  periodo: string
  dataInicio: string
  dataFim: string
  codigo: string
  dimensao: string
  valor: number
  unidade: string
  origem: string
  referenciaEm: string
}

type MetricCategory = {
  id: string
  category: string
  occupancyRate: number | null
  adr: number | null
  revpar: number | null
  indicatorColor: string
  isGlobal?: boolean
}

type DashboardDataset = {
  csv: string
  pesquisaId: string
  source: string
  updatedAt: string
  kpis: {
    weightedOccupancy: number | null
    touristFlow: number | null
    generalRevpar: number | null
    generalAdr: number | null
    estimatedRevenue: number | null
  }
  establishments: MetricCategory[]
  summary: {
    periodDays: number
    touristsPerDay: number | null
    establishmentCoverage: number | null
    bedCoverage: number | null
    establishmentsResponded: number | null
  }
}

type ResultadoCalculoApi = {
  periodos: {
    periodo: { id: string }
    status: string | null
    mensagem: string | null
  }[]
}

type TipoToast = 'sucesso' | 'aviso' | 'erro'

const API_URL = (import.meta.env.VITE_API_URL ?? 'http://localhost:3001').replace(/\/$/, '')

const CATEGORIAS = [
  { id: 'GERAL', category: 'Geral / Média Global', indicatorColor: '#0f2d6b', isGlobal: true },
  { id: 'RESORT', category: 'Resort / Grande Porte', indicatorColor: '#1d4ed8' },
  { id: 'HOTEL', category: 'Hotel Convencional', indicatorColor: '#a5b4fc' },
  { id: 'POUSADA', category: 'Pousada & Meios Compactos', indicatorColor: '#5eead4' },
]

function formatPercent(value: number): string {
  return `${value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`
}

function formatCurrency(value: number): string {
  return `R$ ${value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function formatInteger(value: number): string {
  return value.toLocaleString('pt-BR', { maximumFractionDigits: 0 })
}

function formatMillions(value: number): string {
  return `R$ ${(value / 1_000_000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} Mi`
}

function formatarData(data: string): string {
  if (!data) return '—'
  const [ano, mes, dia] = data.slice(0, 10).split('-')
  return ano && mes && dia ? `${dia}/${mes}/${ano}` : data
}

function contarDiarias(inicio: string, fim: string): number {
  const dataInicio = new Date(`${inicio}T00:00:00Z`)
  const dataFim = new Date(`${fim}T00:00:00Z`)
  return Math.round((dataFim.getTime() - dataInicio.getTime()) / 86_400_000) + 1
}

function parseCsv(csv: string): string[][] {
  const conteudo = csv.replace(/^\uFEFF/, '')
  const linhas: string[][] = []
  let campos: string[] = []
  let campo = ''
  let entreAspas = false

  for (let indice = 0; indice < conteudo.length; indice += 1) {
    const caractere = conteudo[indice]
    const proximo = conteudo[indice + 1]

    if (entreAspas) {
      if (caractere === '"' && proximo === '"') {
        campo += '"'
        indice += 1
      } else if (caractere === '"') {
        entreAspas = false
      } else {
        campo += caractere
      }
    } else if (caractere === '"' && campo.length === 0) {
      entreAspas = true
    } else if (caractere === ',') {
      campos.push(campo)
      campo = ''
    } else if (caractere === '\n' || caractere === '\r') {
      if (caractere === '\r' && proximo === '\n') indice += 1
      campos.push(campo)
      if (campos.some((valor) => valor.length > 0)) linhas.push(campos)
      campos = []
      campo = ''
    } else {
      campo += caractere
    }
  }

  if (campo.length > 0 || campos.length > 0) {
    campos.push(campo)
    if (campos.some((valor) => valor.length > 0)) linhas.push(campos)
  }
  return linhas
}

function lerLinhasIndicador(csv: string): LinhaIndicador[] {
  const [cabecalho, ...linhas] = parseCsv(csv)
  if (!cabecalho) throw new Error('O sistema não retornou dados de indicadores para este período.')

  return linhas.map((linha) => {
    const registro = Object.fromEntries(cabecalho.map((chave, indice) => [chave, linha[indice] ?? '']))
    const valor = Number(registro.valor)
    if (!registro.codigo_indicador || !Number.isFinite(valor)) {
      throw new Error('O arquivo de indicadores retornado pelo sistema está inválido.')
    }
    return {
      pesquisaId: registro.pesquisa_id,
      periodoId: registro.periodo_id,
      periodo: registro.periodo,
      dataInicio: registro.data_inicio,
      dataFim: registro.data_fim,
      codigo: registro.codigo_indicador,
      dimensao: registro.dimensao,
      valor,
      unidade: registro.unidade,
      origem: registro.origem,
      referenciaEm: registro.referencia_em,
    }
  })
}

function mapearDataset(csv: string, periodo: PeriodOption): DashboardDataset {
  const linhas = lerLinhasIndicador(csv)
  if (linhas.length === 0) throw new Error('Não há indicadores registrados para este período.')

  const buscar = (codigo: string, dimensao = 'TOTAL') =>
    linhas.find((linha) => linha.codigo === codigo && linha.dimensao === dimensao)?.valor ?? null
  const occupancyRate = (categoria: string) => buscar('TAXA_OCUPACAO_POR_TIPO', categoria)
  const revpar = (categoria: string) => buscar('REVPAR_PONDERADA', categoria)
  const adr = (categoria: string) => {
    const ocupacao = occupancyRate(categoria)
    const valorRevpar = revpar(categoria)
    return ocupacao === null || valorRevpar === null || ocupacao === 0 ? null : valorRevpar / (ocupacao / 100)
  }

  const weightedOccupancy = buscar('TAXA_OCUPACAO_PONDERADA')
  const generalRevpar = revpar('GERAL')
  const referenceDate = linhas[0].referenciaEm

  return {
    csv,
    pesquisaId: linhas[0].pesquisaId,
    source: linhas[0].origem,
    updatedAt: referenceDate ? new Date(referenceDate).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—',
    kpis: {
      weightedOccupancy,
      touristFlow: buscar('TURISTAS_TOTAL'),
      generalRevpar,
      generalAdr: adr('GERAL'),
      estimatedRevenue: buscar('RECEITA_ESTIMADA_PONDERADA', 'GERAL'),
    },
    establishments: CATEGORIAS.map((categoria) => ({
      ...categoria,
      occupancyRate: occupancyRate(categoria.id),
      adr: adr(categoria.id),
      revpar: revpar(categoria.id),
    })),
    summary: {
      periodDays: contarDiarias(periodo.dataInicio, periodo.dataFim),
      touristsPerDay: buscar('TURISTAS_POR_DIA'),
      establishmentCoverage: buscar('COBERTURA_ESTABELECIMENTOS'),
      bedCoverage: buscar('COBERTURA_LEITOS'),
      establishmentsResponded: buscar('ESTABELECIMENTOS_RESPONDENTES'),
    },
  }
}

function nomePeriodo(periodo: PeriodOption) {
  return `${periodo.nome} · ${formatarData(periodo.dataInicio)} a ${formatarData(periodo.dataFim)}`
}

function combinarPeriodos(indicadores: PeriodOption[], pesquisas: PesquisaOption[]): PeriodOption[] {
  const porId = new Map(indicadores.map((periodo) => [periodo.id, periodo]))
  pesquisas.forEach((pesquisa) => {
    pesquisa.periodos.forEach((periodo) => {
      if (!porId.has(periodo.id)) porId.set(periodo.id, { ...periodo, calculado: false, importado: false })
    })
  })
  return [...porId.values()].sort((a, b) => b.dataInicio.localeCompare(a.dataInicio) || a.nome.localeCompare(b.nome, 'pt-BR'))
}

async function baixarCsvDoBackend(token: string, periodoId: string): Promise<string> {
  let resposta: Response
  try {
    resposta = await fetch(`${API_URL}/api/indicadores/exportar.csv?periodoIds=${encodeURIComponent(periodoId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
  } catch {
    throw new Error('Não foi possível conectar ao sistema. Tente novamente.')
  }

  const conteudo = await resposta.text()
  if (!resposta.ok) {
    let mensagem = 'Não foi possível carregar os indicadores.'
    try {
      const erro = JSON.parse(conteudo) as { erro?: string; campos?: { mensagem: string }[] }
      mensagem = erro.campos?.[0]?.mensagem ?? erro.erro ?? mensagem
    } catch {
      if (conteudo) mensagem = conteudo
    }
    throw new Error(mensagem)
  }

  return conteudo
}

export default function Indicadores() {
  const [periodos, setPeriodos] = useState<PeriodOption[]>([])
  const [pesquisas, setPesquisas] = useState<PesquisaOption[]>([])
  const [selectedPeriodId, setSelectedPeriodId] = useState('')
  const [dataset, setDataset] = useState<DashboardDataset | null>(null)
  const [carregandoPeriodos, setCarregandoPeriodos] = useState(true)
  const [carregandoDados, setCarregandoDados] = useState(false)
  const [calculando, setCalculando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const [toastType, setToastType] = useState<TipoToast>('sucesso')

  const selectedPeriod = useMemo(
    () => periodos.find((periodo) => periodo.id === selectedPeriodId) ?? null,
    [periodos, selectedPeriodId],
  )

  const selectedResearch = useMemo(
    () =>
      pesquisas.find((pesquisa) => pesquisa.id === dataset?.pesquisaId)
      ?? pesquisas.find((pesquisa) => pesquisa.totalRespondidos > 0 && pesquisa.periodos.some((periodo) => periodo.id === selectedPeriodId))
      ?? pesquisas.find((pesquisa) => pesquisa.periodos.some((periodo) => periodo.id === selectedPeriodId))
      ?? null,
    [dataset?.pesquisaId, pesquisas, selectedPeriodId],
  )

  useEffect(() => {
    let ativo = true
    const token = lerSessao()?.token
    if (!token) {
      setErro('Sessão não encontrada. Faça login novamente.')
      setCarregandoPeriodos(false)
      return
    }

    Promise.all([
      api<PeriodOption[]>('/api/indicadores/periodos', { headers: { Authorization: `Bearer ${token}` } }),
      api<PesquisaOption[]>('/api/pesquisas', { headers: { Authorization: `Bearer ${token}` } }),
    ])
      .then(([indicadoresCarregados, pesquisasCarregadas]) => {
        if (!ativo) return
        const periodosCarregados = combinarPeriodos(indicadoresCarregados, pesquisasCarregadas)
        setPeriodos(periodosCarregados)
        setPesquisas(pesquisasCarregadas)
        setSelectedPeriodId((atual) =>
          periodosCarregados.some((periodo) => periodo.id === atual)
            ? atual
            : periodosCarregados.find((periodo) => periodo.calculado || periodo.importado)?.id ?? periodosCarregados[0]?.id ?? '',
        )
      })
      .catch((erroApi: unknown) => {
        if (ativo) setErro(erroApi instanceof Error ? erroApi.message : 'Não foi possível carregar os indicadores.')
      })
      .finally(() => {
        if (ativo) setCarregandoPeriodos(false)
      })

    return () => {
      ativo = false
    }
  }, [])

  useEffect(() => {
    let ativo = true
    if (!selectedPeriod) {
      setDataset(null)
      setCarregandoDados(false)
      return
    }
    if (!selectedPeriod.calculado && !selectedPeriod.importado) {
      setDataset(null)
      setErro(null)
      setCarregandoDados(false)
      return
    }

    const token = lerSessao()?.token
    if (!token) {
      setErro('Sessão não encontrada. Faça login novamente.')
      setCarregandoDados(false)
      return
    }

    setCarregandoDados(true)
    setErro(null)
    baixarCsvDoBackend(token, selectedPeriod.id)
      .then((csv) => {
        if (ativo) setDataset(mapearDataset(csv, selectedPeriod))
      })
      .catch((erroApi: unknown) => {
        if (ativo) {
          setDataset(null)
          setErro(erroApi instanceof Error ? erroApi.message : 'Não foi possível carregar os indicadores deste período.')
        }
      })
      .finally(() => {
        if (ativo) setCarregandoDados(false)
      })

    return () => {
      ativo = false
    }
  }, [selectedPeriod])

  const triggerToast = (message: string, type: TipoToast = 'sucesso') => {
    setToastMessage(message)
    setToastType(type)
    window.setTimeout(() => {
      setToastMessage((current) => (current === message ? null : current))
    }, 4200)
  }

  const handleExportCsv = () => {
    if (!dataset || !selectedPeriod) return
    try {
      const blob = new Blob([dataset.csv], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      const nome = selectedPeriod.nome.toLocaleLowerCase('pt-BR').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')
      link.href = url
      link.download = `indicadores-${nome || selectedPeriod.id}.csv`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(url)
      triggerToast('Relatório CSV exportado com sucesso.')
    } catch {
      triggerToast('Não foi possível exportar o arquivo no momento.', 'erro')
    }
  }

  const handleCalcular = async () => {
    if (!selectedPeriod || !selectedResearch) return
    const token = lerSessao()?.token
    if (!token) {
      triggerToast('Sessão não encontrada. Faça login novamente.', 'erro')
      return
    }

    setCalculando(true)
    try {
      const resultado = await api<ResultadoCalculoApi>(`/api/pesquisas/${selectedResearch.id}/indicadores/calcular`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      })
      const execucao = resultado.periodos.find((item) => item.periodo.id === selectedPeriod.id)
      const indicadoresAtualizados = await api<PeriodOption[]>('/api/indicadores/periodos', {
        headers: { Authorization: `Bearer ${token}` },
      })
      setPeriodos(combinarPeriodos(indicadoresAtualizados, pesquisas))

      if (execucao?.status !== 'CONCLUIDO') {
        triggerToast(execucao?.mensagem ?? 'O cálculo deste período não foi concluído.', 'erro')
      } else if (execucao.mensagem) {
        triggerToast(`Indicadores calculados com avisos: ${execucao.mensagem}`, 'aviso')
      } else {
        triggerToast('Indicadores calculados e salvos no banco de dados.')
      }
    } catch (erroApi) {
      triggerToast(erroApi instanceof Error ? erroApi.message : 'Não foi possível calcular os indicadores.', 'erro')
    } finally {
      setCalculando(false)
    }
  }

  const carregando = carregandoPeriodos || carregandoDados
  const sourceLabel = dataset?.source === 'CALCULADO'
    ? 'Resultado calculado'
    : dataset?.source === 'IMPORTADO'
      ? 'Histórico importado'
      : 'Sem resultado'
  const periodTypeLabel = selectedPeriod?.tipoDado === 'REALIZADO' ? 'Realizado' : selectedPeriod?.tipoDado === 'ESPERADO' ? 'Esperado' : '—'
  const percent = (value: number | null | undefined) => value === null || value === undefined ? '—' : formatPercent(value)
  const integer = (value: number | null | undefined) => value === null || value === undefined ? '—' : formatInteger(value)
  const currency = (value: number | null | undefined) => value === null || value === undefined ? '—' : formatCurrency(value)

  return (
    <div className="indicadores-page">
      <div className="indicadores-container">
        <div className="indicadores-header">
          <div className="indicadores-header-info">
            <div className="indicadores-kicker">
              <span className="indicadores-kicker-destaque">RELATÓRIO EXECUTIVO</span>
              <span>•</span>
              <span>Indicadores persistidos no sistema</span>
            </div>
            <h1 className="indicadores-titulo">Indicadores Consolidados de Turismo</h1>
            <p className="indicadores-subtitulo">
              Métricas calculadas ou importadas para o período selecionado.
            </p>
          </div>

          <div className="indicadores-header-acoes">
            <button
              type="button"
              onClick={() => void handleCalcular()}
              className="indicadores-btn-calcular"
              disabled={!selectedResearch || calculando || carregando}
            >
              <Calculator size={14} strokeWidth={2.2} />
              <span>
                {calculando ? 'Calculando...' : selectedPeriod?.calculado ? 'Recalcular indicadores' : 'Calcular indicadores'}
              </span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="indicadores-btn-exportar"
              disabled={!dataset || carregando}
            >
              <Download size={14} strokeWidth={2.2} />
              <span>Exportar Relatório (.csv)</span>
            </button>
          </div>
        </div>

        {erro && <p className="indicadores-alerta" role="alert">{erro}</p>}

        <section aria-label="Filtros e status de auditoria" className="indicadores-filtros-card">
          <div className="indicadores-filtro-grupo">
            <label htmlFor="period-select" className="indicadores-filtro-label">Período &amp; Ciclo de Amostragem</label>
            <div className="indicadores-select-wrapper">
              <select
                id="period-select"
                value={selectedPeriodId}
                onChange={(evento) => setSelectedPeriodId(evento.target.value)}
                className="indicadores-select"
                disabled={carregandoPeriodos || periodos.length === 0}
              >
                {periodos.map((periodo) => (
                  <option key={periodo.id} value={periodo.id}>{nomePeriodo(periodo)}</option>
                ))}
              </select>
              <ChevronDown size={14} className="indicadores-select-icone" />
            </div>
          </div>

          <div className="indicadores-filtro-grupo">
            <span className="indicadores-filtro-label">Natureza dos dados</span>
            <span className="indicadores-filtro-valor">{periodTypeLabel}</span>
          </div>

          <div className="indicadores-auditoria-meta">
            <BadgeCheck size={18} strokeWidth={2} className="indicadores-auditoria-icone" />
            <div className="indicadores-auditoria-texto">
              <span className="indicadores-auditoria-titulo">{sourceLabel}</span>
              <span className="indicadores-auditoria-data">
                {dataset ? `Atualizado em ${dataset.updatedAt}` : carregando ? 'Carregando indicadores...' : 'Sem dados para exibir'}
              </span>
            </div>
          </div>
        </section>

        {!carregando && !erro && periodos.length === 0 && (
          <div className="indicadores-vazio">
            Nenhum período de pesquisa ou indicador foi encontrado no banco de dados.
          </div>
        )}
        {!carregando && !erro && selectedPeriod && !dataset && (
          <div className="indicadores-vazio">
            Este período ainda não possui indicadores calculados ou importados. Use “Calcular indicadores” para gravar uma nova execução.
          </div>
        )}

        <section aria-label="Indicadores principais" className="indicadores-kpi-grid">
          <article className="indicadores-kpi-card">
            <div className="indicadores-kpi-body">
              <div className="indicadores-kpi-topo">
                <h2 className="indicadores-kpi-label">OCUPAÇÃO PONDERADA</h2>
                <div className="indicadores-kpi-icone"><BedDouble size={16} strokeWidth={2} /></div>
              </div>
              <div className="indicadores-kpi-valor-linha">
                <span className="indicadores-kpi-valor">{percent(dataset?.kpis.weightedOccupancy)}</span>
              </div>
            </div>
            <div className="indicadores-kpi-rodape">Ponderada pelo total de UHs respondentes, conforme cálculo do sistema</div>
          </article>

          <article className="indicadores-kpi-card">
            <div className="indicadores-kpi-body">
              <div className="indicadores-kpi-topo">
                <h2 className="indicadores-kpi-label">FLUXO DE TURISTAS</h2>
                <div className="indicadores-kpi-icone"><Users size={16} strokeWidth={2} /></div>
              </div>
              <div className="indicadores-kpi-valor-linha">
                <span className="indicadores-kpi-valor">{integer(dataset?.kpis.touristFlow)}</span>
                <span className="indicadores-kpi-unidade">visitantes</span>
              </div>
            </div>
            <div className="indicadores-kpi-rodape">Estimativa persistida para o período selecionado</div>
          </article>

          <article className="indicadores-kpi-card">
            <div className="indicadores-kpi-body">
              <div className="indicadores-kpi-topo">
                <h2 className="indicadores-kpi-label">REVPAR GERAL</h2>
                <div className="indicadores-kpi-icone"><BarChart3 size={16} strokeWidth={2} /></div>
              </div>
              <div className="indicadores-kpi-valor-linha">
                <span className="indicadores-kpi-valor">{currency(dataset?.kpis.generalRevpar)}</span>
              </div>
            </div>
            <div className="indicadores-kpi-rodape indicadores-kpi-rodape-formula">
              ADR estimada ({currency(dataset?.kpis.generalAdr)}) × Ocupação ({percent(dataset?.kpis.weightedOccupancy)})
            </div>
          </article>

          <article className="indicadores-kpi-card">
            <div className="indicadores-kpi-body">
              <div className="indicadores-kpi-topo">
                <h2 className="indicadores-kpi-label">RECEITA ESTIMADA SETOR</h2>
                <div className="indicadores-kpi-icone"><Banknote size={16} strokeWidth={2} /></div>
              </div>
              <div className="indicadores-kpi-valor-linha">
                <span className="indicadores-kpi-valor indicadores-kpi-valor-destaque">
                  {dataset?.kpis.estimatedRevenue === null || dataset?.kpis.estimatedRevenue === undefined
                    ? '—'
                    : formatMillions(dataset.kpis.estimatedRevenue)}
                </span>
                <span className="indicadores-kpi-unidade">BRL</span>
              </div>
            </div>
            <div className="indicadores-kpi-rodape">Receita estimada registrada pelo cálculo do sistema</div>
          </article>
        </section>

        <section aria-label="RevPAR por Tipo de Estabelecimento" className="indicadores-revpar-card">
          <div className="indicadores-revpar-header">
            <div className="indicadores-revpar-titulo-grupo">
              <div className="indicadores-revpar-titulo-linha">
                <h2 className="indicadores-revpar-titulo">RevPAR por Tipo de Estabelecimento</h2>
                <span className="indicadores-tag-amostra">{sourceLabel}</span>
              </div>
              <p className="indicadores-revpar-subtitulo">
                Valores por categoria obtidos dos indicadores persistidos para este período.
              </p>
            </div>
            <div className="indicadores-revpar-formula">
              <Info size={14} className="indicadores-revpar-formula-icone" />
              <span>Fórmula: ADR × Taxa de Ocupação</span>
            </div>
          </div>

          <div className="indicadores-tabela-wrapper">
            <table className="indicadores-tabela">
              <thead>
                <tr>
                  <th scope="col">TIPO / CATEGORIA</th>
                  <th scope="col" className="col-num">TAXA DE OCUPAÇÃO</th>
                  <th scope="col" className="col-num">DIÁRIA MÉDIA (ADR)</th>
                  <th scope="col" className="col-num">REVPAR CALCULADO</th>
                </tr>
              </thead>
              <tbody>
                {(dataset?.establishments ?? []).map((row) => (
                  <tr key={row.id} className={row.isGlobal ? 'linha-destaque' : undefined}>
                    <td>
                      <div className="indicadores-celula-categoria">
                        <span
                          className={`indicadores-ponto ${row.isGlobal ? 'indicadores-ponto-geral' : ''}`}
                          style={{ backgroundColor: row.indicatorColor }}
                          aria-hidden="true"
                        />
                        <span>{row.category}</span>
                      </div>
                    </td>
                    <td className="col-num">{percent(row.occupancyRate)}</td>
                    <td className="col-num">{currency(row.adr)}</td>
                    <td className="col-num indicadores-revpar-valor">{currency(row.revpar)}</td>
                  </tr>
                ))}
                {!carregando && (!dataset || dataset.establishments.length === 0) && (
                  <tr><td colSpan={4} className="indicadores-tabela-vazia">Nenhum indicador por categoria foi encontrado.</td></tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="indicadores-revpar-rodape">
            <span>ADR estimada a partir do RevPAR e da taxa de ocupação retornados pelo backend.</span>
            <span>{selectedPeriod ? `${formatarData(selectedPeriod.dataInicio)} a ${formatarData(selectedPeriod.dataFim)}` : '—'}</span>
          </div>
        </section>

        <section aria-label="Síntese Analítica" className="indicadores-sintese-card">
          <div className="indicadores-sintese-topo">
            <div className="indicadores-sintese-kicker">
              <TrendingUp size={14} strokeWidth={2.3} />
              <span>SÍNTESE ANALÍTICA</span>
            </div>
            <h2 className="indicadores-sintese-titulo">Desempenho do Período</h2>
            <p className="indicadores-sintese-texto">
              Ocupação ponderada de <strong>{percent(dataset?.kpis.weightedOccupancy)}</strong>
            </p>
          </div>

          <div className="indicadores-sintese-box">
            <div className="indicadores-sintese-linha">
              <span className="indicadores-sintese-chave">Diárias contabilizadas:</span>
              <span className="indicadores-sintese-valor">{integer(dataset?.summary.periodDays)}</span>
            </div>
            <div className="indicadores-sintese-linha">
              <span className="indicadores-sintese-chave">Turistas estimados por dia:</span>
              <span className="indicadores-sintese-valor">{integer(dataset?.summary.touristsPerDay)}</span>
            </div>
            <div className="indicadores-sintese-linha">
              <span className="indicadores-sintese-chave">Cobertura dos estabelecimentos:</span>
              <span className="indicadores-sintese-valor-positivo">{percent(dataset?.summary.establishmentCoverage)}</span>
            </div>
            <div className="indicadores-sintese-linha">
              <span className="indicadores-sintese-chave">Cobertura de leitos:</span>
              <span className="indicadores-sintese-valor">{percent(dataset?.summary.bedCoverage)}</span>
            </div>
            <div className="indicadores-sintese-linha">
              <span className="indicadores-sintese-chave">Estabelecimentos respondentes:</span>
              <span className="indicadores-sintese-valor">{integer(dataset?.summary.establishmentsResponded)}</span>
            </div>
          </div>
        </section>
      </div>

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className={`indicadores-toast indicadores-toast-${toastType}`}
        >
          <CheckCircle2 size={16} className="indicadores-toast-icone" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  )
}
