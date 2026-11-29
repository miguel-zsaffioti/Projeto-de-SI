import { useEffect, useMemo, useState } from 'react'
import {
  BadgeCheck,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  FileText,
  History,
  Info,
  Link2,
  Mail,
  MessageSquare,
  Rocket,
  Search,
  Send,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react'
import { api } from '../lib/api'
import { lerSessao } from '../lib/sessao'
import './Pesquisa.css'

type TipoPesquisa = 'CONSOLIDADA' | 'EXPECTATIVA'
type TipoDado = 'REALIZADO' | 'ESPERADO'

type Periodo = {
  id: string
  nome: string
  dataInicio: string
  dataFim: string
  tipoDado: TipoDado
}

type Contato = {
  canal: 'EMAIL' | 'WHATSAPP'
  valor: string
  principal: boolean
}

type Estabelecimento = {
  id: string
  codigoInterno: string
  nomeFantasia: string
  tipoHospedagem: string
  ativo: boolean
  contatos: Contato[]
  semEmail: boolean
  semWhatsApp: boolean
}

type PesquisaSalva = {
  id: string
  codigo: string
  titulo: string
  tipo: TipoPesquisa
  status: 'ABERTA' | 'ENCERRADA'
  abertaEm: string
  prazoResposta: string
  encerradaEm: string | null
  prazoVencido: boolean
  totalPeriodos: number
  periodos: Periodo[]
  totalConvites: number
  totalRespondidos: number
}

type ConviteCriado = {
  id: string
  status: string
  estabelecimento: { id: string; codigoInterno: string; nomeFantasia: string }
  link: string
  email: { status: string; para?: string; erro?: string }
  whatsapp: { status: string; numero?: string; mensagem?: string; linkWhatsApp?: string; erro?: string }
}

type ResultadoCriacao = {
  pesquisa: PesquisaSalva
  totalConvites: number
  envio: {
    smtpConfigurado: boolean
    emailsEnviados: number
    emailsComFalha: number
    semEmail: number
    mensagensWhatsApp: number
  }
  convites: ConviteCriado[]
}

type TipoToast = 'sucesso' | 'aviso' | 'erro'

type DadosEstabelecimentos = {
  total: number
  estabelecimentos: Estabelecimento[]
}

type PrazoSugerido = { data: string; prazoResposta: string }

function formatarDataBr(isoDate: string): string {
  if (!isoDate) return '--/--/----'
  const [ano, mes, dia] = isoDate.slice(0, 10).split('-')
  return ano && mes && dia ? `${dia}/${mes}/${ano}` : isoDate
}

function calcularDiferencaDias(inicio: string, fim: string): number {
  if (!inicio || !fim) return 0
  const d1 = new Date(`${inicio}T00:00:00Z`)
  const d2 = new Date(`${fim}T00:00:00Z`)
  const diferenca = Math.round((d2.getTime() - d1.getTime()) / 86_400_000)
  return Math.max(0, diferenca + 1)
}

function dataHojeNoBrasil() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
}

function rotuloTipo(tipo: TipoPesquisa) {
  return tipo === 'CONSOLIDADA' ? 'Consolidada' : 'Expectativa / Projeção'
}

function rotuloStatus(status: PesquisaSalva['status']) {
  return status === 'ABERTA' ? 'Aberta' : 'Encerrada'
}

function contatosDo(estabelecimento: Estabelecimento, canal: Contato['canal']) {
  const contatos = estabelecimento.contatos.filter((contato) => contato.canal === canal)
  return (contatos.find((contato) => contato.principal) ?? contatos[0])?.valor ?? null
}

function comporResumoCriacao(resultado: ResultadoCriacao) {
  const { envio, totalConvites } = resultado
  const email = envio.smtpConfigurado
    ? `${envio.emailsEnviados} e-mails enviados, ${envio.emailsComFalha} falhas e ${envio.semEmail} sem contato`
    : 'SMTP não configurado; os convites por e-mail não foram enviados'
  return `Pesquisa ${resultado.pesquisa.codigo} criada para ${totalConvites} estabelecimentos. ${email}. ${envio.mensagensWhatsApp} links de WhatsApp preparados.`
}

export default function Pesquisa() {
  const [tipo, setTipo] = useState<TipoPesquisa>('CONSOLIDADA')
  const [estabelecimentos, setEstabelecimentos] = useState<Estabelecimento[]>([])
  const [pesquisas, setPesquisas] = useState<PesquisaSalva[]>([])
  const [periodosDisponiveis, setPeriodosDisponiveis] = useState<Periodo[]>([])
  const [buscaEstabelecimento, setBuscaEstabelecimento] = useState('')
  const [periodoSelecionadoId, setPeriodoSelecionadoId] = useState('')
  const [nomePeriodo, setNomePeriodo] = useState('')
  const [dataInicio, setDataInicio] = useState('')
  const [dataFim, setDataFim] = useState('')
  const [prazoSugerido, setPrazoSugerido] = useState('')
  const [prazoLimite, setPrazoLimite] = useState('')
  const [copiadoId, setCopiadoId] = useState<string | null>(null)
  const [modalPesquisas, setModalPesquisas] = useState(false)
  const [modalPreview, setModalPreview] = useState(false)
  const [ultimaCriacao, setUltimaCriacao] = useState<ResultadoCriacao | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [toastType, setToastType] = useState<TipoToast>('sucesso')
  const [erro, setErro] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [salvando, setSalvando] = useState(false)

  const mostrarToast = (mensagem: string, tipoToast: TipoToast = 'sucesso') => {
    setToast(mensagem)
    setToastType(tipoToast)
    window.setTimeout(() => {
      setToast((atual) => (atual === mensagem ? null : atual))
    }, 5000)
  }

  useEffect(() => {
    let ativo = true
    const token = lerSessao()?.token
    if (!token) {
      setErro('Sessão não encontrada. Faça login novamente.')
      setCarregando(false)
      return
    }

    Promise.all([
      api<DadosEstabelecimentos>('/api/estabelecimentos', { headers: { Authorization: `Bearer ${token}` } }),
      api<PesquisaSalva[]>('/api/pesquisas', { headers: { Authorization: `Bearer ${token}` } }),
      api<PrazoSugerido>('/api/pesquisas/prazo-sugerido', { headers: { Authorization: `Bearer ${token}` } }),
    ])
      .then(([dadosEstabelecimentos, pesquisasSalvas, prazo]) => {
        if (!ativo) return
        const periodosUnicos = new Map<string, Periodo>()
        pesquisasSalvas.forEach((pesquisa) => {
          pesquisa.periodos.forEach((periodo) => {
            if (!periodosUnicos.has(periodo.id)) periodosUnicos.set(periodo.id, periodo)
          })
        })
        const disponiveis = [...periodosUnicos.values()].sort(
          (a, b) => b.dataInicio.localeCompare(a.dataInicio) || a.nome.localeCompare(b.nome, 'pt-BR'),
        )
        setEstabelecimentos(dadosEstabelecimentos.estabelecimentos)
        setPesquisas(pesquisasSalvas)
        setPeriodosDisponiveis(disponiveis)
        setPrazoSugerido(prazo.data)
        setPrazoLimite(prazo.data)
        if (disponiveis[0]) {
          setPeriodoSelecionadoId(disponiveis[0].id)
          setNomePeriodo(disponiveis[0].nome)
          setDataInicio(disponiveis[0].dataInicio)
          setDataFim(disponiveis[0].dataFim)
          setTipo(disponiveis[0].tipoDado === 'REALIZADO' ? 'CONSOLIDADA' : 'EXPECTATIVA')
        }
      })
      .catch((erroApi: unknown) => {
        if (ativo) setErro(erroApi instanceof Error ? erroApi.message : 'Não foi possível carregar os dados da pesquisa.')
      })
      .finally(() => {
        if (ativo) setCarregando(false)
      })

    return () => {
      ativo = false
    }
  }, [])

  const estabelecimentosFiltrados = useMemo(() => {
    const termo = buscaEstabelecimento.trim().toLocaleLowerCase('pt-BR')
    if (!termo) return estabelecimentos
    return estabelecimentos.filter((estabelecimento) =>
      [estabelecimento.nomeFantasia, estabelecimento.codigoInterno, estabelecimento.tipoHospedagem]
        .some((valor) => valor.toLocaleLowerCase('pt-BR').includes(termo)),
    )
  }, [buscaEstabelecimento, estabelecimentos])

  const duracaoDias = useMemo(() => calcularDiferencaDias(dataInicio, dataFim), [dataInicio, dataFim])
  const toleranciaDias = useMemo(() => calcularDiferencaDias(dataFim, prazoLimite) - 1, [dataFim, prazoLimite])
  const tipoDado: TipoDado = tipo === 'CONSOLIDADA' ? 'REALIZADO' : 'ESPERADO'

  const selecionarPeriodo = (id: string) => {
    setPeriodoSelecionadoId(id)
    const periodo = periodosDisponiveis.find((item) => item.id === id)
    if (periodo) {
      setNomePeriodo(periodo.nome)
      setDataInicio(periodo.dataInicio)
      setDataFim(periodo.dataFim)
      setTipo(periodo.tipoDado === 'REALIZADO' ? 'CONSOLIDADA' : 'EXPECTATIVA')
    } else {
      setNomePeriodo('')
      setDataInicio('')
      setDataFim('')
    }
  }

  const selecionarTipo = (novoTipo: TipoPesquisa) => {
    setTipo(novoTipo)
    const tipoNovoPeriodo: TipoDado = novoTipo === 'CONSOLIDADA' ? 'REALIZADO' : 'ESPERADO'
    if (periodosDisponiveis.find((periodo) => periodo.id === periodoSelecionadoId)?.tipoDado !== tipoNovoPeriodo) {
      setPeriodoSelecionadoId('')
    }
  }

  const recarregarPesquisas = async (token: string) => {
    const salvas = await api<PesquisaSalva[]>('/api/pesquisas', {
      headers: { Authorization: `Bearer ${token}` },
    })
    setPesquisas(salvas)
    const periodosUnicos = new Map<string, Periodo>()
    salvas.forEach((pesquisa) => pesquisa.periodos.forEach((periodo) => periodosUnicos.set(periodo.id, periodo)))
    setPeriodosDisponiveis([...periodosUnicos.values()].sort((a, b) => b.dataInicio.localeCompare(a.dataInicio)))
  }

  const handleCopiarLink = async (convite: ConviteCriado) => {
    try {
      await navigator.clipboard.writeText(convite.link)
      setCopiadoId(convite.id)
      mostrarToast(`Link de ${convite.estabelecimento.nomeFantasia} copiado.`)
      window.setTimeout(() => setCopiadoId((atual) => (atual === convite.id ? null : atual)), 2000)
    } catch {
      mostrarToast('Não foi possível copiar o link neste navegador.', 'erro')
    }
  }

  const registrarPesquisa = async () => {
    if (carregando || salvando) return
    if (estabelecimentos.length === 0) {
      mostrarToast('Não há estabelecimentos ativos para receber a pesquisa.', 'erro')
      return
    }
    if (!nomePeriodo.trim() || !dataInicio || !dataFim || !prazoLimite) {
      mostrarToast('Informe o nome do período, as datas de início e fim e o prazo de resposta.', 'erro')
      return
    }
    if (dataFim < dataInicio) {
      mostrarToast('A data de fim não pode ser anterior à data de início.', 'erro')
      return
    }
    if (prazoLimite <= dataHojeNoBrasil()) {
      mostrarToast('O prazo de resposta deve ser uma data futura.', 'erro')
      return
    }

    const token = lerSessao()?.token
    if (!token) {
      mostrarToast('Sessão não encontrada. Faça login novamente.', 'erro')
      return
    }

    setSalvando(true)
    setErro(null)
    try {
      const resultado = await api<ResultadoCriacao>('/api/pesquisas', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          tipo,
          periodos: [{ nome: nomePeriodo.trim(), dataInicio, dataFim, tipoDado }],
          prazoResposta: prazoLimite,
        }),
      })
      setUltimaCriacao(resultado)
      setModalPreview(false)
      try {
        await recarregarPesquisas(token)
        mostrarToast(comporResumoCriacao(resultado), resultado.envio.emailsComFalha > 0 ? 'aviso' : 'sucesso')
      } catch (erroAtualizacao) {
        mostrarToast(
          `Pesquisa ${resultado.pesquisa.codigo} criada, mas a lista não foi atualizada: ${
            erroAtualizacao instanceof Error ? erroAtualizacao.message : 'erro desconhecido'
          }`,
          'aviso',
        )
      }
    } catch (erroApi) {
      mostrarToast(erroApi instanceof Error ? erroApi.message : 'Não foi possível criar a pesquisa.', 'erro')
    } finally {
      setSalvando(false)
    }
  }

  const handleCancelar = () => {
    setTipo('CONSOLIDADA')
    setPeriodoSelecionadoId('')
    setNomePeriodo('')
    setDataInicio('')
    setDataFim('')
    setPrazoLimite(prazoSugerido)
    setErro(null)
    mostrarToast('Formulário limpo.')
  }

  const totalEstabelecimentos = estabelecimentos.length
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
              Configure o período e crie uma coleta para os estabelecimentos ativos cadastrados no sistema.
            </p>
          </div>

          <div className="pesquisa-header-acoes">
            <button type="button" onClick={() => setModalPesquisas(true)} className="pesquisa-btn pesquisa-btn-secundario">
              <FileText size={14} />
              Ver Pesquisas Cadastradas
            </button>
            <button
              type="button"
              onClick={() => void registrarPesquisa()}
              className="pesquisa-btn pesquisa-btn-primario"
              disabled={carregando || salvando || totalEstabelecimentos === 0}
            >
              <Send size={14} />
              {salvando ? 'Criando Pesquisa...' : 'Criar Pesquisa'}
            </button>
          </div>
        </div>

        {erro && <p className="pesquisa-alerta" role="alert">{erro}</p>}

        <section className="pesquisa-card">
          <div className="pesquisa-secao-topo">
            <div className="pesquisa-secao-titulo-grupo">
              <span className="pesquisa-passo-badge">1</span>
              <h2 className="pesquisa-secao-titulo">Tipo de Pesquisa e Natureza dos Dados</h2>
            </div>
            <span className="pesquisa-secao-tag">Metodologia Cadastral</span>
          </div>

          <div className="pesquisa-tipos-grid">
            <button
              type="button"
              onClick={() => selecionarTipo('CONSOLIDADA')}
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
                Coleta de dados realizados e apurados em períodos já transcorridos.
              </p>
              <div className="pesquisa-tipo-finalidade">
                <TrendingUp size={14} />
                <span>Natureza do período: Realizado</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => selecionarTipo('EXPECTATIVA')}
              className={`pesquisa-tipo-card ${tipo === 'EXPECTATIVA' ? 'ativo' : ''}`}
            >
              <div className="pesquisa-tipo-topo">
                <div className="pesquisa-tipo-titulo-linha">
                  <Sparkles size={16} />
                  <span className="pesquisa-tipo-titulo">Pesquisa de Expectativa / Projeção</span>
                </div>
                <span className="pesquisa-radio">{tipo === 'EXPECTATIVA' && <span className="pesquisa-radio-ponto" />}</span>
              </div>
              <p className="pesquisa-tipo-desc">
                Coleta de estimativas para períodos futuros, feriados ou eventos.
              </p>
              <div className="pesquisa-tipo-finalidade pesquisa-tipo-finalidade-azul">
                <Calendar size={14} />
                <span>Natureza do período: Esperado</span>
              </div>
            </button>
          </div>
        </section>

        <section className="pesquisa-card">
          <div className="pesquisa-secao-titulo-grupo">
            <span className="pesquisa-passo-badge">2</span>
            <h2 className="pesquisa-secao-titulo">Destinatários da Pesquisa</h2>
          </div>

          <div className="pesquisa-destinatarios-resumo">
            <div className="pesquisa-destinatarios-total">
              <Building2 size={20} className="pesquisa-icone-azul" />
              <div>
                <strong>{carregando ? '...' : totalEstabelecimentos}</strong>
                <span>estabelecimentos ativos receberão convites individuais</span>
              </div>
            </div>
            <p>
              A API envia convites a todos os estabelecimentos ativos. Não é possível selecionar um destinatário específico nesta operação.
            </p>
          </div>

          <div className="pesquisa-campo">
            <label htmlFor="busca-estabelecimento" className="pesquisa-label">Consultar estabelecimentos incluídos</label>
            <div className="pesquisa-input-busca-wrap">
              <Search size={15} className="pesquisa-input-busca-icone" />
              <input
                id="busca-estabelecimento"
                type="search"
                value={buscaEstabelecimento}
                onChange={(evento) => setBuscaEstabelecimento(evento.target.value)}
                placeholder="Buscar por nome, código ou tipo..."
                className="pesquisa-input pesquisa-input-busca"
              />
            </div>
          </div>

          <div className="pesquisa-estabelecimentos-lista">
            {carregando && <p className="pesquisa-lista-vazia">Carregando estabelecimentos...</p>}
            {estabelecimentosFiltrados.map((estabelecimento) => {
              const email = contatosDo(estabelecimento, 'EMAIL')
              const whatsapp = contatosDo(estabelecimento, 'WHATSAPP')
              return (
                <div key={estabelecimento.id} className="pesquisa-estabelecimento-linha">
                  <div className="pesquisa-estabelecimento-nome-linha">
                    <span className="pesquisa-estabelecimento-nome">{estabelecimento.nomeFantasia}</span>
                    <span className="pesquisa-badge-validado">{estabelecimento.codigoInterno}</span>
                  </div>
                  <span className="pesquisa-estabelecimento-sub">{estabelecimento.tipoHospedagem}</span>
                  <span className="pesquisa-estabelecimento-contatos-resumo">
                    {email ? <><Mail size={12} /> {email}</> : 'Sem e-mail'}
                    <span>•</span>
                    {whatsapp ? <><MessageSquare size={12} /> {whatsapp}</> : 'Sem WhatsApp'}
                  </span>
                </div>
              )
            })}
            {!carregando && estabelecimentosFiltrados.length === 0 && (
              <p className="pesquisa-lista-vazia">
                {estabelecimentos.length === 0 ? 'Nenhum estabelecimento ativo cadastrado.' : 'Nenhum estabelecimento corresponde à busca.'}
              </p>
            )}
          </div>

          <div className="pesquisa-canais-aviso">
            <Info size={15} />
            <span>
              Ao criar a pesquisa, o backend tenta enviar e-mails se o SMTP estiver configurado e prepara links de WhatsApp para os contatos cadastrados. Os canais não são configuráveis por pesquisa.
            </span>
          </div>

          <div className="pesquisa-bloco-interno">
            <div className="pesquisa-secao-topo">
              <div className="pesquisa-secao-titulo-grupo">
                <span className="pesquisa-passo-badge">3</span>
                <h2 className="pesquisa-secao-titulo">Vigência e Definição do Período</h2>
              </div>
              <span className="pesquisa-secao-tag">Cronograma de Campo</span>
            </div>

            <div className="pesquisa-vigencia-grid">
              <div className="pesquisa-campo">
                <label htmlFor="periodo-cadastrado" className="pesquisa-label">Período cadastrado</label>
                <select
                  id="periodo-cadastrado"
                  value={periodoSelecionadoId}
                  onChange={(evento) => selecionarPeriodo(evento.target.value)}
                  className="pesquisa-select-soft"
                >
                  <option value="">Criar novo período</option>
                  {periodosDisponiveis.map((periodo) => (
                    <option key={periodo.id} value={periodo.id}>
                      {periodo.nome} ({formatarDataBr(periodo.dataInicio)} – {formatarDataBr(periodo.dataFim)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="pesquisa-campo">
                <label htmlFor="nome-periodo" className="pesquisa-label">
                  Nome do Período <span className="pesquisa-obrigatorio">*</span>
                </label>
                <input
                  id="nome-periodo"
                  type="text"
                  value={nomePeriodo}
                  onChange={(evento) => setNomePeriodo(evento.target.value)}
                  maxLength={160}
                  placeholder="Ex.: Carnaval 2027"
                  className="pesquisa-input-soft"
                />
              </div>

              <div className="pesquisa-campo">
                <label htmlFor="data-inicio" className="pesquisa-label">
                  Data de Início <span className="pesquisa-obrigatorio">*</span>
                </label>
                <input
                  id="data-inicio"
                  type="date"
                  value={dataInicio}
                  onChange={(evento) => setDataInicio(evento.target.value)}
                  className="pesquisa-input-soft"
                />
              </div>

              <div className="pesquisa-campo">
                <label htmlFor="data-fim" className="pesquisa-label">
                  Data de Fim <span className="pesquisa-obrigatorio">*</span>
                </label>
                <input
                  id="data-fim"
                  type="date"
                  value={dataFim}
                  onChange={(evento) => setDataFim(evento.target.value)}
                  className="pesquisa-input-soft"
                />
              </div>

              <div className="pesquisa-campo">
                <label htmlFor="prazo-limite" className="pesquisa-label">
                  Prazo Limite para Resposta <span className="pesquisa-obrigatorio">*</span>
                </label>
                <input
                  id="prazo-limite"
                  type="date"
                  value={prazoLimite}
                  min={dataHojeNoBrasil()}
                  onChange={(evento) => setPrazoLimite(evento.target.value)}
                  className="pesquisa-input-soft"
                />
                {prazoSugerido && (
                  <button type="button" className="pesquisa-prazo-sugerido" onClick={() => setPrazoLimite(prazoSugerido)}>
                    Usar prazo padrão: {formatarDataBr(prazoSugerido)}
                  </button>
                )}
              </div>
            </div>

            <div className="pesquisa-duracao-barra">
              <div className="pesquisa-duracao-esquerda">
                <Clock size={14} />
                <span>Duração: {duracaoDias} dias | Natureza: {tipoDado === 'REALIZADO' ? 'Realizado' : 'Esperado'}</span>
              </div>
              <div className="pesquisa-duracao-direita">
                <span className="pesquisa-ponto-azul" />
                <span>
                  {dataFim && prazoLimite && prazoLimite >= dataFim
                    ? `Janela até o prazo: +${toleranciaDias} dias`
                    : 'O prazo de resposta deve ser igual ou posterior ao fim do período'}
                </span>
              </div>
            </div>
          </div>

          <div className="pesquisa-resumo-banner">
            <div className="pesquisa-resumo-info">
              <span className="pesquisa-resumo-kicker">Resumo da Configuração</span>
              <div className="pesquisa-resumo-linha">
                <span>Tipo: <strong className="destaque-azul">{rotuloTipo(tipo)}</strong></span>
                <span className="pesquisa-kicker-sep">•</span>
                <span>Período: <strong>{nomePeriodo || 'Não informado'}</strong></span>
              </div>
              <div className="pesquisa-resumo-linha">
                <span>Vigência: <strong>{formatarDataBr(dataInicio)} a {formatarDataBr(dataFim)}</strong></span>
                <span className="pesquisa-kicker-sep">•</span>
                <span>Destinatários: <strong>{totalEstabelecimentos} ativos</strong></span>
              </div>
            </div>

            <div className="pesquisa-resumo-acoes">
              <button type="button" onClick={handleCancelar} className="pesquisa-btn pesquisa-btn-branco" disabled={salvando}>
                Limpar
              </button>
              <button type="button" onClick={() => setModalPreview(true)} className="pesquisa-btn pesquisa-btn-branco-escuro">
                <Eye size={14} className="pesquisa-icone-azul" />
                Pré-visualizar
              </button>
              <button type="button" onClick={() => void registrarPesquisa()} className="pesquisa-btn pesquisa-btn-escuro" disabled={carregando || salvando || totalEstabelecimentos === 0}>
                <Rocket size={14} />
                {salvando ? 'Criando...' : 'Criar e Processar Convites'}
              </button>
            </div>
          </div>

          <div className="pesquisa-bloco-interno">
            <div className="pesquisa-secao-topo">
              <div className="pesquisa-secao-titulo-grupo">
                <span className="pesquisa-passo-badge">4</span>
                <h2 className="pesquisa-secao-titulo">Links Únicos e Resultado dos Envios</h2>
              </div>
              <span className="pesquisa-secao-tag">Gerados pelo Backend</span>
            </div>

            {ultimaCriacao ? (
              <>
                <div className="pesquisa-criacao-resumo">
                  <BadgeCheck size={18} />
                  <div>
                    <strong>Pesquisa {ultimaCriacao.pesquisa.codigo} criada</strong>
                    <span>{ultimaCriacao.pesquisa.titulo} · {comporResumoCriacao(ultimaCriacao)}</span>
                  </div>
                </div>
                <div className="pesquisa-links-gerados">
                  {ultimaCriacao.convites.map((convite) => (
                    <div className="pesquisa-link-gerado" key={convite.id}>
                      <div>
                        <strong>{convite.estabelecimento.nomeFantasia}</strong>
                        <span>
                          E-mail: {convite.email.status === 'ENVIADO' ? 'enviado' : convite.email.status === 'FALHOU' ? 'falhou' : 'sem contato'}
                          {' · '}
                          WhatsApp: {convite.whatsapp.status === 'PREPARADO' ? 'link preparado' : convite.whatsapp.status === 'SEM_CONTATO' ? 'sem contato' : 'contato inválido'}
                        </span>
                      </div>
                      <a href={convite.link} target="_blank" rel="noreferrer" className="pesquisa-link-url">{convite.link}</a>
                      <button type="button" onClick={() => void handleCopiarLink(convite)} className="pesquisa-btn pesquisa-btn-link">
                        {copiadoId === convite.id ? <Check size={14} /> : <Copy size={14} />}
                        {copiadoId === convite.id ? 'Copiado' : 'Copiar'}
                      </button>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="pesquisa-link-nota">
                <Link2 size={14} />
                <span>Os links individuais só são gerados pelo backend depois que a pesquisa é criada.</span>
              </div>
            )}
          </div>
        </section>
      </div>

      {modalPesquisas && (
        <div className="pesquisa-modal-overlay">
          <div className="pesquisa-modal">
            <div className="pesquisa-modal-topo">
              <div>
                <h3 className="pesquisa-modal-titulo">Pesquisas Cadastradas</h3>
                <p className="pesquisa-modal-sub">Registros carregados do banco de dados</p>
              </div>
              <button type="button" onClick={() => setModalPesquisas(false)} className="pesquisa-modal-fechar" aria-label="Fechar">
                <X size={16} />
              </button>
            </div>

            <div className="pesquisa-ativas-lista">
              {carregando && <p className="pesquisa-lista-vazia">Carregando pesquisas...</p>}
              {pesquisas.map((pesquisa) => (
                <div key={pesquisa.id} className="pesquisa-ativa-item">
                  <div>
                    <div className="pesquisa-ativa-topo">
                      <span className="pesquisa-ativa-nome">{pesquisa.codigo} · {pesquisa.titulo}</span>
                      <span className={`pesquisa-status-badge ${pesquisa.status === 'ABERTA' ? 'pesquisa-status-disparada' : 'pesquisa-status-rascunho'}`}>
                        {rotuloStatus(pesquisa.status)}
                      </span>
                    </div>
                    <p className="pesquisa-ativa-meta">
                      {pesquisa.periodos.map((periodo) => `${periodo.nome} (${formatarDataBr(periodo.dataInicio)} a ${formatarDataBr(periodo.dataFim)})`).join(' · ')}
                    </p>
                    <p className="pesquisa-ativa-meta">
                      {pesquisa.totalRespondidos} de {pesquisa.totalConvites} respondentes · prazo {formatarDataBr(pesquisa.prazoResposta)}
                    </p>
                  </div>
                  <span className="pesquisa-ativa-tipo">{rotuloTipo(pesquisa.tipo)}</span>
                </div>
              ))}
              {!carregando && pesquisas.length === 0 && <p className="pesquisa-lista-vazia">Nenhuma pesquisa cadastrada.</p>}
            </div>
          </div>
        </div>
      )}

      {modalPreview && (
        <div className="pesquisa-modal-overlay">
          <div className="pesquisa-modal pesquisa-modal-pequeno">
            <div className="pesquisa-modal-topo">
              <div>
                <span className="pesquisa-modal-kicker">Pré-visualização da configuração</span>
                <h3 className="pesquisa-modal-titulo">{nomePeriodo || 'Novo período'}</h3>
              </div>
              <button type="button" onClick={() => setModalPreview(false)} className="pesquisa-modal-fechar" aria-label="Fechar">
                <X size={16} />
              </button>
            </div>

            <div className="pesquisa-preview-box">
              <p><strong>Tipo:</strong> {rotuloTipo(tipo)}</p>
              <p><strong>Natureza dos dados:</strong> {tipoDado === 'REALIZADO' ? 'Realizado' : 'Esperado'}</p>
              <p><strong>Vigência:</strong> {formatarDataBr(dataInicio)} a {formatarDataBr(dataFim)}</p>
              <p><strong>Prazo limite:</strong> {formatarDataBr(prazoLimite)}</p>
              <p><strong>Destinatários:</strong> {totalEstabelecimentos} estabelecimentos ativos</p>
              <p>
                O servidor tenta enviar os convites por e-mail conforme a configuração SMTP e prepara links de WhatsApp.
              </p>
            </div>

            <div className="pesquisa-modal-rodape">
              <button type="button" onClick={() => setModalPreview(false)} className="pesquisa-btn pesquisa-btn-branco">
                Voltar
              </button>
              <button type="button" onClick={() => void registrarPesquisa()} className="pesquisa-btn pesquisa-btn-primario" disabled={salvando || carregando}>
                <Send size={14} />
                {salvando ? 'Criando...' : 'Criar Pesquisa'}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className={`pesquisa-toast pesquisa-toast-${toastType}`} role="status" aria-live="polite">
          <CheckCircle2 size={16} className="pesquisa-toast-icone" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  )
}
