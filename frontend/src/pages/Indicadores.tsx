import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  Banknote,
  BarChart3,
  BedDouble,
  Calculator,
  CheckCircle2,
  ChevronDown,
  Download,
  Info,
  Loader2,
  TrendingUp,
  Users,
} from 'lucide-react';
import { apiAdmin, baixarArquivoAdmin, ErroApi } from '../lib/api';
import { baixarBlob, formatarData, formatarDataHora } from '../lib/formatos';
import { listarPesquisas, nomeDaPesquisa, type PesquisaResumo } from '../lib/pesquisas';
import './Indicadores.css';

type Metodo = 'PONDERADA' | 'ARITMETICA';
type Categoria = 'GERAL' | 'HOTEL' | 'RESORT' | 'POUSADA';

interface Indicador {
  codigo: string;
  dimensao: string;
  valor: number;
  unidade: string;
}

interface IndicadoresDoPeriodo {
  periodo: {
    id: string;
    nome: string;
    dataInicio: string;
    dataFim: string;
    tipoDado: 'REALIZADO' | 'ESPERADO';
    diarias: number;
  };
  execucaoId: string | null;
  status: 'CONCLUIDO' | 'FALHOU' | null;
  calculadoEm: string | null;
  mensagem: string | null;
  diariasMediasUsadas: { categoria: Categoria; metodo: Metodo; valor: number | null; origem: string }[];
  indicadores: Indicador[];
}

interface IndicadoresDaPesquisa {
  pesquisaId: string;
  periodos: IndicadoresDoPeriodo[];
}

interface PeriodoComIndicadores {
  id: string;
  nome: string;
  dataInicio: string;
  dataFim: string;
  calculado: boolean;
  importado: boolean;
}

const METODOS: { id: Metodo; label: string }[] = [
  { id: 'PONDERADA', label: 'Diária média ponderada' },
  { id: 'ARITMETICA', label: 'Diária média aritmética' },
];

const CATEGORIAS: { id: Categoria; label: string; cor: string }[] = [
  { id: 'GERAL', label: 'Geral / Média Global', cor: '#0f2d6b' },
  { id: 'RESORT', label: 'Resort', cor: '#1d4ed8' },
  { id: 'HOTEL', label: 'Hotel', cor: '#a5b4fc' },
  { id: 'POUSADA', label: 'Pousada', cor: '#5eead4' },
];

// Faixas de ocupação da planilha do OTO (aba TABULAÇÃO).
const FAIXAS = [
  { id: 'EXCELENTE', label: 'Excelente (81–100%)' },
  { id: 'OTIMA', label: 'Ótima (61–80%)' },
  { id: 'BOA', label: 'Boa (41–60%)' },
  { id: 'REGULAR', label: 'Regular (21–40%)' },
  { id: 'RUIM', label: 'Ruim (0–20%)' },
];

const formatPercent = (value: number | null): string =>
  value === null
    ? '—'
    : `${value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

const formatCurrency = (value: number | null): string =>
  value === null
    ? '—'
    : `R$ ${value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const formatInteger = (value: number | null): string =>
  value === null ? '—' : value.toLocaleString('pt-BR', { maximumFractionDigits: 0 });

const formatMillions = (value: number | null): string =>
  value === null
    ? '—'
    : `R$ ${(value / 1_000_000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} Mi`;

function mensagemDeErro(erro: unknown, padrao: string) {
  return erro instanceof Error ? erro.message : padrao;
}

export default function Indicadores() {
  const [pesquisas, setPesquisas] = useState<PesquisaResumo[]>([]);
  const [pesquisaId, setPesquisaId] = useState('');
  const [dados, setDados] = useState<IndicadoresDaPesquisa | null>(null);
  const [periodoId, setPeriodoId] = useState('');
  const [metodo, setMetodo] = useState<Metodo>('PONDERADA');
  const [carregando, setCarregando] = useState(true);
  const [calculando, setCalculando] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [toast, setToast] = useState<{ texto: string; erro: boolean } | null>(null);
  const [periodosExportacao, setPeriodosExportacao] = useState<PeriodoComIndicadores[]>([]);
  const [selecionadosExportacao, setSelecionadosExportacao] = useState<string[]>([]);

  const mostrarToast = (texto: string, comErro = false) => {
    setToast({ texto, erro: comErro });
    window.setTimeout(() => setToast((atual) => (atual?.texto === texto ? null : atual)), 3600);
  };

  const carregarPeriodosExportacao = useCallback(async () => {
    try {
      setPeriodosExportacao(await apiAdmin<PeriodoComIndicadores[]>('/api/indicadores/periodos'));
    } catch {
      setPeriodosExportacao([]);
    }
  }, []);

  useEffect(() => {
    listarPesquisas()
      .then((lista) => {
        setPesquisas(lista);
        setPesquisaId(lista[0]?.id ?? '');
        if (!lista.length) setCarregando(false);
      })
      .catch((falha: unknown) => {
        setErro(mensagemDeErro(falha, 'Não foi possível carregar as pesquisas.'));
        setCarregando(false);
      });
    void carregarPeriodosExportacao();
  }, [carregarPeriodosExportacao]);

  const carregarIndicadores = useCallback(async (id: string) => {
    if (!id) return;
    setCarregando(true);
    setErro(null);
    try {
      const resposta = await apiAdmin<IndicadoresDaPesquisa>(`/api/pesquisas/${id}/indicadores`);
      setDados(resposta);
      setPeriodoId((atual) =>
        resposta.periodos.some((item) => item.periodo.id === atual) ? atual : (resposta.periodos[0]?.periodo.id ?? ''),
      );
    } catch (falha) {
      setDados(null);
      setErro(mensagemDeErro(falha, 'Não foi possível carregar os indicadores.'));
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void carregarIndicadores(pesquisaId);
  }, [pesquisaId, carregarIndicadores]);

  const pesquisa = pesquisas.find((item) => item.id === pesquisaId) ?? null;
  const atual = dados?.periodos.find((item) => item.periodo.id === periodoId) ?? null;
  const temIndicadores = atual?.status === 'CONCLUIDO' && atual.indicadores.length > 0;
  const algumCalculado = dados?.periodos.some((item) => item.status === 'CONCLUIDO') ?? false;

  const valor = useMemo(() => {
    const mapa = new Map((atual?.indicadores ?? []).map((item) => [`${item.codigo}:${item.dimensao}`, item.valor]));
    return (codigo: string, dimensao = 'TOTAL') => mapa.get(`${codigo}:${dimensao}`) ?? null;
  }, [atual]);

  const diaria = (categoria: Categoria) =>
    atual?.diariasMediasUsadas.find((item) => item.categoria === categoria && item.metodo === metodo)?.valor ?? null;

  const ocupacaoGeral = valor('TAXA_OCUPACAO_PONDERADA');
  const turistasTotal = valor('TURISTAS_TOTAL');
  const revparGeral = valor(`REVPAR_${metodo}`, 'GERAL');
  const receitaGeral = valor(`RECEITA_ESTIMADA_${metodo}`, 'GERAL');
  const respondentes = valor('ESTABELECIMENTOS_RESPONDENTES');
  const totalConvites = pesquisa?.totalConvites ?? null;

  // UC09: calcula (ou recalcula) os indicadores de todos os períodos da pesquisa com os parâmetros ativos.
  async function calcular() {
    if (!pesquisaId) return;
    setCalculando(true);
    try {
      const resultado = await apiAdmin<IndicadoresDaPesquisa>(`/api/pesquisas/${pesquisaId}/indicadores/calcular`, {
        method: 'POST',
      });
      setDados(resultado);
      setPeriodoId((anterior) =>
        resultado.periodos.some((item) => item.periodo.id === anterior) ? anterior : (resultado.periodos[0]?.periodo.id ?? ''),
      );
      const falhas = resultado.periodos.filter((item) => item.status === 'FALHOU').length;
      mostrarToast(
        falhas ? `Cálculo concluído com ${falhas} período(s) sem respondentes.` : 'Indicadores calculados com sucesso.',
        falhas > 0,
      );
      void carregarPeriodosExportacao();
    } catch (falha) {
      mostrarToast(mensagemDeErro(falha, 'Não foi possível calcular os indicadores.'), true);
    } finally {
      setCalculando(false);
    }
  }

  async function exportar(caminho: string, nomeArquivo: string) {
    setExportando(true);
    try {
      baixarBlob(await baixarArquivoAdmin(caminho), nomeArquivo);
      mostrarToast('Relatório CSV exportado com sucesso.');
    } catch (falha) {
      mostrarToast(falha instanceof ErroApi ? falha.message : 'Não foi possível exportar o arquivo no momento.', true);
    } finally {
      setExportando(false);
    }
  }

  function alternarPeriodoExportacao(id: string) {
    setSelecionadosExportacao((lista) => (lista.includes(id) ? lista.filter((item) => item !== id) : [...lista, id]));
  }

  const fluxo = [
    { label: 'Meios de hospedagem regulares', valor: valor('TURISTAS_MEIOS_REGULARES') },
    { label: 'Rede de hospedagem complementar (RHC)', valor: valor('TURISTAS_RHC') },
    { label: 'Day use', valor: valor('TURISTAS_DAY_USE') },
  ];

  return (
    <div className="indicadores-page">
      <div className="indicadores-container">
        <div className="indicadores-header">
          <div className="indicadores-header-info">
            <div className="indicadores-kicker">
              <span className="indicadores-kicker-destaque">RELATÓRIO EXECUTIVO</span>
              <span>•</span>
              <span>{pesquisa ? pesquisa.codigo : 'Série Histórica Consolidada'}</span>
            </div>
            <h1 className="indicadores-titulo">Indicadores Consolidados de Turismo</h1>
            <p className="indicadores-subtitulo">
              Métricas consolidadas de ocupação, fluxo e desempenho financeiro por período e segmento.
            </p>
          </div>

          <div className="indicadores-header-acoes">
            <button
              type="button"
              onClick={() => void calcular()}
              className="indicadores-btn-calcular"
              disabled={!pesquisaId || calculando}
            >
              {calculando ? <Loader2 size={14} className="indicadores-girando" /> : <Calculator size={14} strokeWidth={2.2} />}
              <span>{algumCalculado ? 'Recalcular indicadores' : 'Calcular indicadores'}</span>
            </button>
            <button
              type="button"
              onClick={() => void exportar(`/api/pesquisas/${pesquisaId}/indicadores/exportar.csv`, `indicadores-${pesquisa?.codigo ?? pesquisaId}.csv`)}
              className="indicadores-btn-exportar"
              disabled={!algumCalculado || exportando}
            >
              <Download size={14} strokeWidth={2.2} />
              <span>Exportar pesquisa (.csv)</span>
            </button>
          </div>
        </div>

        <section aria-label="Filtros" className="indicadores-filtros-card">
          <div className="indicadores-filtro-grupo">
            <label htmlFor="pesquisa-select" className="indicadores-filtro-label">
              Pesquisa
            </label>
            <div className="indicadores-select-wrapper">
              <select
                id="pesquisa-select"
                value={pesquisaId}
                onChange={(e) => setPesquisaId(e.target.value)}
                className="indicadores-select"
                disabled={!pesquisas.length}
              >
                {pesquisas.length === 0 && <option value="">Nenhuma pesquisa criada</option>}
                {pesquisas.map((item) => (
                  <option key={item.id} value={item.id}>
                    {nomeDaPesquisa(item)}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} className="indicadores-select-icone" />
            </div>
          </div>

          <div className="indicadores-filtro-grupo">
            <label htmlFor="period-select" className="indicadores-filtro-label">
              Período de referência
            </label>
            <div className="indicadores-select-wrapper">
              <select
                id="period-select"
                value={periodoId}
                onChange={(e) => setPeriodoId(e.target.value)}
                className="indicadores-select"
                disabled={!dados?.periodos.length}
              >
                {(dados?.periodos ?? []).map(({ periodo }) => (
                  <option key={periodo.id} value={periodo.id}>
                    {periodo.nome} ({formatarData(periodo.dataInicio)} a {formatarData(periodo.dataFim)})
                  </option>
                ))}
              </select>
              <ChevronDown size={14} className="indicadores-select-icone" />
            </div>
          </div>

          <div className="indicadores-filtro-grupo">
            <label htmlFor="metodo-select" className="indicadores-filtro-label">
              Método da diária média
            </label>
            <div className="indicadores-select-wrapper">
              <select
                id="metodo-select"
                value={metodo}
                onChange={(e) => setMetodo(e.target.value as Metodo)}
                className="indicadores-select"
              >
                {METODOS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} className="indicadores-select-icone" />
            </div>
          </div>

          <div className="indicadores-auditoria-meta">
            <BadgeCheck size={18} strokeWidth={2} className="indicadores-auditoria-icone" />
            <div className="indicadores-auditoria-texto">
              <span className="indicadores-auditoria-titulo">
                {respondentes !== null && totalConvites !== null
                  ? `${formatInteger(respondentes)} de ${formatInteger(totalConvites)} respondentes`
                  : 'Sem cálculo'}
              </span>
              <span className="indicadores-auditoria-data">
                {atual?.calculadoEm ? `Calculado em ${formatarDataHora(atual.calculadoEm)}` : 'Ainda não calculado'}
              </span>
            </div>
          </div>
        </section>

        {erro && (
          <div className="indicadores-aviso indicadores-aviso-erro" role="alert">
            <AlertTriangle size={16} />
            <span>{erro}</span>
          </div>
        )}

        {!erro && !carregando && pesquisas.length === 0 && (
          <div className="indicadores-aviso" role="status">
            <Info size={16} />
            <span>Nenhuma pesquisa criada ainda. Crie uma pesquisa e aguarde as respostas para calcular os indicadores.</span>
          </div>
        )}

        {!erro && !carregando && atual && !temIndicadores && (
          <div className={`indicadores-aviso${atual.status === 'FALHOU' ? ' indicadores-aviso-erro' : ''}`} role="status">
            {atual.status === 'FALHOU' ? <AlertTriangle size={16} /> : <Info size={16} />}
            <span>
              {atual.status === 'FALHOU'
                ? `O último cálculo deste período falhou: ${atual.mensagem ?? 'sem respondentes.'}`
                : 'Os indicadores deste período ainda não foram calculados. Use "Calcular indicadores" quando houver respostas.'}
            </span>
          </div>
        )}

        {temIndicadores && atual?.mensagem && (
          <div className="indicadores-aviso" role="status">
            <Info size={16} />
            <span>{atual.mensagem}</span>
          </div>
        )}

        {carregando && (
          <div className="indicadores-aviso" role="status">
            <Loader2 size={16} className="indicadores-girando" />
            <span>Carregando indicadores...</span>
          </div>
        )}

        {temIndicadores && atual && (
          <>
            <section aria-label="Indicadores principais" className="indicadores-kpi-grid">
              <article className="indicadores-kpi-card">
                <div className="indicadores-kpi-body">
                  <div className="indicadores-kpi-topo">
                    <h2 className="indicadores-kpi-label">OCUPAÇÃO PONDERADA</h2>
                    <div className="indicadores-kpi-icone">
                      <BedDouble size={16} strokeWidth={2} />
                    </div>
                  </div>
                  <div className="indicadores-kpi-valor-linha">
                    <span className="indicadores-kpi-valor">{formatPercent(ocupacaoGeral)}</span>
                    <span className="indicadores-kpi-badge">{atual.periodo.tipoDado === 'ESPERADO' ? 'Expectativa' : 'Realizado'}</span>
                  </div>
                </div>
                <div className="indicadores-kpi-rodape">Ponderada pela quantidade de leitos dos respondentes</div>
              </article>

              <article className="indicadores-kpi-card">
                <div className="indicadores-kpi-body">
                  <div className="indicadores-kpi-topo">
                    <h2 className="indicadores-kpi-label">FLUXO DE TURISTAS</h2>
                    <div className="indicadores-kpi-icone">
                      <Users size={16} strokeWidth={2} />
                    </div>
                  </div>
                  <div className="indicadores-kpi-valor-linha">
                    <span className="indicadores-kpi-valor">{formatInteger(turistasTotal)}</span>
                    <span className="indicadores-kpi-unidade">turistas</span>
                  </div>
                </div>
                <div className="indicadores-kpi-rodape">
                  {formatInteger(valor('TURISTAS_POR_DIA'))} turistas/dia em {atual.periodo.diarias}{' '}
                  {atual.periodo.diarias === 1 ? 'diária' : 'diárias'}
                </div>
              </article>

              <article className="indicadores-kpi-card">
                <div className="indicadores-kpi-body">
                  <div className="indicadores-kpi-topo">
                    <h2 className="indicadores-kpi-label">REVPAR GERAL</h2>
                    <div className="indicadores-kpi-icone">
                      <BarChart3 size={16} strokeWidth={2} />
                    </div>
                  </div>
                  <div className="indicadores-kpi-valor-linha">
                    <span className="indicadores-kpi-valor">{formatCurrency(revparGeral)}</span>
                  </div>
                </div>
                <div className="indicadores-kpi-rodape indicadores-kpi-rodape-formula">
                  Diária ({formatCurrency(diaria('GERAL'))}) × Ocupação ({formatPercent(valor('TAXA_OCUPACAO_POR_TIPO', 'GERAL'))})
                </div>
              </article>

              <article className="indicadores-kpi-card">
                <div className="indicadores-kpi-body">
                  <div className="indicadores-kpi-topo">
                    <h2 className="indicadores-kpi-label">RECEITA ESTIMADA SETOR</h2>
                    <div className="indicadores-kpi-icone">
                      <Banknote size={16} strokeWidth={2} />
                    </div>
                  </div>
                  <div className="indicadores-kpi-valor-linha">
                    <span className="indicadores-kpi-valor indicadores-kpi-valor-destaque">{formatMillions(receitaGeral)}</span>
                    <span className="indicadores-kpi-unidade">BRL</span>
                  </div>
                </div>
                <div className="indicadores-kpi-rodape">Projeção de receita de hospedagem no período</div>
              </article>
            </section>

            <section aria-label="RevPAR por Tipo de Estabelecimento" className="indicadores-revpar-card">
              <div className="indicadores-revpar-header">
                <div className="indicadores-revpar-titulo-grupo">
                  <div className="indicadores-revpar-titulo-linha">
                    <h2 className="indicadores-revpar-titulo">RevPAR por Tipo de Estabelecimento</h2>
                    <span className="indicadores-tag-amostra">
                      {metodo === 'PONDERADA' ? 'Média ponderada' : 'Média aritmética'}
                    </span>
                  </div>
                  <p className="indicadores-revpar-subtitulo">
                    Ocupação, diária média, rendimento por UH disponível e receita estimada de cada segmento.
                  </p>
                </div>

                <div className="indicadores-revpar-formula">
                  <Info size={14} className="indicadores-revpar-formula-icone" />
                  <span>Fórmula: Diária média × Taxa de Ocupação</span>
                </div>
              </div>

              <div className="indicadores-tabela-wrapper">
                <table className="indicadores-tabela">
                  <thead>
                    <tr>
                      <th scope="col">TIPO / CATEGORIA</th>
                      <th scope="col" className="col-num">TAXA DE OCUPAÇÃO</th>
                      <th scope="col" className="col-num">DIÁRIA MÉDIA</th>
                      <th scope="col" className="col-num">REVPAR CALCULADO</th>
                      <th scope="col" className="col-num">RECEITA ESTIMADA</th>
                    </tr>
                  </thead>
                  <tbody>
                    {CATEGORIAS.map((categoria) => {
                      const global = categoria.id === 'GERAL';
                      return (
                        <tr key={categoria.id} className={global ? 'linha-destaque' : undefined}>
                          <td>
                            <div className="indicadores-celula-categoria">
                              <span
                                className={`indicadores-ponto ${global ? 'indicadores-ponto-geral' : ''}`}
                                style={{ backgroundColor: categoria.cor }}
                                aria-hidden="true"
                              />
                              <span>{categoria.label}</span>
                            </div>
                          </td>
                          <td className="col-num">{formatPercent(valor('TAXA_OCUPACAO_POR_TIPO', categoria.id))}</td>
                          <td className="col-num">{formatCurrency(diaria(categoria.id))}</td>
                          <td className="col-num indicadores-revpar-valor">
                            {formatCurrency(valor(`REVPAR_${metodo}`, categoria.id))}
                          </td>
                          <td className="col-num">{formatCurrency(valor(`RECEITA_ESTIMADA_${metodo}`, categoria.id))}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="indicadores-revpar-rodape">
                <span>
                  * RevPAR = Revenue Per Available Room. Diárias médias dos parâmetros de cálculo
                  {atual.diariasMediasUsadas.some((item) => item.origem === 'PERIODO') ? ' (com valores próprios do período)' : ''}.
                </span>
                <span>Segmento sem respondentes aparece como “—”.</span>
              </div>
            </section>

            <section aria-label="Síntese Analítica" className="indicadores-sintese-card">
              <div className="indicadores-sintese-topo">
                <div className="indicadores-sintese-kicker">
                  <TrendingUp size={14} strokeWidth={2.3} />
                  <span>SÍNTESE ANALÍTICA</span>
                </div>
                <h2 className="indicadores-sintese-titulo">Desempenho do Período · {atual.periodo.nome}</h2>
                <p className="indicadores-sintese-texto">
                  A taxa média de ocupação ponderada foi de <strong>{formatPercent(ocupacaoGeral)}</strong>, com{' '}
                  <strong>{formatInteger(turistasTotal)}</strong> turistas estimados no período.
                </p>
              </div>

              <div className="indicadores-sintese-grade">
                <div className="indicadores-sintese-box">
                  <h3 className="indicadores-sintese-subtitulo">Composição do fluxo</h3>
                  {fluxo.map((item) => (
                    <div key={item.label} className="indicadores-sintese-linha">
                      <span className="indicadores-sintese-chave">{item.label}:</span>
                      <span className="indicadores-sintese-valor">{formatInteger(item.valor)} turistas</span>
                    </div>
                  ))}
                  <div className="indicadores-sintese-linha">
                    <span className="indicadores-sintese-chave">Day use por dia:</span>
                    <span className="indicadores-sintese-valor">{formatInteger(valor('TURISTAS_DAY_USE_POR_DIA'))} turistas/dia</span>
                  </div>
                </div>

                <div className="indicadores-sintese-box">
                  <h3 className="indicadores-sintese-subtitulo">Cobertura da amostra</h3>
                  <div className="indicadores-sintese-linha">
                    <span className="indicadores-sintese-chave">Estabelecimentos respondentes:</span>
                    <span className="indicadores-sintese-valor-positivo">
                      {formatInteger(respondentes)} ({formatPercent(valor('COBERTURA_ESTABELECIMENTOS'))})
                    </span>
                  </div>
                  <div className="indicadores-sintese-linha">
                    <span className="indicadores-sintese-chave">Cobertura de leitos:</span>
                    <span className="indicadores-sintese-valor">{formatPercent(valor('COBERTURA_LEITOS'))}</span>
                  </div>
                  <div className="indicadores-sintese-linha">
                    <span className="indicadores-sintese-chave">Cobertura de leitos reais:</span>
                    <span className="indicadores-sintese-valor">{formatPercent(valor('COBERTURA_LEITOS_REAIS'))}</span>
                  </div>
                </div>

                <div className="indicadores-sintese-box">
                  <h3 className="indicadores-sintese-subtitulo">Estabelecimentos por faixa de ocupação</h3>
                  {FAIXAS.map((faixa) => (
                    <div key={faixa.id} className="indicadores-sintese-linha">
                      <span className="indicadores-sintese-chave">{faixa.label}:</span>
                      <span className="indicadores-sintese-valor">
                        {formatInteger(valor('ESTABELECIMENTOS_POR_FAIXA', faixa.id))} (
                        {formatPercent(valor('ESTABELECIMENTOS_POR_FAIXA_PERCENTUAL', faixa.id))})
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </>
        )}

        <section aria-label="Exportar por período" className="indicadores-sintese-card">
          <div className="indicadores-sintese-topo">
            <div className="indicadores-sintese-kicker">
              <Download size={14} strokeWidth={2.3} />
              <span>EXPORTAÇÃO POR PERÍODO</span>
            </div>
            <p className="indicadores-sintese-texto">
              Escolha os períodos (calculados ou importados do histórico) para baixar os indicadores em um único CSV.
            </p>
          </div>
          {periodosExportacao.length === 0 ? (
            <p className="indicadores-sintese-texto">Nenhum período com indicadores ainda.</p>
          ) : (
            <div className="indicadores-exportacao-lista">
              {periodosExportacao.map((item) => (
                <label key={item.id} className="indicadores-exportacao-item">
                  <input
                    type="checkbox"
                    checked={selecionadosExportacao.includes(item.id)}
                    onChange={() => alternarPeriodoExportacao(item.id)}
                  />
                  <span>
                    {item.nome} <small>({[item.calculado && 'calculado', item.importado && 'importado'].filter(Boolean).join(' e ')})</small>
                  </span>
                </label>
              ))}
            </div>
          )}
          <div>
            <button
              type="button"
              className="indicadores-btn-exportar"
              disabled={!selecionadosExportacao.length || exportando}
              onClick={() =>
                void exportar(`/api/indicadores/exportar.csv?periodoIds=${selecionadosExportacao.join(',')}`, 'indicadores-periodos.csv')
              }
            >
              <Download size={14} strokeWidth={2.2} />
              <span>Exportar períodos selecionados (.csv)</span>
            </button>
          </div>
        </section>
      </div>

      {toast && (
        <div role="status" aria-live="polite" className={`indicadores-toast${toast.erro ? ' indicadores-toast-erro' : ''}`}>
          {toast.erro ? <AlertTriangle size={16} className="indicadores-toast-icone" /> : <CheckCircle2 size={16} className="indicadores-toast-icone" />}
          <span>{toast.texto}</span>
        </div>
      )}
    </div>
  );
}
