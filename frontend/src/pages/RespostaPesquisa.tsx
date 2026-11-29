import React, { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  Building2,
  Lock,
  ClipboardCheck,
  BedDouble,
  Info,
  TrendingUp,
  MessageSquare,
  Mail,
  Send,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  PenLine,
} from 'lucide-react';
import { api, ErroApi, type CampoInvalido } from '../lib/api';
import './RespostaPesquisa.css';

type PreferenciaBoletim = 'NAO_QUERO' | 'WHATSAPP' | 'EMAIL' | 'OUTRO';
type TipoDado = 'REALIZADO' | 'ESPERADO';

interface PeriodoFormulario {
  id: string;
  nome: string;
  dataInicio: string;
  dataFim: string;
  tipoDado: TipoDado;
}

interface RespostaEnviada {
  enviadaEm: string;
  atualizadaEm: string | null;
  preferenciaBoletim: PreferenciaBoletim;
  preferenciaBoletimOutro: string | null;
  emailConfirmacao: string | null;
  ocupacoes: { periodoId: string; taxaOcupacao: number | null }[];
}

interface Formulario {
  estabelecimento: { nomeFantasia: string };
  pesquisa: {
    codigo: string;
    titulo: string | null;
    tipo: 'CONSOLIDADA' | 'EXPECTATIVA';
    prazoResposta: string;
  };
  periodos: PeriodoFormulario[];
  resposta: RespostaEnviada | null;
}

interface ResultadoEnvio {
  mensagem: string;
  retificada: boolean;
  camposAlterados: number;
  resposta: RespostaEnviada;
}

type Erros = Record<string, string>;

const OPCOES_BOLETIM: { valor: PreferenciaBoletim; titulo: string; descricao: string }[] = [
  {
    valor: 'NAO_QUERO',
    titulo: 'Não quero',
    descricao: 'Não enviar o boletim para este estabelecimento.',
  },
  {
    valor: 'WHATSAPP',
    titulo: 'WhatsApp',
    descricao: 'Envio do boletim para o WhatsApp cadastrado no OTO.',
  },
  {
    valor: 'EMAIL',
    titulo: 'E-mail',
    descricao: 'Envio do boletim para o e-mail informado abaixo.',
  },
  {
    valor: 'OUTRO',
    titulo: 'Outro',
    descricao: 'Conte como prefere receber o boletim.',
  },
];

function formatarData(iso: string) {
  const [ano, mes, dia] = iso.slice(0, 10).split('-');
  return `${dia}/${mes}/${ano}`;
}

function formatarDataHora(iso: string) {
  return new Date(iso).toLocaleString('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

function lerTaxa(texto: string): number | null {
  const normalizado = texto.trim().replace(',', '.');
  if (normalizado === '') return null;
  const numero = Number(normalizado);
  return Number.isFinite(numero) ? numero : null;
}

function textoDaTaxa(taxa: number | null | undefined) {
  return taxa === null || taxa === undefined ? '' : String(taxa).replace('.', ',');
}

// O backend devolve os campos com caminhos do zod (ex.: ocupacoes.0.taxaOcupacao) ou do serviço
// (ex.: periodo.12). Aqui tudo vira a chave usada na tela: o id do período ou o nome do campo.
function errosDoBackend(campos: CampoInvalido[], periodos: PeriodoFormulario[], enviados: string[]): Erros {
  const erros: Erros = {};
  for (const { campo, mensagem } of campos) {
    const doPeriodo = campo.match(/^periodo\.(\d+)$/);
    const daOcupacao = campo.match(/^ocupacoes\.(\d+)/);
    if (doPeriodo) {
      erros[`periodo.${doPeriodo[1]}`] = mensagem;
    } else if (daOcupacao && enviados[Number(daOcupacao[1])]) {
      erros[`periodo.${enviados[Number(daOcupacao[1])]}`] = mensagem;
    } else if (campo === 'emailConfirmacao' || campo === 'preferenciaBoletimOutro' || campo === 'preferenciaBoletim') {
      erros[campo] = mensagem;
    }
  }
  if (Object.keys(erros).length === 0 && periodos.length > 0 && campos.length > 0) {
    erros.geral = campos[0].mensagem;
  }
  return erros;
}

export default function RespostaPesquisa() {
  const { token = '' } = useParams<{ token: string }>();

  const [formulario, setFormulario] = useState<Formulario | null>(null);
  const [erroCarregamento, setErroCarregamento] = useState<ErroApi | null>(null);
  const [carregando, setCarregando] = useState(true);

  const [taxas, setTaxas] = useState<Record<string, string>>({});
  const [preferencia, setPreferencia] = useState<PreferenciaBoletim | null>(null);
  const [emailBoletim, setEmailBoletim] = useState('');
  const [textoOutro, setTextoOutro] = useState('');

  const [erros, setErros] = useState<Erros>({});
  const [enviando, setEnviando] = useState(false);
  const [confirmacao, setConfirmacao] = useState<ResultadoEnvio | null>(null);

  function preencher(dados: Formulario) {
    const resposta = dados.resposta;
    setTaxas(
      Object.fromEntries(
        dados.periodos.map((periodo) => [
          periodo.id,
          textoDaTaxa(resposta?.ocupacoes.find((item) => item.periodoId === periodo.id)?.taxaOcupacao),
        ])
      )
    );
    setPreferencia(resposta?.preferenciaBoletim ?? null);
    setEmailBoletim(resposta?.emailConfirmacao ?? '');
    setTextoOutro(resposta?.preferenciaBoletimOutro ?? '');
  }

  useEffect(() => {
    let ativo = true;
    setCarregando(true);
    api<Formulario>(`/api/formulario/${encodeURIComponent(token)}`)
      .then((dados) => {
        if (!ativo) return;
        setFormulario(dados);
        preencher(dados);
      })
      .catch((erro) => {
        if (!ativo) return;
        setErroCarregamento(
          erro instanceof ErroApi ? erro : new ErroApi('Não foi possível abrir o formulário.')
        );
      })
      .finally(() => ativo && setCarregando(false));
    return () => {
      ativo = false;
    };
  }, [token]);

  const periodos = formulario?.periodos ?? [];

  const taxasValidas = useMemo(
    () =>
      periodos
        .map((periodo) => ({ periodo, taxa: lerTaxa(taxas[periodo.id] ?? '') }))
        .filter((item): item is { periodo: PeriodoFormulario; taxa: number } => item.taxa !== null),
    [periodos, taxas]
  );

  const mediaPeriodos = useMemo(() => {
    if (taxasValidas.length === 0) return null;
    return taxasValidas.reduce((soma, item) => soma + item.taxa, 0) / taxasValidas.length;
  }, [taxasValidas]);

  const pico = useMemo(
    () =>
      taxasValidas.reduce<{ periodo: PeriodoFormulario; taxa: number } | null>(
        (maior, atual) => (!maior || atual.taxa > maior.taxa ? atual : maior),
        null
      ),
    [taxasValidas]
  );

  const pontosSparkline = useMemo(() => {
    const valores = taxasValidas.map((item) => item.taxa);
    if (valores.length === 0) return [];
    const largura = 220;
    const altura = 38;
    const padX = 8;
    const padY = 6;
    const passo = valores.length > 1 ? (largura - padX * 2) / (valores.length - 1) : 0;
    return valores.map((valor, indice) => {
      const limitado = Math.min(100, Math.max(0, valor));
      return {
        x: valores.length > 1 ? padX + indice * passo : largura / 2,
        y: altura - padY - (limitado / 100) * (altura - padY * 2),
      };
    });
  }, [taxasValidas]);

  const janelaCompleta = useMemo(() => {
    if (periodos.length === 0) return null;
    const inicios = periodos.map((periodo) => periodo.dataInicio).sort();
    const fins = periodos.map((periodo) => periodo.dataFim).sort();
    return `${formatarData(inicios[0])} a ${formatarData(fins[fins.length - 1])}`;
  }, [periodos]);

  const temRealizadoEEsperado =
    periodos.some((periodo) => periodo.tipoDado === 'REALIZADO') &&
    periodos.some((periodo) => periodo.tipoDado === 'ESPERADO');

  function alterarTaxa(periodoId: string, valor: string) {
    if (!/^\d{0,3}([.,]\d{0,2})?$/.test(valor)) return;
    setTaxas((anteriores) => ({ ...anteriores, [periodoId]: valor }));
    setErros(({ [`periodo.${periodoId}`]: _removido, geral: _geral, ...resto }) => resto);
  }

  function validar(): Erros {
    const novos: Erros = {};
    for (const periodo of periodos) {
      const taxa = lerTaxa(taxas[periodo.id] ?? '');
      if (taxa === null) {
        novos[`periodo.${periodo.id}`] = 'Informe a taxa de ocupação deste período';
      } else if (taxa < 0 || taxa > 100) {
        novos[`periodo.${periodo.id}`] = 'A taxa deve estar entre 0 e 100';
      }
    }
    if (!preferencia) {
      novos.preferenciaBoletim = 'Escolha como deseja receber o boletim';
    }
    if (preferencia === 'EMAIL') {
      if (!emailBoletim.trim()) {
        novos.emailConfirmacao = 'Informe o e-mail para receber o boletim';
      } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailBoletim.trim())) {
        novos.emailConfirmacao = 'Informe um e-mail válido';
      }
    }
    if (preferencia === 'OUTRO' && !textoOutro.trim()) {
      novos.preferenciaBoletimOutro = 'Informe como prefere receber o boletim';
    }
    return novos;
  }

  async function handleEnviarResposta(evento: React.FormEvent) {
    evento.preventDefault();
    if (!formulario || enviando) return;

    const encontrados = validar();
    setErros(encontrados);
    if (Object.keys(encontrados).length > 0) return;

    const ocupacoes = periodos.map((periodo) => ({
      periodoId: periodo.id,
      taxaOcupacao: lerTaxa(taxas[periodo.id])!,
    }));

    setEnviando(true);
    try {
      const resultado = await api<ResultadoEnvio>(
        `/api/formulario/${encodeURIComponent(token)}/resposta`,
        {
          method: 'POST',
          body: JSON.stringify({
            ocupacoes,
            preferenciaBoletim: preferencia,
            emailConfirmacao: preferencia === 'EMAIL' ? emailBoletim.trim() : undefined,
            preferenciaBoletimOutro: preferencia === 'OUTRO' ? textoOutro.trim() : undefined,
          }),
        }
      );
      setFormulario({ ...formulario, resposta: resultado.resposta });
      setConfirmacao(resultado);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (erro) {
      if (erro instanceof ErroApi && erro.codigo === 'PESQUISA_ENCERRADA') {
        setErroCarregamento(erro);
        setFormulario(null);
      } else if (erro instanceof ErroApi && erro.campos?.length) {
        setErros(errosDoBackend(erro.campos, periodos, ocupacoes.map((item) => item.periodoId)));
      } else {
        setErros({
          geral: erro instanceof ErroApi ? erro.message : 'Não foi possível enviar a resposta.',
        });
      }
    } finally {
      setEnviando(false);
    }
  }

  function editarNovamente() {
    if (formulario) preencher(formulario);
    setConfirmacao(null);
    setErros({});
  }

  const tipoPesquisa = formulario?.pesquisa.tipo === 'EXPECTATIVA' ? 'Expectativa' : 'Consolidada';
  const jaRespondida = Boolean(formulario?.resposta);

  return (
    <div className="resposta-page">
      <header className="resposta-topbar">
        <div className="resposta-topbar-inner">
          <div className="resposta-marca">
            <div className="resposta-marca-icone">
              <Building2 size={18} />
            </div>
            <div className="resposta-marca-texto">
              <span className="resposta-marca-titulo">Observatório de Turismo</span>
              <span className="resposta-marca-subtitulo">MÓDULO DE COLETA HOTELEIRA</span>
            </div>
          </div>

          <div className="resposta-topbar-meta">
            {formulario && (
              <div className="resposta-protocolo">
                <span className="resposta-protocolo-label">PESQUISA</span>
                <span className="resposta-protocolo-codigo">Nº {formulario.pesquisa.codigo}</span>
              </div>
            )}
            <div className="resposta-ambiente">
              <Lock size={13} />
              <span>Ambiente Seguro</span>
            </div>
          </div>
        </div>
      </header>

      <main className="resposta-main">
        {carregando && (
          <div className="resposta-container">
            <section className="resposta-card resposta-estado">
              <Loader2 size={22} className="resposta-girando" />
              <p>Carregando o formulário...</p>
            </section>
          </div>
        )}

        {!carregando && erroCarregamento && (
          <div className="resposta-container">
            <section className="resposta-card resposta-estado">
              <AlertTriangle size={26} className="resposta-icone-alerta" />
              <h1 className="resposta-secao-titulo">
                {erroCarregamento.codigo === 'PESQUISA_ENCERRADA'
                  ? 'Pesquisa encerrada'
                  : erroCarregamento.codigo === 'LINK_INVALIDO'
                    ? 'Link inválido'
                    : 'Não foi possível abrir o formulário'}
              </h1>
              <p>{erroCarregamento.message}</p>
            </section>
          </div>
        )}

        {!carregando && formulario && confirmacao && (
          <div className="resposta-container">
            <section className="resposta-card resposta-estado">
              <CheckCircle2 size={30} className="resposta-icone-sucesso" />
              <h1 className="resposta-secao-titulo">
                {confirmacao.retificada ? 'Resposta atualizada' : 'Resposta enviada'}
              </h1>
              <p>
                Obrigado! A resposta de <strong>{formulario.estabelecimento.nomeFantasia}</strong> para
                a pesquisa nº {formulario.pesquisa.codigo} foi registrada em{' '}
                {formatarDataHora(confirmacao.resposta.atualizadaEm ?? confirmacao.resposta.enviadaEm)}.
              </p>
              {confirmacao.retificada && (
                <p className="resposta-estado-detalhe">
                  {confirmacao.camposAlterados === 0
                    ? 'Nenhum valor foi alterado.'
                    : `${confirmacao.camposAlterados} ${
                        confirmacao.camposAlterados === 1 ? 'campo alterado' : 'campos alterados'
                      }.`}
                </p>
              )}
              <p className="resposta-estado-detalhe">
                Até {formatarData(formulario.pesquisa.prazoResposta)} você pode usar este mesmo link
                para corrigir a resposta.
              </p>
              <button
                type="button"
                onClick={editarNovamente}
                className="resposta-btn resposta-btn-secundario"
              >
                <PenLine size={14} />
                Corrigir resposta
              </button>
            </section>
          </div>
        )}

        {!carregando && formulario && !confirmacao && (
          <form onSubmit={handleEnviarResposta} className="resposta-container" noValidate>
            <section className="resposta-hero-card">
              <div className="resposta-hero-info">
                <div className="resposta-hero-kicker">
                  <ClipboardCheck size={14} />
                  <span>SECRETARIA DE TURISMO &amp; OBSERVATÓRIO MUNICIPAL</span>
                </div>
                <h1 className="resposta-hero-titulo">
                  {formulario.pesquisa.titulo || 'Pesquisa Oficial de Ocupação Hoteleira'}
                </h1>
                <p className="resposta-hero-subtitulo">
                  Pesquisa nº <strong>{formulario.pesquisa.codigo}</strong> | Responda até{' '}
                  <strong>{formatarData(formulario.pesquisa.prazoResposta)}</strong> | Link
                  Exclusivo do Estabelecimento
                </p>
              </div>

              <div className="resposta-tipo-box">
                <span className="resposta-tipo-label">TIPO DE PESQUISA</span>
                <span className="resposta-tipo-badge">
                  <ClipboardCheck size={13} />
                  {tipoPesquisa}
                </span>
              </div>
            </section>

            {jaRespondida && formulario.resposta && (
              <div className="resposta-aviso-box">
                <Info size={14} className="resposta-icone-primario" />
                <span>
                  Este estabelecimento já respondeu em{' '}
                  {formatarDataHora(formulario.resposta.atualizadaEm ?? formulario.resposta.enviadaEm)}.
                  Os valores abaixo são os enviados; altere o que precisar e envie de novo.
                </span>
              </div>
            )}

            <section className="resposta-card">
              <div className="resposta-secao-topo">
                <div className="resposta-secao-titulo-grupo">
                  <span className="resposta-passo-badge">01</span>
                  <h2 className="resposta-secao-titulo">Identificação do Estabelecimento</h2>
                </div>
                <span className="resposta-tag-suave">Dados Cadastrais Oficiais</span>
              </div>

              <div className="resposta-campo">
                <div className="resposta-label-row">
                  <label htmlFor="nome-fantasia" className="resposta-label">
                    Nome Fantasia do Estabelecimento
                  </label>
                  <span className="resposta-label-dica">
                    Dados errados? Fale com o OTO para corrigir o cadastro
                  </span>
                </div>
                <div className="resposta-input-wrap">
                  <BedDouble size={15} className="resposta-input-icone" />
                  <input
                    id="nome-fantasia"
                    type="text"
                    value={formulario.estabelecimento.nomeFantasia}
                    readOnly
                    className="resposta-input"
                  />
                </div>
              </div>
            </section>

            <section className="resposta-card">
              <div className="resposta-secao-topo">
                <div className="resposta-secao-titulo-bloco">
                  <div className="resposta-secao-titulo-grupo">
                    <span className="resposta-passo-badge">02</span>
                    <h2 className="resposta-secao-titulo">Taxa de Ocupação por Período</h2>
                  </div>
                  <p className="resposta-secao-subtitulo">
                    Informe a taxa de ocupação (%) sobre o total de Unidades Habitacionais (UHs)
                    do estabelecimento em cada período
                  </p>
                </div>
                <span className="resposta-tag-azul">
                  <Info size={13} />
                  {periodos.length} {periodos.length === 1 ? 'período' : 'períodos'}
                </span>
              </div>

              <div className="resposta-ocupacao-grid">
                <div className="resposta-consolidada-box">
                  <div className="resposta-consolidada-topo">
                    <span className="resposta-consolidada-kicker">RESUMO</span>
                    <TrendingUp size={16} className="resposta-icone-primario" />
                  </div>
                  <h3 className="resposta-consolidada-titulo">Média dos Períodos</h3>
                  {janelaCompleta && (
                    <p className="resposta-consolidada-desc">
                      Média simples das taxas informadas de {janelaCompleta}.
                    </p>
                  )}

                  <div className="resposta-consolidada-input-box">
                    <span className="resposta-consolidada-input">
                      {mediaPeriodos === null ? '--' : mediaPeriodos.toFixed(1).replace('.', ',')}
                    </span>
                    <span className="resposta-consolidada-percent">%</span>
                  </div>

                  {pontosSparkline.length > 1 && (
                    <div className="resposta-sparkline-bloco">
                      <div className="resposta-sparkline-legenda">
                        <span>Por período</span>
                        {pico && (
                          <span className="resposta-sparkline-pico">
                            Pico: {pico.periodo.nome} ({textoDaTaxa(pico.taxa)}%)
                          </span>
                        )}
                      </div>
                      <svg viewBox="0 0 220 38" className="resposta-sparkline-svg" aria-hidden="true">
                        <polyline
                          fill="none"
                          stroke="#2563eb"
                          strokeWidth="2"
                          points={pontosSparkline.map((p) => `${p.x},${p.y}`).join(' ')}
                        />
                        {pontosSparkline.map((ponto, indice) => (
                          <circle
                            key={indice}
                            cx={ponto.x}
                            cy={ponto.y}
                            r="3"
                            fill="#ffffff"
                            stroke="#2563eb"
                            strokeWidth="2"
                          />
                        ))}
                      </svg>
                    </div>
                  )}
                </div>

                <div className="resposta-subperiodos-bloco">
                  <h3 className="resposta-subperiodos-titulo">Períodos da Pesquisa</h3>

                  <div className="resposta-tabela-wrap">
                    <table className="resposta-tabela">
                      <thead>
                        <tr>
                          <th>PERÍODO</th>
                          <th>JANELA</th>
                          <th>DADO</th>
                          <th className="col-direita">OCUPAÇÃO (%)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {periodos.map((periodo) => {
                          const erro = erros[`periodo.${periodo.id}`];
                          return (
                            <tr key={periodo.id}>
                              <td className="resposta-sub-codigo">{periodo.nome}</td>
                              <td className="resposta-sub-janela">
                                {formatarData(periodo.dataInicio)} a {formatarData(periodo.dataFim)}
                              </td>
                              <td>
                                {periodo.tipoDado === 'ESPERADO' ? (
                                  <span className="resposta-contexto-badge">Expectativa</span>
                                ) : (
                                  <span className="resposta-sub-contexto">Realizado</span>
                                )}
                              </td>
                              <td className="col-direita">
                                <div
                                  className={`resposta-percent-input-wrap${erro ? ' com-erro' : ''}`}
                                >
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    aria-label={`Ocupação de ${periodo.nome}`}
                                    aria-invalid={Boolean(erro)}
                                    placeholder="0"
                                    value={taxas[periodo.id] ?? ''}
                                    onChange={(e) => alterarTaxa(periodo.id, e.target.value)}
                                    className="resposta-percent-input"
                                  />
                                  <span className="resposta-percent-sufixo">%</span>
                                </div>
                                {erro && <span className="resposta-erro-campo">{erro}</span>}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="resposta-subperiodos-rodape">
                    <div className="resposta-subperiodos-nota">
                      <Info size={13} />
                      <span>
                        {temRealizadoEEsperado
                          ? 'Nos períodos "Realizado" informe a ocupação que aconteceu; nos de "Expectativa", a ocupação prevista.'
                          : 'Use até 2 casas decimais (ex.: 72,5).'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            <section className="resposta-card">
              <div className="resposta-secao-titulo-bloco">
                <div className="resposta-secao-titulo-grupo">
                  <span className="resposta-passo-badge">03</span>
                  <h2 className="resposta-secao-titulo">
                    Deseja receber o Boletim Oficial consolidado do Observatório de Turismo?
                  </h2>
                </div>
                <p className="resposta-secao-subtitulo">
                  Publicação com os indicadores consolidados do município, taxas médias e
                  análises comparativas.
                </p>
              </div>

              <div className="resposta-boletim-grid resposta-boletim-grid-4" role="radiogroup">
                {OPCOES_BOLETIM.map((opcao) => (
                  <button
                    key={opcao.valor}
                    type="button"
                    role="radio"
                    aria-checked={preferencia === opcao.valor}
                    onClick={() => {
                      setPreferencia(opcao.valor);
                      setErros(({ preferenciaBoletim: _p, emailConfirmacao: _e, preferenciaBoletimOutro: _o, ...resto }) => resto);
                    }}
                    className={`resposta-boletim-card ${preferencia === opcao.valor ? 'ativo' : ''}`}
                  >
                    <span className="resposta-radio">
                      {preferencia === opcao.valor && <span className="resposta-radio-ponto" />}
                    </span>
                    <div>
                      <span className="resposta-boletim-titulo">{opcao.titulo}</span>
                      <p className="resposta-boletim-desc">{opcao.descricao}</p>
                    </div>
                  </button>
                ))}
              </div>
              {erros.preferenciaBoletim && (
                <span className="resposta-erro-campo">{erros.preferenciaBoletim}</span>
              )}

              {preferencia === 'WHATSAPP' && (
                <div className="resposta-contato-extra">
                  <div className="resposta-aviso-box">
                    <MessageSquare size={14} className="resposta-icone-whatsapp" />
                    <span>
                      O boletim será enviado para o número de WhatsApp que o OTO tem no cadastro do
                      estabelecimento.
                    </span>
                  </div>
                </div>
              )}

              {preferencia === 'EMAIL' && (
                <div className="resposta-contato-extra">
                  <label htmlFor="email-boletim" className="resposta-label">
                    E-mail para receber o boletim <span className="resposta-obrigatorio">*</span>
                  </label>
                  <div
                    className={`resposta-input-wrap resposta-contato-input-wrap${
                      erros.emailConfirmacao ? ' com-erro' : ''
                    }`}
                  >
                    <Mail size={15} className="resposta-input-icone" />
                    <input
                      id="email-boletim"
                      type="email"
                      value={emailBoletim}
                      aria-invalid={Boolean(erros.emailConfirmacao)}
                      onChange={(e) => {
                        setEmailBoletim(e.target.value);
                        setErros(({ emailConfirmacao: _e, ...resto }) => resto);
                      }}
                      placeholder="contato@estabelecimento.com.br"
                      className="resposta-input"
                    />
                  </div>
                  {erros.emailConfirmacao ? (
                    <span className="resposta-erro-campo">{erros.emailConfirmacao}</span>
                  ) : (
                    <span className="resposta-contato-nota">
                      Usado só para o envio do boletim
                    </span>
                  )}
                </div>
              )}

              {preferencia === 'OUTRO' && (
                <div className="resposta-contato-extra">
                  <label htmlFor="boletim-outro" className="resposta-label">
                    Como prefere receber? <span className="resposta-obrigatorio">*</span>
                  </label>
                  <div
                    className={`resposta-input-wrap resposta-contato-input-wrap${
                      erros.preferenciaBoletimOutro ? ' com-erro' : ''
                    }`}
                  >
                    <input
                      id="boletim-outro"
                      type="text"
                      maxLength={200}
                      value={textoOutro}
                      aria-invalid={Boolean(erros.preferenciaBoletimOutro)}
                      onChange={(e) => {
                        setTextoOutro(e.target.value);
                        setErros(({ preferenciaBoletimOutro: _o, ...resto }) => resto);
                      }}
                      placeholder="Ex.: impresso entregue na recepção"
                      className="resposta-input resposta-input-sem-icone"
                    />
                  </div>
                  {erros.preferenciaBoletimOutro && (
                    <span className="resposta-erro-campo">{erros.preferenciaBoletimOutro}</span>
                  )}
                </div>
              )}

              {erros.geral && (
                <div className="resposta-alerta-erro" role="alert">
                  <AlertTriangle size={15} />
                  <span>{erros.geral}</span>
                </div>
              )}
              {Object.keys(erros).some((chave) => chave.startsWith('periodo.')) && !erros.geral && (
                <div className="resposta-alerta-erro" role="alert">
                  <AlertTriangle size={15} />
                  <span>Confira as taxas de ocupação destacadas acima.</span>
                </div>
              )}

              <div className="resposta-acoes-rodape">
                <button
                  type="submit"
                  disabled={enviando}
                  className="resposta-btn resposta-btn-primario"
                >
                  {enviando ? 'Enviando...' : jaRespondida ? 'Atualizar Resposta' : 'Enviar Resposta'}
                  {enviando ? <Loader2 size={14} className="resposta-girando" /> : <Send size={14} />}
                </button>
              </div>
            </section>
          </form>
        )}
      </main>
    </div>
  );
}
