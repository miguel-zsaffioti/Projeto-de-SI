import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  History,
  LineChart,
  Link2,
  Loader2,
  Mail,
  MessageSquare,
  Plus,
  Rocket,
  Sparkles,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { apiAdmin, ErroApi, type CampoInvalido } from '../lib/api';
import { formatarData, formatarDataHora } from '../lib/formatos';
import { listarPesquisas, rotuloTipo, type PesquisaResumo, type TipoDado, type TipoPesquisa } from '../lib/pesquisas';
import './Pesquisa.css';

interface EstabelecimentoInventario {
  id: string;
  codigoInterno: string;
  nomeFantasia: string;
  tipoHospedagem: string;
  totalUh: number;
  semEmail: boolean;
  semWhatsApp: boolean;
}

interface Inventario {
  total: number;
  totalUh: number;
  totalLeitos: number | null;
  estabelecimentos: EstabelecimentoInventario[];
}

interface PeriodoForm {
  chave: number;
  nome: string;
  dataInicio: string;
  dataFim: string;
  tipoDado: TipoDado;
}

type ResultadoEmail =
  | { status: 'ENVIADO'; para: string }
  | { status: 'FALHOU'; para: string; erro: string }
  | { status: 'SEM_CONTATO' };

type ResultadoWhatsApp =
  | { status: 'PREPARADO'; numero: string; mensagem: string; linkWhatsApp: string }
  | { status: 'CONTATO_INVALIDO'; numero: string; erro: string }
  | { status: 'SEM_CONTATO' };

interface PesquisaCriada {
  pesquisa: { id: string; codigo: string; titulo: string | null; tipo: TipoPesquisa; prazoResposta: string };
  totalConvites: number;
  envio: {
    smtpConfigurado: boolean;
    emailsEnviados: number;
    emailsComFalha: number;
    semEmail: number;
    mensagensWhatsApp: number;
  };
  convites: {
    id: string;
    estabelecimento: { id: string; codigoInterno: string; nomeFantasia: string };
    link: string;
    email: ResultadoEmail;
    whatsapp: ResultadoWhatsApp;
  }[];
}

const ROTULO_HOSPEDAGEM: Record<string, string> = {
  HOTEL: 'Hotel',
  RESORT: 'Resort',
  POUSADA: 'Pousada',
  HOTEL_FAZENDA: 'Hotel fazenda',
  FLAT: 'Flat',
  HOSTEL: 'Hostel',
  OUTRO: 'Outro',
};

let proximaChave = 1;

function novoPeriodo(tipoDado: TipoDado): PeriodoForm {
  return { chave: proximaChave++, nome: '', dataInicio: '', dataFim: '', tipoDado };
}

function tipoDadoPrincipal(tipo: TipoPesquisa): TipoDado {
  return tipo === 'CONSOLIDADA' ? 'REALIZADO' : 'ESPERADO';
}

function calcularDias(inicio: string, fim: string): number {
  if (!inicio || !fim) return 0;
  const diff = Math.round((new Date(`${fim}T00:00:00`).getTime() - new Date(`${inicio}T00:00:00`).getTime()) / 86_400_000);
  return diff >= 0 ? diff + 1 : 0;
}

// Erros do zod vêm como "periodos.0.dataFim"; a tela usa as mesmas chaves.
function errosDaApi(campos?: CampoInvalido[]) {
  const erros: Record<string, string> = {};
  campos?.forEach((campo) => {
    if (!erros[campo.campo]) erros[campo.campo] = campo.mensagem;
  });
  return erros;
}

function validar(tipo: TipoPesquisa, codigo: string, periodos: PeriodoForm[], prazo: string) {
  const erros: Record<string, string> = {};
  if (codigo.trim() && !/^\d{1,3}[/-]\d{2}$/.test(codigo.trim())) erros.codigo = 'Use o formato NNN/AA (ex.: 001/26)';
  if (periodos.length === 0) erros.periodos = 'Adicione ao menos um período';
  periodos.forEach((periodo, indice) => {
    if (!periodo.nome.trim()) erros[`periodos.${indice}.nome`] = 'Informe o nome do período';
    if (!periodo.dataInicio) erros[`periodos.${indice}.dataInicio`] = 'Informe a data de início';
    if (!periodo.dataFim) erros[`periodos.${indice}.dataFim`] = 'Informe a data de fim';
    if (periodo.dataInicio && periodo.dataFim && periodo.dataFim < periodo.dataInicio) {
      erros[`periodos.${indice}.dataFim`] = 'A data de fim não pode ser anterior à de início';
    }
  });
  if (periodos.length && !periodos.some((periodo) => periodo.tipoDado === tipoDadoPrincipal(tipo))) {
    erros['periodos.0.tipoDado'] =
      tipo === 'CONSOLIDADA'
        ? 'Uma pesquisa Consolidada precisa de ao menos um período de dado realizado'
        : 'Uma pesquisa de Expectativa precisa de ao menos um período de dado esperado';
  }
  const hoje = new Date().toISOString().slice(0, 10);
  if (prazo && prazo < hoje) erros.prazoResposta = 'O prazo de resposta deve ser uma data futura';
  return erros;
}

export default function Pesquisa() {
  const [tipo, setTipo] = useState<TipoPesquisa>('CONSOLIDADA');
  const [codigo, setCodigo] = useState('');
  const [titulo, setTitulo] = useState('');
  const [periodos, setPeriodos] = useState<PeriodoForm[]>(() => [novoPeriodo('REALIZADO')]);
  const [prazo, setPrazo] = useState('');
  const [prazoSugerido, setPrazoSugerido] = useState('');
  const [inventario, setInventario] = useState<Inventario | null>(null);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState(false);
  const [criada, setCriada] = useState<PesquisaCriada | null>(null);
  const [modalPesquisas, setModalPesquisas] = useState(false);
  const [pesquisas, setPesquisas] = useState<PesquisaResumo[]>([]);
  const [carregandoPesquisas, setCarregandoPesquisas] = useState(false);
  const [encerrandoId, setEncerrandoId] = useState<string | null>(null);
  const [copiado, setCopiado] = useState<string | null>(null);
  const [toast, setToast] = useState<{ texto: string; erro: boolean } | null>(null);

  const mostrarToast = (texto: string, erro = false) => {
    setToast({ texto, erro });
    window.setTimeout(() => setToast((atual) => (atual?.texto === texto ? null : atual)), 3600);
  };

  useEffect(() => {
    Promise.all([
      apiAdmin<Inventario>('/api/estabelecimentos'),
      apiAdmin<{ data: string; prazoResposta: string }>('/api/pesquisas/prazo-sugerido'),
    ])
      .then(([dadosInventario, sugestao]) => {
        setInventario(dadosInventario);
        setPrazoSugerido(sugestao.data);
        setPrazo(sugestao.data);
      })
      .catch((falha: unknown) => setErroCarga(falha instanceof Error ? falha.message : 'Não foi possível carregar o inventário.'));
  }, []);

  const carregarPesquisas = useCallback(async () => {
    setCarregandoPesquisas(true);
    try {
      setPesquisas(await listarPesquisas());
    } catch (falha) {
      mostrarToast(falha instanceof Error ? falha.message : 'Não foi possível carregar as pesquisas.', true);
    } finally {
      setCarregandoPesquisas(false);
    }
  }, []);

  const semEmail = inventario?.estabelecimentos.filter((item) => item.semEmail) ?? [];
  const semWhatsApp = inventario?.estabelecimentos.filter((item) => item.semWhatsApp) ?? [];
  const totalDias = useMemo(() => periodos.reduce((soma, periodo) => soma + calcularDias(periodo.dataInicio, periodo.dataFim), 0), [periodos]);

  function escolherTipo(novo: TipoPesquisa) {
    setTipo(novo);
    // Com um único período ainda, acompanha o tipo escolhido (realizado x esperado).
    setPeriodos((lista) => (lista.length === 1 ? [{ ...lista[0], tipoDado: tipoDadoPrincipal(novo) }] : lista));
    setErros({});
  }

  function alterarPeriodo(chave: number, parcial: Partial<PeriodoForm>) {
    setPeriodos((lista) => lista.map((periodo) => (periodo.chave === chave ? { ...periodo, ...parcial } : periodo)));
    setErros({});
  }

  function limpar() {
    setTipo('CONSOLIDADA');
    setCodigo('');
    setTitulo('');
    setPeriodos([novoPeriodo('REALIZADO')]);
    setPrazo(prazoSugerido);
    setErros({});
  }

  // UC01/UC03: cria a pesquisa para todo o inventário ativo, gera os links únicos e dispara o e-mail.
  async function criar() {
    const encontrados = validar(tipo, codigo, periodos, prazo);
    setErros(encontrados);
    if (Object.keys(encontrados).length) {
      mostrarToast('Revise os campos destacados.', true);
      return;
    }

    setSalvando(true);
    try {
      const resultado = await apiAdmin<PesquisaCriada>('/api/pesquisas', {
        method: 'POST',
        body: JSON.stringify({
          tipo,
          codigo: codigo.trim() || undefined,
          titulo: titulo.trim() || undefined,
          prazoResposta: prazo || undefined,
          periodos: periodos.map(({ nome, dataInicio, dataFim, tipoDado }) => ({ nome: nome.trim(), dataInicio, dataFim, tipoDado })),
        }),
      });
      setCriada(resultado);
      limpar();
      mostrarToast(`Pesquisa ${resultado.pesquisa.codigo} criada para ${resultado.totalConvites} estabelecimentos.`);
    } catch (falha) {
      if (falha instanceof ErroApi) {
        setErros(errosDaApi(falha.campos));
        mostrarToast(falha.message, true);
      } else {
        mostrarToast('Não foi possível criar a pesquisa.', true);
      }
    } finally {
      setSalvando(false);
    }
  }

  async function copiar(texto: string, id: string) {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(id);
      window.setTimeout(() => setCopiado((atual) => (atual === id ? null : atual)), 2000);
    } catch {
      mostrarToast('Não foi possível copiar o link.', true);
    }
  }

  async function encerrar(pesquisa: PesquisaResumo) {
    if (!window.confirm(`Encerrar a pesquisa ${pesquisa.codigo}? Os estabelecimentos não poderão mais responder.`)) return;
    setEncerrandoId(pesquisa.id);
    try {
      await apiAdmin(`/api/pesquisas/${pesquisa.id}/encerrar`, { method: 'POST' });
      mostrarToast(`Pesquisa ${pesquisa.codigo} encerrada.`);
      await carregarPesquisas();
    } catch (falha) {
      mostrarToast(falha instanceof Error ? falha.message : 'Não foi possível encerrar a pesquisa.', true);
    } finally {
      setEncerrandoId(null);
    }
  }

  const erro = (campo: string) => (erros[campo] ? <p className="pesquisa-erro-texto">{erros[campo]}</p> : null);

  return (
    <div className="pesquisa-page">
      <div className="pesquisa-container">
        <div className="pesquisa-header">
          <div className="pesquisa-header-info">
            <div className="pesquisa-kicker">
              <span>Gestão de Pesquisas</span>
              <span className="pesquisa-kicker-sep">•</span>
              <span className="pesquisa-kicker-destaque">Administração</span>
            </div>
            <h1 className="pesquisa-titulo">Criar e Configurar Nova Pesquisa</h1>
            <p className="pesquisa-subtitulo">
              Defina o tipo, os períodos de referência e o prazo. A pesquisa é enviada a todos os meios de hospedagem
              ativos do inventário, cada um com o seu link único.
            </p>
          </div>

          <div className="pesquisa-header-acoes">
            <button
              type="button"
              onClick={() => {
                setModalPesquisas(true);
                void carregarPesquisas();
              }}
              className="pesquisa-btn pesquisa-btn-secundario"
            >
              <FileText size={14} />
              Ver Pesquisas
            </button>
          </div>
        </div>

        {erroCarga && (
          <div className="pesquisa-aviso pesquisa-aviso-erro" role="alert">
            <AlertTriangle size={16} />
            <span>{erroCarga}</span>
          </div>
        )}

        <section className="pesquisa-card">
          <div className="pesquisa-secao-topo">
            <div className="pesquisa-secao-titulo-grupo">
              <span className="pesquisa-passo-badge">1</span>
              <h2 className="pesquisa-secao-titulo">Tipo de Pesquisa e Identificação</h2>
            </div>
            <span className="pesquisa-secao-tag">Metodologia Cadastral</span>
          </div>

          <div className="pesquisa-tipos-grid">
            <button
              type="button"
              onClick={() => escolherTipo('CONSOLIDADA')}
              className={`pesquisa-tipo-card ${tipo === 'CONSOLIDADA' ? 'ativo' : ''}`}
            >
              <div className="pesquisa-tipo-topo">
                <div className="pesquisa-tipo-titulo-linha">
                  <History size={16} />
                  <span className="pesquisa-tipo-titulo">Pesquisa Consolidada</span>
                </div>
                <span className="pesquisa-radio">{tipo === 'CONSOLIDADA' && <span className="pesquisa-radio-ponto" />}</span>
              </div>
              <p className="pesquisa-tipo-desc">
                Taxa de ocupação realizada em períodos já transcorridos (mês, feriado ou temporada).
              </p>
              <div className="pesquisa-tipo-finalidade">
                <LineChart size={14} />
                <span>Finalidade: Séries Históricas e Anuários</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => escolherTipo('EXPECTATIVA')}
              className={`pesquisa-tipo-card ${tipo === 'EXPECTATIVA' ? 'ativo' : ''}`}
            >
              <div className="pesquisa-tipo-topo">
                <div className="pesquisa-tipo-titulo-linha">
                  <TrendingUp size={16} />
                  <span className="pesquisa-tipo-titulo">Pesquisa de Expectativa / Projeção</span>
                </div>
                <span className="pesquisa-radio">{tipo === 'EXPECTATIVA' && <span className="pesquisa-radio-ponto" />}</span>
              </div>
              <p className="pesquisa-tipo-desc">
                Ocupação esperada (reservas confirmadas) para feriados prolongados, alta temporada ou eventos.
              </p>
              <div className="pesquisa-tipo-finalidade pesquisa-tipo-finalidade-azul">
                <Sparkles size={14} />
                <span>Finalidade: Planejamento Operacional e Imprensa</span>
              </div>
            </button>
          </div>

          <div className="pesquisa-grade-2">
            <div className="pesquisa-campo">
              <label className="pesquisa-label" htmlFor="pesquisa-codigo">
                Número da pesquisa
              </label>
              <input
                id="pesquisa-codigo"
                type="text"
                value={codigo}
                onChange={(e) => {
                  setCodigo(e.target.value);
                  setErros({});
                }}
                placeholder="Gerado automaticamente (ex.: 001/26)"
                className={`pesquisa-input${erros.codigo ? ' invalido' : ''}`}
              />
              {erro('codigo')}
            </div>
            <div className="pesquisa-campo">
              <label className="pesquisa-label" htmlFor="pesquisa-titulo">
                Título
              </label>
              <input
                id="pesquisa-titulo"
                type="text"
                maxLength={200}
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                placeholder="Gerado a partir do tipo e dos períodos"
                className={`pesquisa-input${erros.titulo ? ' invalido' : ''}`}
              />
              {erro('titulo')}
            </div>
          </div>
        </section>

        <section className="pesquisa-card">
          <div className="pesquisa-secao-topo">
            <div className="pesquisa-secao-titulo-grupo">
              <span className="pesquisa-passo-badge">2</span>
              <h2 className="pesquisa-secao-titulo">Períodos de Referência e Prazo</h2>
            </div>
            <span className="pesquisa-secao-tag">Cronograma de Campo</span>
          </div>

          <p className="pesquisa-ajuda">
            Cada período vira uma pergunta de taxa de ocupação no formulário. Uma pesquisa Consolidada pode incluir também a
            expectativa de um feriado próximo (e vice-versa), como no formulário do OTO.
          </p>
          {erro('periodos')}

          <div className="pesquisa-periodos">
            {periodos.map((periodo, indice) => (
              <div key={periodo.chave} className="pesquisa-periodo-linha">
                <div className="pesquisa-campo pesquisa-campo-largo">
                  <label className="pesquisa-label">
                    Nome do período <span className="pesquisa-obrigatorio">*</span>
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={periodo.nome}
                    onChange={(e) => alterarPeriodo(periodo.chave, { nome: e.target.value })}
                    placeholder="Ex.: Outubro/2026, Feriado de Finados 2026"
                    className={`pesquisa-input${erros[`periodos.${indice}.nome`] || erros[`periodos.${indice}`] ? ' invalido' : ''}`}
                  />
                  {erro(`periodos.${indice}.nome`)}
                  {erro(`periodos.${indice}`)}
                </div>
                <div className="pesquisa-campo">
                  <label className="pesquisa-label">
                    Início <span className="pesquisa-obrigatorio">*</span>
                  </label>
                  <input
                    type="date"
                    value={periodo.dataInicio}
                    onChange={(e) => alterarPeriodo(periodo.chave, { dataInicio: e.target.value })}
                    className={`pesquisa-input${erros[`periodos.${indice}.dataInicio`] ? ' invalido' : ''}`}
                  />
                  {erro(`periodos.${indice}.dataInicio`)}
                </div>
                <div className="pesquisa-campo">
                  <label className="pesquisa-label">
                    Fim <span className="pesquisa-obrigatorio">*</span>
                  </label>
                  <input
                    type="date"
                    value={periodo.dataFim}
                    onChange={(e) => alterarPeriodo(periodo.chave, { dataFim: e.target.value })}
                    className={`pesquisa-input${erros[`periodos.${indice}.dataFim`] ? ' invalido' : ''}`}
                  />
                  {erro(`periodos.${indice}.dataFim`)}
                </div>
                <div className="pesquisa-campo">
                  <label className="pesquisa-label">Dado</label>
                  <select
                    value={periodo.tipoDado}
                    onChange={(e) => alterarPeriodo(periodo.chave, { tipoDado: e.target.value as TipoDado })}
                    className={`pesquisa-input${erros[`periodos.${indice}.tipoDado`] ? ' invalido' : ''}`}
                  >
                    <option value="REALIZADO">Realizado</option>
                    <option value="ESPERADO">Esperado</option>
                  </select>
                  {erro(`periodos.${indice}.tipoDado`)}
                </div>
                <button
                  type="button"
                  className="pesquisa-btn-remover"
                  aria-label="Remover período"
                  onClick={() => setPeriodos((lista) => lista.filter((item) => item.chave !== periodo.chave))}
                  disabled={periodos.length === 1}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>

          <div>
            <button
              type="button"
              className="pesquisa-btn pesquisa-btn-link"
              onClick={() => setPeriodos((lista) => [...lista, novoPeriodo(tipoDadoPrincipal(tipo))])}
            >
              <Plus size={14} />
              Adicionar período
            </button>
          </div>

          <div className="pesquisa-grade-2">
            <div className="pesquisa-campo">
              <label className="pesquisa-label" htmlFor="pesquisa-prazo">
                Prazo limite para resposta
              </label>
              <input
                id="pesquisa-prazo"
                type="date"
                value={prazo}
                onChange={(e) => {
                  setPrazo(e.target.value);
                  setErros({});
                }}
                className={`pesquisa-input${erros.prazoResposta ? ' invalido' : ''}`}
              />
              {erro('prazoResposta')}
              {prazoSugerido && (
                <p className="pesquisa-ajuda">
                  Padrão: 5 dias úteis após a abertura ({formatarData(prazoSugerido)}), até 23:59 de Brasília.
                </p>
              )}
            </div>
          </div>

          <div className="pesquisa-duracao-barra">
            <div className="pesquisa-duracao-esquerda">
              <Clock size={14} />
              <span>
                {periodos.length} {periodos.length === 1 ? 'período' : 'períodos'} • {totalDias}{' '}
                {totalDias === 1 ? 'diária' : 'diárias'} no total
              </span>
            </div>
          </div>
        </section>

        <section className="pesquisa-card">
          <div className="pesquisa-secao-topo">
            <div className="pesquisa-secao-titulo-grupo">
              <span className="pesquisa-passo-badge">3</span>
              <h2 className="pesquisa-secao-titulo">Destinatários e Canais de Envio</h2>
            </div>
            <span className="pesquisa-secao-tag">Inventário Ativo</span>
          </div>

          <div className="pesquisa-alvo-box">
            <div className="pesquisa-alvo-titulo">
              <Building2 size={16} className="pesquisa-icone-azul" />
              <span>
                {inventario
                  ? `${inventario.total} meios de hospedagem ativos • ${inventario.totalUh.toLocaleString('pt-BR')} UH`
                  : 'Carregando inventário...'}
              </span>
            </div>
            {inventario && (
              <div className="pesquisa-tabela-wrap">
                <table className="pesquisa-tabela">
                  <thead>
                    <tr>
                      <th>Código</th>
                      <th>Estabelecimento</th>
                      <th>Tipo</th>
                      <th className="col-num">UH</th>
                      <th>Contatos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inventario.estabelecimentos.map((item) => (
                      <tr key={item.id}>
                        <td>{item.codigoInterno}</td>
                        <td>{item.nomeFantasia}</td>
                        <td>{ROTULO_HOSPEDAGEM[item.tipoHospedagem] ?? item.tipoHospedagem}</td>
                        <td className="col-num">{item.totalUh}</td>
                        <td>
                          <span className={`pesquisa-contato-tag${item.semEmail ? ' ausente' : ''}`}>
                            <Mail size={12} /> {item.semEmail ? 'Sem e-mail' : 'E-mail'}
                          </span>
                          <span className={`pesquisa-contato-tag${item.semWhatsApp ? ' ausente' : ''}`}>
                            <MessageSquare size={12} /> {item.semWhatsApp ? 'Sem WhatsApp' : 'WhatsApp'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="pesquisa-canais-bloco">
            <div className="pesquisa-canal-card">
              <div className="pesquisa-canal-titulo">
                <Mail size={15} className="pesquisa-icone-azul" />
                <span>E-mail (automático)</span>
              </div>
              <p className="pesquisa-canal-desc">
                Ao criar, o link único é enviado ao e-mail principal de cada estabelecimento.
                {semEmail.length > 0 && ` ${semEmail.length} sem e-mail cadastrado.`}
              </p>
            </div>
            <div className="pesquisa-canal-card">
              <div className="pesquisa-canal-titulo">
                <MessageSquare size={15} className="pesquisa-icone-azul" />
                <span>WhatsApp (mensagem pronta)</span>
              </div>
              <p className="pesquisa-canal-desc">
                A mensagem com o link fica pronta para abrir no WhatsApp de cada estabelecimento.
                {semWhatsApp.length > 0 && ` ${semWhatsApp.length} sem WhatsApp cadastrado.`}
              </p>
            </div>
          </div>

          <div className="pesquisa-resumo-banner">
            <div className="pesquisa-resumo-info">
              <span className="pesquisa-resumo-kicker">Resumo da Configuração</span>
              <div className="pesquisa-resumo-linha">
                <span>
                  Tipo: <strong className="destaque-azul">{tipo === 'CONSOLIDADA' ? 'Consolidada (Realizado)' : 'Expectativa / Projeção'}</strong>
                </span>
                <span className="pesquisa-kicker-sep">•</span>
                <span>
                  Prazo: <strong>{prazo ? formatarData(prazo) : '—'}</strong>
                </span>
              </div>
              <div className="pesquisa-resumo-linha">
                <span>
                  Destinatários: <strong>{inventario ? `${inventario.total} estabelecimentos` : '—'}</strong>
                </span>
                <span className="pesquisa-kicker-sep">•</span>
                <span>
                  Períodos: <strong>{periodos.map((periodo) => periodo.nome.trim() || 'sem nome').join(', ')}</strong>
                </span>
              </div>
            </div>

            <div className="pesquisa-resumo-acoes">
              <button type="button" onClick={limpar} className="pesquisa-btn pesquisa-btn-branco" disabled={salvando}>
                Limpar
              </button>
              <button
                type="button"
                onClick={() => void criar()}
                className="pesquisa-btn pesquisa-btn-escuro"
                disabled={salvando || !inventario}
              >
                {salvando ? <Loader2 size={14} className="pesquisa-girando" /> : <Rocket size={14} />}
                {salvando ? 'Criando e enviando...' : 'Confirmar Criação e Disparar Pesquisa'}
              </button>
            </div>
          </div>
        </section>
      </div>

      {criada && (
        <div className="pesquisa-modal-overlay">
          <div className="pesquisa-modal">
            <div className="pesquisa-modal-topo">
              <div>
                <span className="pesquisa-modal-kicker">Pesquisa criada</span>
                <h3 className="pesquisa-modal-titulo">
                  {criada.pesquisa.codigo} • {criada.pesquisa.titulo}
                </h3>
                <p className="pesquisa-modal-sub">
                  {criada.totalConvites} links únicos gerados • prazo {formatarDataHora(criada.pesquisa.prazoResposta)}
                </p>
              </div>
              <button type="button" onClick={() => setCriada(null)} className="pesquisa-modal-fechar" aria-label="Fechar">
                <X size={16} />
              </button>
            </div>

            <div className={`pesquisa-aviso${criada.envio.smtpConfigurado && !criada.envio.emailsComFalha ? '' : ' pesquisa-aviso-alerta'}`}>
              <Mail size={16} />
              <span>
                {criada.envio.smtpConfigurado
                  ? `${criada.envio.emailsEnviados} e-mail(s) enviado(s)${criada.envio.emailsComFalha ? `, ${criada.envio.emailsComFalha} com falha` : ''}${criada.envio.semEmail ? `, ${criada.envio.semEmail} sem e-mail` : ''}.`
                  : 'O envio de e-mail não está configurado no servidor (SMTP). Envie os links pelo WhatsApp ou copie-os abaixo; o reenvio fica em Respostas dos Estabelecimentos.'}
              </span>
            </div>

            <div className="pesquisa-ativas-lista">
              {criada.convites.map((convite) => (
                <div key={convite.id} className="pesquisa-ativa-item">
                  <div className="pesquisa-ativa-info">
                    <div className="pesquisa-ativa-topo">
                      <span className="pesquisa-ativa-nome">{convite.estabelecimento.nomeFantasia}</span>
                      <span
                        className={`pesquisa-status-badge ${convite.email.status === 'ENVIADO' ? 'pesquisa-status-disparada' : 'pesquisa-status-rascunho'}`}
                      >
                        {convite.email.status === 'ENVIADO'
                          ? 'E-mail enviado'
                          : convite.email.status === 'FALHOU'
                            ? criada.envio.smtpConfigurado
                              ? 'Falha no e-mail'
                              : 'E-mail não enviado'
                            : convite.email.status === 'SEM_CONTATO'
                              ? 'Sem e-mail'
                              : 'E-mail pendente'}
                      </span>
                    </div>
                    <p className="pesquisa-ativa-meta pesquisa-link-texto">
                      <Link2 size={12} /> {convite.link}
                    </p>
                  </div>
                  <div className="pesquisa-ativa-acoes">
                    <button type="button" className="pesquisa-btn pesquisa-btn-link" onClick={() => void copiar(convite.link, convite.id)}>
                      {copiado === convite.id ? <Check size={14} /> : <Copy size={14} />}
                      {copiado === convite.id ? 'Copiado' : 'Copiar link'}
                    </button>
                    {convite.whatsapp.status === 'PREPARADO' && (
                      <a className="pesquisa-btn pesquisa-btn-link" href={convite.whatsapp.linkWhatsApp} target="_blank" rel="noreferrer">
                        <MessageSquare size={14} />
                        WhatsApp
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {modalPesquisas && (
        <div className="pesquisa-modal-overlay">
          <div className="pesquisa-modal">
            <div className="pesquisa-modal-topo">
              <div>
                <h3 className="pesquisa-modal-titulo">Pesquisas</h3>
                <p className="pesquisa-modal-sub">Pesquisas criadas, com prazo e adesão.</p>
              </div>
              <button type="button" onClick={() => setModalPesquisas(false)} className="pesquisa-modal-fechar" aria-label="Fechar">
                <X size={16} />
              </button>
            </div>

            <div className="pesquisa-ativas-lista">
              {carregandoPesquisas && pesquisas.length === 0 && <p className="pesquisa-modal-sub">Carregando...</p>}
              {!carregandoPesquisas && pesquisas.length === 0 && <p className="pesquisa-modal-sub">Nenhuma pesquisa criada ainda.</p>}
              {pesquisas.map((item) => {
                const aberta = item.status === 'ABERTA' && !item.prazoVencido;
                return (
                  <div key={item.id} className="pesquisa-ativa-item">
                    <div className="pesquisa-ativa-info">
                      <div className="pesquisa-ativa-topo">
                        <span className="pesquisa-ativa-nome">
                          {item.codigo} • {item.titulo}
                        </span>
                        <span className={`pesquisa-status-badge ${aberta ? 'pesquisa-status-disparada' : 'pesquisa-status-rascunho'}`}>
                          {aberta ? 'Aberta' : 'Encerrada'}
                        </span>
                      </div>
                      <p className="pesquisa-ativa-meta">
                        {item.periodos.map((periodo) => periodo.nome).join(', ')} • prazo {formatarDataHora(item.prazoResposta)} •{' '}
                        {item.totalRespondidos}/{item.totalConvites} responderam
                      </p>
                    </div>
                    <div className="pesquisa-ativa-acoes">
                      <span className="pesquisa-ativa-tipo">{rotuloTipo(item.tipo)}</span>
                      {aberta && (
                        <button
                          type="button"
                          className="pesquisa-btn pesquisa-btn-branco"
                          onClick={() => void encerrar(item)}
                          disabled={encerrandoId !== null}
                        >
                          {encerrandoId === item.id ? 'Encerrando...' : 'Encerrar'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className={`pesquisa-toast${toast.erro ? ' pesquisa-toast-erro' : ''}`} role="status">
          {toast.erro ? <AlertTriangle size={16} className="pesquisa-toast-icone" /> : <CheckCircle2 size={16} className="pesquisa-toast-icone" />}
          <span>{toast.texto}</span>
        </div>
      )}
    </div>
  );
}
