import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  RotateCcw,
  Download,
  Save,
  Info,
  Lock,
  CheckSquare,
  CheckCircle2,
  AlertTriangle,
  X,
  SlidersHorizontal,
  Calculator,
  Receipt,
  History,
  Loader2,
} from 'lucide-react';
import { apiAdmin, ErroApi, type CampoInvalido } from '../lib/api';
import './Parametros.css';

type Categoria = 'GERAL' | 'HOTEL' | 'RESORT' | 'POUSADA';
type Metodo = 'ARITMETICA' | 'PONDERADA';

interface DiariaMedia {
  categoria: Categoria;
  metodo: Metodo;
  valor: number | null;
}

interface ConjuntoParametros {
  id: string;
  ativo: boolean;
  percentualDayUse: number;
  diariasMedias: DiariaMedia[];
  observacao: string | null;
  criadoEm: string;
  criadoPor: { id: string; nome: string };
}

interface Inventario {
  total: number;
  totalUh: number;
  totalLeitos: number | null;
  estabelecimentos: {
    id: string;
    tipoHospedagem: string;
    totalUh: number;
    leitosMedios: number | null;
  }[];
  rhc: {
    totalUh: number;
    leitosMinPorUh: number;
    leitosMaxPorUh: number;
    totalLeitos: number | null;
  } | null;
}

interface PeriodoReferencia {
  id: string;
  nome: string;
  dataInicio: string;
  dataFim: string;
  tipoDado: 'REALIZADO' | 'ESPERADO';
}

interface PesquisaResumo {
  id: string;
  codigo: string;
  periodos: PeriodoReferencia[];
}

interface DiariaDoPeriodo {
  categoria: Categoria;
  metodo: Metodo;
  valorPeriodo: number | null;
  valorPadrao: number | null;
  valorUsado: number | null;
  origem: 'PERIODO' | 'PARAMETROS' | null;
  atualizadoEm: string | null;
  atualizadoPor: { id: string; nome: string } | null;
}

interface DiariasPeriodoResposta {
  periodo: PeriodoReferencia;
  diariasMedias: DiariaDoPeriodo[];
}

interface Formulario {
  percentualDayUse: string;
  diarias: Record<string, string>;
  observacao: string;
}

type Erros = Record<string, string>;

const CATEGORIAS: { valor: Categoria; nome: string; subtitulo: string }[] = [
  { valor: 'GERAL', nome: 'Geral', subtitulo: 'Hotéis, resorts e pousadas' },
  { valor: 'HOTEL', nome: 'Hotel', subtitulo: 'Hotéis cadastrados no inventário' },
  { valor: 'RESORT', nome: 'Resort', subtitulo: 'Resorts cadastrados no inventário' },
  { valor: 'POUSADA', nome: 'Pousada', subtitulo: 'Pousadas cadastradas no inventário' },
];

const METODOS: { valor: Metodo; nome: string }[] = [
  { valor: 'ARITMETICA', nome: 'Média aritmética' },
  { valor: 'PONDERADA', nome: 'Média ponderada' },
];

// Faixas fixas da planilha do OTO (aba TABULAÇÃO); o cálculo do backend usa as mesmas.
const FAIXAS = [
  { nome: 'Excelente', min: 81, max: 100, estilo: 'excelente' },
  { nome: 'Ótima', min: 61, max: 80, estilo: 'otima' },
  { nome: 'Boa', min: 41, max: 60, estilo: 'boa' },
  { nome: 'Regular', min: 21, max: 40, estilo: 'regular' },
  { nome: 'Ruim', min: 0, max: 20, estilo: 'ruim' },
];

const chave = (categoria: Categoria, metodo: Metodo) => `${categoria}:${metodo}`;

const numeroBr = (valor: number, casas = 0) =>
  valor.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });

const textoDoNumero = (valor: number | null | undefined) =>
  valor === null || valor === undefined ? '' : String(valor).replace('.', ',');

function lerNumero(texto: string): number | null {
  const limpo = texto.trim();
  // "1.234,56" (formato brasileiro) ou "1234.56": a vírgula, quando existe, é a casa decimal.
  const normalizado = limpo.includes(',') ? limpo.replace(/\./g, '').replace(',', '.') : limpo;
  if (normalizado === '') return null;
  const numero = Number(normalizado);
  return Number.isFinite(numero) ? numero : NaN;
}

const duasCasas = (valor: number) => Math.abs(Math.round(valor * 100) - valor * 100) < 1e-6;

function formatarData(iso: string) {
  const [ano, mes, dia] = iso.slice(0, 10).split('-');
  return `${dia}/${mes}/${ano}`;
}

function formatarDataHora(iso: string) {
  return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

function formularioDe(conjunto: ConjuntoParametros): Formulario {
  return {
    percentualDayUse: textoDoNumero(conjunto.percentualDayUse),
    diarias: Object.fromEntries(
      conjunto.diariasMedias.map((item) => [chave(item.categoria, item.metodo), textoDoNumero(item.valor)])
    ),
    observacao: '',
  };
}

function validarDiaria(texto: string): string | null {
  const valor = lerNumero(texto);
  if (valor === null) return null;
  if (Number.isNaN(valor)) return 'Informe um número';
  if (valor < 0) return 'A diária média não pode ser negativa';
  if (!duasCasas(valor)) return 'Use no máximo 2 casas decimais';
  return null;
}

export default function Parametros() {
  const [ativo, setAtivo] = useState<ConjuntoParametros | null>(null);
  const [historico, setHistorico] = useState<ConjuntoParametros[]>([]);
  const [inventario, setInventario] = useState<Inventario | null>(null);
  const [periodos, setPeriodos] = useState<PeriodoReferencia[]>([]);
  const [formulario, setFormulario] = useState<Formulario | null>(null);

  const [carregando, setCarregando] = useState(true);
  const [erroCarregamento, setErroCarregamento] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erros, setErros] = useState<Erros>({});
  const [toast, setToast] = useState<{ texto: string; erro?: boolean } | null>(null);

  const [categoriaPeriodo, setCategoriaPeriodo] = useState<Categoria | null>(null);

  const mostrarToast = (texto: string, erro = false) => {
    setToast({ texto, erro });
    window.setTimeout(() => setToast((atual) => (atual?.texto === texto ? null : atual)), 3600);
  };

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErroCarregamento(null);
    try {
      const [parametros, lista, estabelecimentos, pesquisas] = await Promise.all([
        apiAdmin<ConjuntoParametros>('/api/parametros'),
        apiAdmin<ConjuntoParametros[]>('/api/parametros/historico'),
        apiAdmin<Inventario>('/api/estabelecimentos'),
        apiAdmin<PesquisaResumo[]>('/api/pesquisas'),
      ]);
      setAtivo(parametros);
      setHistorico(lista);
      setInventario(estabelecimentos);
      setFormulario(formularioDe(parametros));

      const unicos = new Map<string, PeriodoReferencia>();
      pesquisas.forEach((pesquisa) => pesquisa.periodos.forEach((periodo) => unicos.set(periodo.id, periodo)));
      setPeriodos(
        [...unicos.values()].sort((a, b) => b.dataInicio.localeCompare(a.dataInicio) || a.nome.localeCompare(b.nome))
      );
    } catch (erro) {
      setErroCarregamento(erro instanceof ErroApi ? erro.message : 'Não foi possível carregar os parâmetros.');
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const resumoInventario = useMemo(() => {
    if (!inventario) return null;
    const leitosMeios = inventario.estabelecimentos.reduce((soma, item) => soma + (item.leitosMedios ?? 0), 0);
    const semLeitos = inventario.estabelecimentos.filter((item) => item.leitosMedios === null).length;
    const rhc = inventario.rhc;
    const leitosRhc = rhc ? rhc.totalUh * ((rhc.leitosMinPorUh + rhc.leitosMaxPorUh) / 2) : null;
    const uhPorCategoria: Record<Categoria, number> = { GERAL: 0, HOTEL: 0, RESORT: 0, POUSADA: 0 };
    for (const item of inventario.estabelecimentos) {
      if (item.tipoHospedagem === 'HOTEL' || item.tipoHospedagem === 'RESORT' || item.tipoHospedagem === 'POUSADA') {
        uhPorCategoria[item.tipoHospedagem] += item.totalUh;
        uhPorCategoria.GERAL += item.totalUh;
      }
    }
    return { leitosMeios, semLeitos, leitosRhc, uhPorCategoria };
  }, [inventario]);

  const alterado = useMemo(() => {
    if (!ativo || !formulario) return false;
    const original = formularioDe(ativo);
    return (
      original.percentualDayUse !== formulario.percentualDayUse ||
      Object.keys(original.diarias).some((k) => (original.diarias[k] ?? '') !== (formulario.diarias[k] ?? '')) ||
      formulario.observacao.trim() !== ''
    );
  }, [ativo, formulario]);

  function alterarDayUse(valor: string) {
    setFormulario((atual) => atual && { ...atual, percentualDayUse: valor });
    setErros(({ percentualDayUse: _d, geral: _g, ...resto }) => resto);
  }

  function alterarDiaria(categoria: Categoria, metodo: Metodo, valor: string) {
    const k = chave(categoria, metodo);
    setFormulario((atual) => atual && { ...atual, diarias: { ...atual.diarias, [k]: valor } });
    setErros(({ [k]: _d, geral: _g, ...resto }) => resto);
  }

  function validar(dados: Formulario): Erros {
    const novos: Erros = {};
    const dayUse = lerNumero(dados.percentualDayUse);
    if (dayUse === null || Number.isNaN(dayUse)) {
      novos.percentualDayUse = 'Informe o % de day use';
    } else if (dayUse < 0 || dayUse > 99.99) {
      novos.percentualDayUse = 'O % de day use deve estar entre 0 e 99,99';
    } else if (!duasCasas(dayUse)) {
      novos.percentualDayUse = 'Use no máximo 2 casas decimais';
    }
    for (const categoria of CATEGORIAS) {
      for (const metodo of METODOS) {
        const k = chave(categoria.valor, metodo.valor);
        const erro = validarDiaria(dados.diarias[k] ?? '');
        if (erro) novos[k] = erro;
      }
    }
    if (dados.observacao.trim().length > 500) {
      novos.observacao = 'A observação deve ter no máximo 500 caracteres';
    }
    return novos;
  }

  function errosDoBackend(campos: CampoInvalido[], enviadas: DiariaMedia[]): Erros {
    const novos: Erros = {};
    for (const { campo, mensagem } of campos) {
      const daDiaria = campo.match(/^diariasMedias\.(\d+)/);
      if (daDiaria && enviadas[Number(daDiaria[1])]) {
        const item = enviadas[Number(daDiaria[1])];
        novos[chave(item.categoria, item.metodo)] = mensagem;
      } else if (campo === 'percentualDayUse' || campo === 'observacao') {
        novos[campo] = mensagem;
      } else {
        novos.geral = mensagem;
      }
    }
    return novos;
  }

  async function handleSalvar() {
    if (!formulario || salvando) return;
    const encontrados = validar(formulario);
    setErros(encontrados);
    if (Object.keys(encontrados).length > 0) {
      mostrarToast('Confira os campos destacados.', true);
      return;
    }

    const diariasMedias: DiariaMedia[] = CATEGORIAS.flatMap((categoria) =>
      METODOS.map((metodo) => ({
        categoria: categoria.valor,
        metodo: metodo.valor,
        valor: lerNumero(formulario.diarias[chave(categoria.valor, metodo.valor)] ?? ''),
      }))
    );

    setSalvando(true);
    try {
      const novo = await apiAdmin<ConjuntoParametros>('/api/parametros', {
        method: 'PUT',
        body: JSON.stringify({
          percentualDayUse: lerNumero(formulario.percentualDayUse),
          diariasMedias,
          observacao: formulario.observacao.trim() || undefined,
        }),
      });
      setAtivo(novo);
      setFormulario(formularioDe(novo));
      setHistorico((anteriores) => [novo, ...anteriores.map((item) => ({ ...item, ativo: false }))]);
      mostrarToast('Parâmetros salvos. Recalcule as pesquisas em Indicadores para aplicar os novos valores.');
    } catch (erro) {
      if (erro instanceof ErroApi && erro.campos?.length) {
        setErros(errosDoBackend(erro.campos, diariasMedias));
      } else {
        setErros({ geral: erro instanceof ErroApi ? erro.message : 'Não foi possível salvar os parâmetros.' });
      }
      mostrarToast('Os parâmetros não foram salvos.', true);
    } finally {
      setSalvando(false);
    }
  }

  function handleCancelar() {
    if (!ativo) return;
    setFormulario(formularioDe(ativo));
    setErros({});
    mostrarToast('Alterações descartadas.');
  }

  function handleExportar() {
    if (!ativo) return;
    const blob = new Blob([JSON.stringify(ativo, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `parametros-calculo-${ativo.criadoEm.slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    mostrarToast('Parâmetros ativos exportados em JSON.');
  }

  if (carregando) {
    return (
      <div className="parametros-page">
        <div className="parametros-container">
          <section className="parametros-card parametros-estado">
            <Loader2 size={22} className="parametros-girando" />
            <p>Carregando parâmetros...</p>
          </section>
        </div>
      </div>
    );
  }

  if (erroCarregamento || !ativo || !formulario) {
    return (
      <div className="parametros-page">
        <div className="parametros-container">
          <section className="parametros-card parametros-estado">
            <AlertTriangle size={24} className="parametros-icone-alerta" />
            <p>{erroCarregamento ?? 'Nenhum conjunto de parâmetros ativo.'}</p>
            <button type="button" onClick={carregar} className="parametros-btn parametros-btn-secundario">
              <RotateCcw size={14} />
              Tentar novamente
            </button>
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className="parametros-page">
      <div className="parametros-container">
        <div className="parametros-header">
          <div className="parametros-header-info">
            <div className="parametros-kicker">
              <span className="parametros-kicker-badge">Administração do Sistema</span>
              <span>• Modelo Matemático &amp; Regras de Indicadores</span>
            </div>
            <h1 className="parametros-titulo">Parâmetros e Fórmulas de Cálculo de Indicadores</h1>
            <p className="parametros-subtitulo">
              Parâmetros usados no cálculo dos indicadores (UC10): percentual de day use e diárias
              médias por tipo de hospedagem, com ajuste por período quando a pesquisa de diária do
              mês ou feriado tiver outro valor.
            </p>
          </div>

          <div className="parametros-header-acoes">
            <div className="parametros-ciclo-box">
              <Calendar size={16} className="parametros-icone-azul" />
              <div className="parametros-ciclo-info">
                <span className="parametros-ciclo-label">Conjunto ativo</span>
                <span className="parametros-ciclo-valor">
                  {formatarDataHora(ativo.criadoEm)} · {ativo.criadoPor.nome}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleCancelar}
              disabled={!alterado}
              className="parametros-btn parametros-btn-secundario"
            >
              <RotateCcw size={14} />
              Restaurar
            </button>

            <button type="button" onClick={handleExportar} className="parametros-btn parametros-btn-secundario">
              <Download size={14} />
              Exportar
            </button>

            <button
              type="button"
              onClick={handleSalvar}
              disabled={salvando}
              className="parametros-btn parametros-btn-primario"
            >
              {salvando ? <Loader2 size={14} className="parametros-girando" /> : <Save size={14} />}
              Salvar Parâmetros
            </button>
          </div>
        </div>

        {erros.geral && (
          <div className="parametros-alerta-erro" role="alert">
            <AlertTriangle size={15} />
            <span>{erros.geral}</span>
          </div>
        )}

        <section className="parametros-card">
          <div className="parametros-secao-topo">
            <div className="parametros-secao-titulo-grupo">
              <span className="parametros-passo-badge">1</span>
              <h2 className="parametros-secao-titulo">Capacidade e Dimensionamento de Leitos (UH)</h2>
            </div>
            <span className="parametros-secao-tag">Inventário</span>
          </div>

          <div className="parametros-formula-box">
            <p>
              <span className="parametros-formula-destaque">Σ</span>
              Leitos médios por UH = (mínimo + máximo de leitos por UH) / 2
            </p>
            <p>
              <span className="parametros-formula-destaque">Σ</span>
              Leitos médios do meio de hospedagem = UH × leitos médios por UH
            </p>
          </div>

          <div className="parametros-grid-3">
            <div className="parametros-campo">
              <span className="parametros-label">Meios de hospedagem ativos</span>
              <div className="parametros-valor-leitura">{numeroBr(inventario?.total ?? 0)}</div>
            </div>
            <div className="parametros-campo">
              <span className="parametros-label">UHs no inventário</span>
              <div className="parametros-valor-leitura">{numeroBr(inventario?.totalUh ?? 0)} UH</div>
            </div>
            <div className="parametros-campo">
              <span className="parametros-label">Leitos médios dos meios de hospedagem</span>
              <div className="parametros-valor-leitura parametros-valor-destaque">
                {numeroBr(resumoInventario?.leitosMeios ?? 0, 1)} leitos
              </div>
            </div>
          </div>

          <div className="parametros-info-box">
            <Info size={16} className="parametros-icone-info" />
            <p>
              O mínimo e o máximo de leitos por UH vêm do inventário de cada estabelecimento (aba MH
              da planilha do OTO).
              {resumoInventario && resumoInventario.semLeitos > 0 && (
                <>
                  {' '}
                  <strong>
                    {resumoInventario.semLeitos}{' '}
                    {resumoInventario.semLeitos === 1 ? 'estabelecimento está' : 'estabelecimentos estão'} sem
                    leitos por UH no cadastro.
                  </strong>
                </>
              )}
            </p>
          </div>
        </section>

        <section className="parametros-card">
          <div className="parametros-secao-topo">
            <div className="parametros-secao-titulo-grupo">
              <span className="parametros-passo-badge">2</span>
              <h2 className="parametros-secao-titulo">
                Projeção de Fluxo de Turistas (Regulares, Não Respondentes e RHC)
              </h2>
            </div>
            <span className="parametros-secao-tag">Expansão Amostral</span>
          </div>

          <div className="parametros-formula-box parametros-formula-grid">
            <p>
              <span className="parametros-formula-destaque">2.1</span> Respondentes = leitos médios ×
              taxa de ocupação × diárias do período
            </p>
            <p>
              <span className="parametros-formula-destaque">2.2</span> Não respondentes = (leitos
              totais - leitos respondentes) × taxa ponderada × diárias
            </p>
            <p>
              <span className="parametros-formula-destaque">2.3</span> Meios regulares = turistas
              respondentes + turistas não respondentes
            </p>
            <p>
              <span className="parametros-formula-destaque">2.4</span> Turistas RHC = leitos médios
              do RHC × taxa ponderada × diárias
            </p>
          </div>

          <div className="parametros-grid-4">
            <div className="parametros-campo">
              <span className="parametros-label">Diárias do período</span>
              <div className="parametros-valor-leitura">nº de dias do período</div>
            </div>
            <div className="parametros-campo">
              <span className="parametros-label">Leitos reais no inventário</span>
              <div className="parametros-valor-leitura">
                {inventario?.totalLeitos === null || inventario?.totalLeitos === undefined
                  ? 'incompleto'
                  : `${numeroBr(inventario.totalLeitos)} leitos`}
              </div>
            </div>
            <div className="parametros-campo">
              <span className="parametros-label">UHs do RHC</span>
              <div className="parametros-valor-leitura">
                {inventario?.rhc ? `${numeroBr(inventario.rhc.totalUh)} UH` : 'não cadastrado'}
              </div>
            </div>
            <div className="parametros-campo">
              <span className="parametros-label">Leitos médios do RHC</span>
              <div className="parametros-valor-leitura">
                {resumoInventario?.leitosRhc === null || resumoInventario?.leitosRhc === undefined
                  ? 'não cadastrado'
                  : `${numeroBr(resumoInventario.leitosRhc, 1)} leitos`}
              </div>
            </div>
          </div>
        </section>

        <div className="parametros-grid-2">
          <section className="parametros-card">
            <div className="parametros-secao-topo">
              <div className="parametros-secao-titulo-grupo">
                <span className="parametros-passo-badge">3</span>
                <h2 className="parametros-secao-titulo">Day Use e Turistas Totais no Destino</h2>
              </div>
              <span className="parametros-secao-tag">Editável</span>
            </div>

            <div className="parametros-formula-box">
              <p>
                <span className="parametros-formula-destaque">3.1</span> Day use/dia = hospedados /
                (1 - % day use) - hospedados
              </p>
              <p>
                <span className="parametros-formula-destaque">3.2</span> Total day use = day use por
                dia × diárias
              </p>
              <p>
                <span className="parametros-formula-destaque">3.3</span> Turistas totais = regulares
                + RHC + day use
              </p>
            </div>

            <div className="parametros-campo">
              <label htmlFor="percentual-day-use" className="parametros-label">
                Percentual estimado de day use <span className="parametros-obrigatorio">*</span>
              </label>
              <div className={`parametros-input-grupo${erros.percentualDayUse ? ' com-erro' : ''}`}>
                <input
                  id="percentual-day-use"
                  type="text"
                  inputMode="decimal"
                  value={formulario.percentualDayUse}
                  aria-invalid={Boolean(erros.percentualDayUse)}
                  onChange={(e) => alterarDayUse(e.target.value)}
                  className="parametros-input-interno"
                />
                <span className="parametros-unidade">%</span>
              </div>
              {erros.percentualDayUse ? (
                <p className="parametros-erro-texto">{erros.percentualDayUse}</p>
              ) : (
                <p className="parametros-ajuda-texto">Entre 0 e 99,99</p>
              )}
            </div>
          </section>

          <section className="parametros-card">
            <div className="parametros-secao-topo">
              <div className="parametros-secao-titulo-grupo">
                <span className="parametros-passo-badge">4</span>
                <h2 className="parametros-secao-titulo">Cobertura Amostral</h2>
              </div>
              <span className="parametros-secao-tag">Validação</span>
            </div>

            <div className="parametros-formula-box parametros-formula-inline">
              <SlidersHorizontal size={14} className="parametros-icone-primario" />
              <span>Cobertura = % de meios respondentes e % de leitos respondentes</span>
            </div>

            <div className="parametros-info-box">
              <Info size={16} className="parametros-icone-info" />
              <p>
                A cobertura é calculada a cada execução, a partir das respostas recebidas e do
                inventário. Os percentuais de cada pesquisa aparecem na tela de Indicadores.
              </p>
            </div>
          </section>
        </div>

        <section className="parametros-card">
          <div className="parametros-secao-topo">
            <div className="parametros-secao-titulo-grupo">
              <span className="parametros-passo-badge">5</span>
              <h2 className="parametros-secao-titulo">Distribuição por Faixas de Ocupação (Boletim Oficial)</h2>
            </div>
            <span className="parametros-secao-tag">Planilha do OTO</span>
          </div>

          <div className="parametros-tabela-wrap">
            <table className="parametros-tabela">
              <thead>
                <tr>
                  <th>Classificação</th>
                  <th className="parametros-col-centro">Limite mínimo (%)</th>
                  <th className="parametros-col-centro">Limite máximo (%)</th>
                  <th>Badge</th>
                  <th className="parametros-col-centro">Status</th>
                </tr>
              </thead>
              <tbody>
                {FAIXAS.map((faixa) => (
                  <tr key={faixa.nome}>
                    <td className="parametros-celula-forte">{faixa.nome}</td>
                    <td className="parametros-col-centro parametros-celula-mono">{faixa.min}</td>
                    <td className="parametros-col-centro parametros-celula-mono">{faixa.max}</td>
                    <td>
                      <span className={`parametros-badge parametros-badge-${faixa.estilo}`}>
                        {faixa.nome} ({faixa.min}% - {faixa.max}%)
                      </span>
                    </td>
                    <td className="parametros-col-centro">
                      <Lock size={15} className="parametros-icone-cadeado" aria-label="Faixa fixa" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="parametros-ajuda-texto">
            Taxas com casas decimais entre duas faixas (ex.: 80,5%) ficam na faixa de baixo, como na
            planilha.
          </p>
        </section>

        <section className="parametros-card">
          <div className="parametros-secao-topo">
            <div className="parametros-secao-titulo-grupo">
              <span className="parametros-passo-badge">6</span>
              <h2 className="parametros-secao-titulo">Indicadores Econômicos: RevPAR e Receita Estimada</h2>
            </div>
            <span className="parametros-secao-tag">Financeiro &amp; Diárias</span>
          </div>

          <div className="parametros-formula-box parametros-formula-grid">
            <div className="parametros-formula-item">
              <Calculator size={14} className="parametros-icone-primario" />
              <span>RevPAR = diária média × taxa de ocupação (por tipo)</span>
            </div>
            <div className="parametros-formula-item">
              <Receipt size={14} className="parametros-icone-primario" />
              <span>Receita estimada = RevPAR × UH do tipo × diárias</span>
            </div>
          </div>

          <div className="parametros-tabela-wrap">
            <table className="parametros-tabela parametros-tabela-economica">
              <thead>
                <tr>
                  <th>Tipo de hospedagem</th>
                  {METODOS.map((metodo) => (
                    <th key={metodo.valor} className="parametros-col-centro">
                      Diária média ({metodo.nome.replace('Média ', '')})
                    </th>
                  ))}
                  <th className="parametros-col-centro">UHs no inventário</th>
                  <th className="parametros-col-direita">Ações</th>
                </tr>
              </thead>
              <tbody>
                {CATEGORIAS.map((categoria) => (
                  <tr key={categoria.valor}>
                    <td>
                      <div className="parametros-celula-forte">{categoria.nome}</div>
                      <div className="parametros-celula-sub">{categoria.subtitulo}</div>
                    </td>
                    {METODOS.map((metodo) => {
                      const k = chave(categoria.valor, metodo.valor);
                      return (
                        <td key={k} className="parametros-col-centro">
                          <div className={`parametros-adr-wrap${erros[k] ? ' com-erro' : ''}`}>
                            <span className="parametros-adr-moeda">R$</span>
                            <input
                              type="text"
                              inputMode="decimal"
                              placeholder="não informada"
                              aria-label={`Diária média ${metodo.nome.toLowerCase()} de ${categoria.nome}`}
                              aria-invalid={Boolean(erros[k])}
                              value={formulario.diarias[k] ?? ''}
                              onChange={(e) => alterarDiaria(categoria.valor, metodo.valor, e.target.value)}
                              className="parametros-adr-input"
                            />
                          </div>
                          {erros[k] && <p className="parametros-erro-texto">{erros[k]}</p>}
                        </td>
                      );
                    })}
                    <td className="parametros-col-centro parametros-celula-mono">
                      {numeroBr(resumoInventario?.uhPorCategoria[categoria.valor] ?? 0)} UH
                    </td>
                    <td className="parametros-col-direita">
                      <button
                        type="button"
                        onClick={() => setCategoriaPeriodo(categoria.valor)}
                        className="parametros-link-config"
                        disabled={periodos.length === 0}
                        title={periodos.length === 0 ? 'Nenhum período cadastrado' : undefined}
                      >
                        Ajustar por período
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="parametros-ajuda-texto">
            Deixe a diária em branco quando não houver valor: o RevPAR desse tipo fica pendente no
            cálculo. A linha Geral soma as UHs de hotéis, resorts e pousadas.
          </p>
        </section>

        <section className="parametros-card">
          <div className="parametros-secao-topo">
            <div className="parametros-secao-titulo-grupo">
              <span className="parametros-passo-badge">
                <History size={13} />
              </span>
              <h2 className="parametros-secao-titulo">Histórico de Alterações</h2>
            </div>
            <span className="parametros-secao-tag">Auditoria</span>
          </div>

          <div className="parametros-tabela-wrap">
            <table className="parametros-tabela">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Administrador</th>
                  <th className="parametros-col-centro">% day use</th>
                  <th>Observação</th>
                  <th className="parametros-col-centro">Status</th>
                </tr>
              </thead>
              <tbody>
                {historico.slice(0, 8).map((item) => (
                  <tr key={item.id}>
                    <td className="parametros-celula-mono">{formatarDataHora(item.criadoEm)}</td>
                    <td>{item.criadoPor.nome}</td>
                    <td className="parametros-col-centro parametros-celula-mono">
                      {numeroBr(item.percentualDayUse, 2)}%
                    </td>
                    <td className="parametros-celula-sub">{item.observacao ?? '-'}</td>
                    <td className="parametros-col-centro">
                      {item.ativo ? (
                        <span className="parametros-badge parametros-badge-excelente">Ativo</span>
                      ) : (
                        <span className="parametros-badge parametros-badge-inativo">Anterior</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="parametros-footer-bar">
          <div className="parametros-footer-info">
            <CheckSquare size={16} className="parametros-footer-icone" />
            <div className="parametros-footer-texto">
              <p>
                Cada gravação cria um novo conjunto de parâmetros e mantém o anterior no histórico.
                As execuções de cálculo já feitas continuam com os valores que usaram; recalcule a
                pesquisa em <strong>Indicadores</strong> para aplicar os novos.
              </p>
              <input
                type="text"
                maxLength={500}
                value={formulario.observacao}
                onChange={(e) => setFormulario({ ...formulario, observacao: e.target.value })}
                placeholder="Observação desta alteração (opcional)"
                className={`parametros-observacao${erros.observacao ? ' com-erro' : ''}`}
              />
              {erros.observacao && <p className="parametros-erro-texto">{erros.observacao}</p>}
            </div>
          </div>

          <div className="parametros-footer-acoes">
            <button
              type="button"
              onClick={handleCancelar}
              disabled={!alterado}
              className="parametros-btn parametros-btn-secundario"
            >
              Cancelar alterações
            </button>
            <button
              type="button"
              onClick={handleSalvar}
              disabled={salvando}
              className="parametros-btn parametros-btn-primario"
            >
              {salvando ? <Loader2 size={14} className="parametros-girando" /> : <CheckCircle2 size={14} />}
              Salvar Parâmetros
            </button>
          </div>
        </div>
      </div>

      {categoriaPeriodo && (
        <ModalDiariaPeriodo
          categoria={categoriaPeriodo}
          periodos={periodos}
          onFechar={() => setCategoriaPeriodo(null)}
          onSalvo={(texto) => mostrarToast(texto)}
        />
      )}

      {toast && (
        <div className={`parametros-toast${toast.erro ? ' erro' : ''}`} role="status" aria-live="polite">
          {toast.erro ? (
            <AlertTriangle size={16} className="parametros-toast-icone" />
          ) : (
            <CheckCircle2 size={16} className="parametros-toast-icone" />
          )}
          <span>{toast.texto}</span>
        </div>
      )}
    </div>
  );
}

interface ModalDiariaPeriodoProps {
  categoria: Categoria;
  periodos: PeriodoReferencia[];
  onFechar: () => void;
  onSalvo: (mensagem: string) => void;
}

// Diária média de um período específico: vale no lugar da diária dos parâmetros ativos (planilha do OTO).
function ModalDiariaPeriodo({ categoria, periodos, onFechar, onSalvo }: ModalDiariaPeriodoProps) {
  const [periodoId, setPeriodoId] = useState(periodos[0]?.id ?? '');
  const [dados, setDados] = useState<DiariasPeriodoResposta | null>(null);
  const [valores, setValores] = useState<Record<Metodo, string>>({ ARITMETICA: '', PONDERADA: '' });
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erros, setErros] = useState<Partial<Record<Metodo | 'geral', string>>>({});

  const nomeCategoria = CATEGORIAS.find((item) => item.valor === categoria)?.nome ?? categoria;

  useEffect(() => {
    if (!periodoId) return;
    let ativo = true;
    setCarregando(true);
    setErros({});
    apiAdmin<DiariasPeriodoResposta>(`/api/parametros/periodos/${periodoId}`)
      .then((resposta) => {
        if (!ativo) return;
        setDados(resposta);
        const doTipo = (metodo: Metodo) =>
          resposta.diariasMedias.find((item) => item.categoria === categoria && item.metodo === metodo);
        setValores({
          ARITMETICA: textoDoNumero(doTipo('ARITMETICA')?.valorPeriodo),
          PONDERADA: textoDoNumero(doTipo('PONDERADA')?.valorPeriodo),
        });
      })
      .catch((erro) => ativo && setErros({ geral: erro instanceof ErroApi ? erro.message : 'Erro ao carregar o período.' }))
      .finally(() => ativo && setCarregando(false));
    return () => {
      ativo = false;
    };
  }, [periodoId, categoria]);

  async function salvar(evento: React.FormEvent) {
    evento.preventDefault();
    const novos: Partial<Record<Metodo, string>> = {};
    for (const metodo of METODOS) {
      const erro = validarDiaria(valores[metodo.valor]);
      if (erro) novos[metodo.valor] = erro;
    }
    setErros(novos);
    if (Object.keys(novos).length > 0) return;

    setSalvando(true);
    try {
      const resposta = await apiAdmin<DiariasPeriodoResposta>(`/api/parametros/periodos/${periodoId}`, {
        method: 'PUT',
        body: JSON.stringify({
          diariasMedias: METODOS.map((metodo) => ({
            categoria,
            metodo: metodo.valor,
            valor: lerNumero(valores[metodo.valor]),
          })),
        }),
      });
      setDados(resposta);
      onSalvo(`Diárias de ${nomeCategoria} em ${resposta.periodo.nome} salvas. Recalcule a pesquisa para aplicar.`);
      onFechar();
    } catch (erro) {
      setErros({ geral: erro instanceof ErroApi ? erro.message : 'Não foi possível salvar as diárias.' });
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="parametros-modal-overlay" role="dialog" aria-modal="true" aria-labelledby="modal-diaria-titulo">
      <div className="parametros-modal">
        <div className="parametros-modal-topo">
          <div>
            <h3 id="modal-diaria-titulo" className="parametros-modal-titulo">
              Diária média por período
            </h3>
            <p className="parametros-modal-sub">{nomeCategoria}</p>
          </div>
          <button type="button" onClick={onFechar} className="parametros-modal-fechar" aria-label="Fechar">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={salvar} className="parametros-modal-form">
          <div className="parametros-campo">
            <label htmlFor="periodo-diaria" className="parametros-label">
              Período
            </label>
            <select
              id="periodo-diaria"
              value={periodoId}
              onChange={(e) => setPeriodoId(e.target.value)}
              className="parametros-modal-input"
            >
              {periodos.map((periodo) => (
                <option key={periodo.id} value={periodo.id}>
                  {periodo.nome} ({formatarData(periodo.dataInicio)} a {formatarData(periodo.dataFim)})
                  {periodo.tipoDado === 'ESPERADO' ? ' · expectativa' : ''}
                </option>
              ))}
            </select>
          </div>

          {carregando ? (
            <div className="parametros-estado">
              <Loader2 size={18} className="parametros-girando" />
            </div>
          ) : (
            METODOS.map((metodo) => {
              const atual = dados?.diariasMedias.find(
                (item) => item.categoria === categoria && item.metodo === metodo.valor
              );
              return (
                <div key={metodo.valor} className="parametros-campo">
                  <label htmlFor={`diaria-${metodo.valor}`} className="parametros-label">
                    {metodo.nome} do período (R$)
                  </label>
                  <input
                    id={`diaria-${metodo.valor}`}
                    type="text"
                    inputMode="decimal"
                    value={valores[metodo.valor]}
                    placeholder={
                      atual?.valorPadrao !== null && atual?.valorPadrao !== undefined
                        ? `Padrão: ${numeroBr(atual.valorPadrao, 2)}`
                        : 'Sem padrão nos parâmetros'
                    }
                    onChange={(e) => setValores({ ...valores, [metodo.valor]: e.target.value })}
                    className={`parametros-modal-input parametros-modal-input-mono${
                      erros[metodo.valor] ? ' com-erro' : ''
                    }`}
                  />
                  {erros[metodo.valor] ? (
                    <p className="parametros-erro-texto">{erros[metodo.valor]}</p>
                  ) : (
                    <p className="parametros-ajuda-texto">
                      {atual?.origem === 'PERIODO' && atual.atualizadoEm
                        ? `Ajustado em ${formatarDataHora(atual.atualizadoEm)} por ${atual.atualizadoPor?.nome ?? '-'}. `
                        : ''}
                      Em branco usa a diária dos parâmetros ativos.
                    </p>
                  )}
                </div>
              );
            })
          )}

          {erros.geral && (
            <div className="parametros-alerta-erro" role="alert">
              <AlertTriangle size={15} />
              <span>{erros.geral}</span>
            </div>
          )}

          <div className="parametros-modal-acoes">
            <button type="button" onClick={onFechar} className="parametros-btn parametros-btn-neutro">
              Cancelar
            </button>
            <button
              type="submit"
              disabled={salvando || carregando || !periodoId}
              className="parametros-btn parametros-btn-primario"
            >
              {salvando && <Loader2 size={14} className="parametros-girando" />}
              Salvar diárias do período
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
