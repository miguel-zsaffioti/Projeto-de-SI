import { useEffect, useMemo, useState } from 'react'
import {
  formatarValor,
  ocupacaoResumo,
  rotuloPesquisa,
  validarCampo,
  type CampoAuditoria,
  type RegistroHistorico,
  type RespostaAuditoria,
  type TipoPesquisaTela,
} from '../dados/auditoria'
import { api } from '../lib/api'
import { lerSessao } from '../lib/sessao'
import './Auditoria.css'

type FiltroPesquisa = 'TODAS' | TipoPesquisaTela
type FiltroStatus = 'TODOS' | 'COMPLETA' | 'EXCLUIDO'

const BOLETINS = [
  { valor: 'NAO_QUERO', rotulo: 'Não quero receber' },
  { valor: 'WHATSAPP', rotulo: 'WhatsApp' },
  { valor: 'EMAIL', rotulo: 'E-mail' },
  { valor: 'OUTRO', rotulo: 'Outro' },
]

type RespostaApi = {
  id: string
  estabelecimento: { nomeFantasia: string }
  preferenciaBoletim: string
  preferenciaBoletimOutro: string | null
  emailConfirmacao: string | null
  ocupacoes: { periodoId: string; periodo: string; taxaOcupacao: number | null }[]
  pesquisa: { tipo: TipoPesquisaTela }
}

type HistoricoApi = {
  id: string
  alteradoEm: string
  autor: 'ESTABELECIMENTO' | 'ADMINISTRADOR'
  administrador: { nome: string } | null
  acao: string
  respostaId: string
  estabelecimento: { nomeFantasia: string }
  campo: string
  periodo: { id: string; nome: string | null } | null
  valorAnterior: string | null
  valorNovo: string | null
}

type ListaApi<T> = { total: number; respostas?: T[]; historico?: T[] }
type CorrecaoApi =
  | { campo: 'taxaOcupacao'; periodoId: string; valor: number | null }
  | { campo: 'preferenciaBoletim'; valor: 'NAO_QUERO' | 'WHATSAPP' | 'EMAIL' | 'OUTRO' }
  | { campo: 'preferenciaBoletimOutro'; valor: string | null }
  | { campo: 'emailConfirmacao'; valor: string | null }

function nomeCampoOcupacao(nome: string) {
  return `Taxa de ocupação · ${nome}`
}

function rotuloCampoHistorico(campo: string) {
  const rotulos: Record<string, string> = {
    preferenciaBoletim: 'Preferência do boletim',
    preferenciaBoletimOutro: 'Outra preferência do boletim',
    emailConfirmacao: 'E-mail de confirmação',
  }
  return rotulos[campo] ?? campo
}

function mapearHistorico(registros: HistoricoApi[]): RegistroHistorico[] {
  return registros.map((registro) => {
    const tipoCampo = registro.campo === 'taxaOcupacao' ? 'percentual' : registro.campo === 'preferenciaBoletim' ? 'boletim' : 'texto'
    const formatar = (valor: string | null) => {
      if (valor === null) return tipoCampo === 'percentual' ? 'Excluído' : 'Não informado'
      if (tipoCampo === 'percentual') {
        const numero = Number(valor.replace(',', '.'))
        return Number.isNaN(numero) ? valor : `${numero.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`
      }
      if (tipoCampo === 'boletim') return formatarValor({ tipo: 'boletim', valor, excluido: false })
      return valor
    }

    return {
      id: registro.id,
      quando: new Date(registro.alteradoEm).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }),
      usuario: registro.administrador?.nome ?? (registro.autor === 'ESTABELECIMENTO' ? 'Estabelecimento' : 'Administrador'),
      papel: registro.autor === 'ESTABELECIMENTO' ? 'Estabelecimento' : 'Coordenação',
      respostaId: registro.respostaId,
      estabelecimento: registro.estabelecimento.nomeFantasia,
      campo: registro.campo === 'taxaOcupacao' && registro.periodo?.nome
        ? nomeCampoOcupacao(registro.periodo.nome)
        : rotuloCampoHistorico(registro.campo),
      valorAnterior: formatar(registro.valorAnterior),
      valorNovo: formatar(registro.valorNovo),
      acao: registro.acao === 'CAMPO_EXCLUIDO'
        ? 'Campo excluído'
        : registro.acao === 'RETIFICACAO_ESTABELECIMENTO'
          ? 'Retificação pelo estabelecimento'
          : 'Correção do administrador',
    }
  })
}

function mapearResposta(resposta: RespostaApi, historico: HistoricoApi[]): RespostaAuditoria {
  const camposOcupacao: CampoAuditoria[] = resposta.ocupacoes.map((ocupacao) => {
    const restauracao = historico.find(
      (item) =>
        item.respostaId === resposta.id &&
        item.campo === 'taxaOcupacao' &&
        item.periodo?.id === ocupacao.periodoId &&
        item.valorNovo === null &&
        item.valorAnterior !== null,
    )
    return {
      id: `ocupacao-${ocupacao.periodoId}`,
      periodoId: ocupacao.periodoId,
      rotulo: nomeCampoOcupacao(ocupacao.periodo),
      tipo: 'percentual',
      valor: ocupacao.taxaOcupacao === null ? null : String(ocupacao.taxaOcupacao),
      excluido: ocupacao.taxaOcupacao === null,
      valorRestauracao: restauracao?.valorAnterior ?? null,
    }
  })
  const campos: CampoAuditoria[] = [
    ...camposOcupacao,
    { id: 'preferenciaBoletim', rotulo: 'Preferência do boletim', tipo: 'boletim', valor: resposta.preferenciaBoletim, excluido: false },
    {
      id: 'preferenciaBoletimOutro',
      rotulo: 'Outra preferência do boletim',
      tipo: 'texto',
      valor: resposta.preferenciaBoletimOutro,
      excluido: false,
    },
    { id: 'emailConfirmacao', rotulo: 'E-mail de confirmação', tipo: 'email', valor: resposta.emailConfirmacao, excluido: false },
  ]

  return {
    id: resposta.id,
    estabelecimento: resposta.estabelecimento.nomeFantasia,
    pesquisa: resposta.pesquisa.tipo,
    campos,
  }
}

async function buscarPaginas<T>(caminho: string, chave: 'respostas' | 'historico', token: string) {
  const resultados: T[] = []
  let total = Number.POSITIVE_INFINITY
  let pagina = 1

  while (resultados.length < total) {
    const separador = caminho.includes('?') ? '&' : '?'
    const dados = await api<ListaApi<T>>(`${caminho}${separador}pagina=${pagina}&limite=200`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    const itens = dados[chave] ?? []
    if (itens.length === 0 && resultados.length < dados.total) {
      throw new Error('A resposta do sistema não trouxe todos os registros da auditoria.')
    }
    resultados.push(...itens)
    total = dados.total
    pagina += 1
  }

  return resultados
}

async function buscarDadosAuditoria(tipo: FiltroPesquisa, status: FiltroStatus, token: string) {
  const filtros = new URLSearchParams()
  if (tipo !== 'TODAS') filtros.set('tipo', tipo)
  if (status !== 'TODOS') filtros.set('status', status)
  const sufixo = filtros.size ? `?${filtros.toString()}` : ''
  const filtrosHistorico = tipo === 'TODAS' ? '' : `?tipo=${tipo}`

  const [respostas, registros] = await Promise.all([
    buscarPaginas<RespostaApi>(`/api/respostas${sufixo}`, 'respostas', token),
    buscarPaginas<HistoricoApi>(`/api/respostas/historico${filtrosHistorico}`, 'historico', token),
  ])
  return {
    respostas: respostas.map((resposta) => mapearResposta(resposta, registros)),
    historico: mapearHistorico(registros),
  }
}

function clonar(respostas: RespostaAuditoria[]) {
  return respostas.map((resposta) => ({ ...resposta, campos: resposta.campos.map((campo) => ({ ...campo })) }))
}

function visiveis(lista: RespostaAuditoria[], pesquisa: FiltroPesquisa, status: FiltroStatus) {
  return lista.filter((resposta) => {
    if (pesquisa !== 'TODAS' && resposta.pesquisa !== pesquisa) return false
    const temExcluido = resposta.campos.some((campo) => campo.excluido)
    if (status === 'COMPLETA' && temExcluido) return false
    if (status === 'EXCLUIDO' && !temExcluido) return false
    return true
  })
}

function houveMudanca(antes: RespostaAuditoria, depois: RespostaAuditoria) {
  return antes.campos.some((campo, indice) => {
    const atual = depois.campos[indice]
    return campo.valor !== atual.valor || campo.excluido !== atual.excluido
  })
}

export default function Auditoria() {
  const [salvas, setSalvas] = useState<RespostaAuditoria[]>([])
  const [rascunhos, setRascunhos] = useState<RespostaAuditoria[]>([])
  const [selecionadaId, setSelecionadaId] = useState('')
  const [historico, setHistorico] = useState<RegistroHistorico[]>([])
  const [pesquisaPendente, setPesquisaPendente] = useState<FiltroPesquisa>('TODAS')
  const [statusPendente, setStatusPendente] = useState<FiltroStatus>('TODOS')
  const [pesquisaFiltro, setPesquisaFiltro] = useState<FiltroPesquisa>('TODAS')
  const [statusFiltro, setStatusFiltro] = useState<FiltroStatus>('TODOS')
  const [editandoId, setEditandoId] = useState<string | null>(null)
  const [erros, setErros] = useState<Record<string, string>>({})
  const [mensagem, setMensagem] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erroCarregamento, setErroCarregamento] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  const lista = useMemo(() => visiveis(salvas, pesquisaFiltro, statusFiltro), [salvas, pesquisaFiltro, statusFiltro])
  const salva = salvas.find((resposta) => resposta.id === selecionadaId) ?? null
  const rascunho = rascunhos.find((resposta) => resposta.id === selecionadaId) ?? null
  const sujo = salva && rascunho ? houveMudanca(salva, rascunho) : false

  useEffect(() => {
    let ativo = true
    const token = lerSessao()?.token
    if (!token) {
      setErroCarregamento('Sessão não encontrada. Faça login novamente.')
      setCarregando(false)
      return
    }

    setCarregando(true)
    setErroCarregamento(null)
    buscarDadosAuditoria(pesquisaFiltro, statusFiltro, token)
      .then((dados) => {
        if (!ativo) return
        setSalvas(dados.respostas)
        setRascunhos(clonar(dados.respostas))
        setHistorico(dados.historico)
        setSelecionadaId((atual) => dados.respostas.some((resposta) => resposta.id === atual) ? atual : dados.respostas[0]?.id ?? '')
      })
      .catch((erro: unknown) => {
        if (ativo) setErroCarregamento(erro instanceof Error ? erro.message : 'Não foi possível carregar os dados da auditoria.')
      })
      .finally(() => {
        if (ativo) setCarregando(false)
      })

    return () => {
      ativo = false
    }
  }, [pesquisaFiltro, statusFiltro])

  function selecionar(id: string) {
    setSelecionadaId(id)
    setEditandoId(null)
    setErros({})
    setMensagem(null)
  }

  function aplicarFiltros() {
    setPesquisaFiltro(pesquisaPendente)
    setStatusFiltro(statusPendente)
    setMensagem(null)
  }

  function atualizarCampo(campoId: string, parcial: Partial<CampoAuditoria>) {
    setRascunhos((atual) =>
      atual.map((resposta) => {
        if (resposta.id !== selecionadaId) return resposta
        return {
          ...resposta,
          campos: resposta.campos.map((campo) => (campo.id === campoId ? { ...campo, ...parcial } : campo)),
        }
      }),
    )
    setErros((atual) => {
      const proximo = { ...atual }
      delete proximo[campoId]
      return proximo
    })
    setMensagem(null)
  }

  function cancelar() {
    if (!salva) return
    setRascunhos((atual) => atual.map((resposta) => (resposta.id === salva.id ? clonar([salva])[0] : resposta)))
    setEditandoId(null)
    setErros({})
    setMensagem(null)
  }

  async function salvar() {
    if (!salva || !rascunho) return
    const encontrados: Record<string, string> = {}
    rascunho.campos.forEach((campo) => {
      const erro = validarCampo(campo)
      if (erro) encontrados[campo.id] = erro
    })
    const preferencia = rascunho.campos.find((campo) => campo.id === 'preferenciaBoletim')?.valor
    const email = rascunho.campos.find((campo) => campo.id === 'emailConfirmacao')?.valor
    const outraPreferencia = rascunho.campos.find((campo) => campo.id === 'preferenciaBoletimOutro')?.valor
    if (preferencia === 'EMAIL' && !email?.trim()) encontrados.emailConfirmacao = 'Informe o e-mail para manter a preferência E-mail'
    if (preferencia === 'OUTRO' && !outraPreferencia?.trim()) {
      encontrados.preferenciaBoletimOutro = 'Informe como prefere receber o boletim'
    }
    setErros(encontrados)
    if (Object.keys(encontrados).length > 0 || !sujo) return

    const token = lerSessao()?.token
    if (!token) {
      setMensagem('Sessão não encontrada. Faça login novamente.')
      return
    }
    const correcoes: CorrecaoApi[] = []
    for (const campo of rascunho.campos) {
      const anterior = salva.campos.find((item) => item.id === campo.id)
      if (!anterior || (anterior.valor === campo.valor && anterior.excluido === campo.excluido)) continue
      if (campo.tipo === 'percentual') {
        if (!campo.periodoId) continue
        correcoes.push({
          campo: 'taxaOcupacao',
          periodoId: campo.periodoId,
          valor: campo.excluido ? null : Number(campo.valor?.replace(',', '.')),
        })
        continue
      }
      if (campo.id === 'preferenciaBoletim') {
        if (campo.valor === 'NAO_QUERO' || campo.valor === 'WHATSAPP' || campo.valor === 'EMAIL' || campo.valor === 'OUTRO') {
          correcoes.push({ campo: 'preferenciaBoletim', valor: campo.valor })
        }
      } else if (campo.id === 'preferenciaBoletimOutro') {
        correcoes.push({ campo: 'preferenciaBoletimOutro', valor: campo.valor })
      } else {
        correcoes.push({ campo: 'emailConfirmacao', valor: campo.valor })
      }
    }
    correcoes.sort((a, b) => {
      const novaPreferencia = rascunho.campos.find((campo) => campo.id === 'preferenciaBoletim')?.valor
      const prioridade = (correcao: CorrecaoApi) => {
        if (novaPreferencia === 'EMAIL') return correcao.campo === 'emailConfirmacao' ? 0 : correcao.campo === 'preferenciaBoletim' ? 1 : 0.5
        return correcao.campo === 'preferenciaBoletim' ? 0 : correcao.campo === 'emailConfirmacao' ? 1 : 0.5
      }
      return prioridade(a) - prioridade(b)
    })

    const avisos: string[] = []
    setSalvando(true)
    setMensagem(null)
    try {
      for (const correcao of correcoes) {
        const resultado = await api<{ aviso?: string | null }>(`/api/respostas/${rascunho.id}`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${token}` },
          body: JSON.stringify(correcao),
        })
        if (resultado.aviso) avisos.push(resultado.aviso)
      }
      const dados = await buscarDadosAuditoria(pesquisaFiltro, statusFiltro, token)
      setSalvas(dados.respostas)
      setRascunhos(clonar(dados.respostas))
      setHistorico(dados.historico)
      setEditandoId(null)
      setMensagem(avisos.length ? avisos.join(' ') : 'Alterações salvas. O histórico foi atualizado.')
    } catch (erro) {
      const mensagemErro = erro instanceof Error ? erro.message : 'Não foi possível salvar as alterações.'
      try {
        const dados = await buscarDadosAuditoria(pesquisaFiltro, statusFiltro, token)
        setSalvas(dados.respostas)
        setRascunhos(clonar(dados.respostas))
        setHistorico(dados.historico)
      } catch {
        setErroCarregamento('Não foi possível atualizar os dados após a falha ao salvar.')
      }
      setMensagem(`Não foi possível salvar todas as alterações: ${mensagemErro}`)
    } finally {
      setSalvando(false)
    }
  }

  return (
    <section className="auditoria">
      <div className="auditoria-topo">
        <h1>Auditoria de Registros</h1>
        <form
          className="auditoria-filtros"
          onSubmit={(evento) => {
            evento.preventDefault()
            aplicarFiltros()
          }}
        >
          <select
            aria-label="Pesquisa"
            value={pesquisaPendente}
            onChange={(evento) => setPesquisaPendente(evento.target.value as FiltroPesquisa)}
          >
            <option value="TODAS">Pesquisa (Todas)</option>
            <option value="CONSOLIDADA">Consolidado</option>
            <option value="EXPECTATIVA">Expectativa</option>
          </select>
          <select
            aria-label="Status"
            value={statusPendente}
            onChange={(evento) => setStatusPendente(evento.target.value as FiltroStatus)}
          >
            <option value="TODOS">Status (Todos)</option>
            <option value="COMPLETA">Completa</option>
            <option value="EXCLUIDO">Com campo excluído</option>
          </select>
          <button type="submit" className="auditoria-filtrar">
            <IconeFiltro />
            Filtrar
          </button>
        </form>
      </div>

      {erroCarregamento && <p className="editor-erro" role="alert">{erroCarregamento}</p>}

      <div className="auditoria-grade">
        <article className="cartao">
          <header className="cartao-topo">
            <h2>Respostas recebidas</h2>
            <span>
              {lista.length} {lista.length === 1 ? 'registro listado' : 'registros listados'}
            </span>
          </header>
          <div className="tabela-rolagem">
            <table className="tabela">
              <thead>
                <tr>
                  <th>Id</th>
                  <th>Estabelecimento</th>
                  <th>Pesquisa</th>
                  <th>Ocupação</th>
                  <th>Ação</th>
                </tr>
              </thead>
              <tbody>
                {carregando ? (
                  <tr>
                    <td colSpan={5} className="tabela-vazia">Carregando respostas...</td>
                  </tr>
                ) : lista.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="tabela-vazia">
                      Nenhuma resposta com esses filtros.
                    </td>
                  </tr>
                ) : (
                  lista.map((resposta) => {
                    const ativa = resposta.id === selecionadaId
                    return (
                      <tr key={resposta.id} className={ativa ? 'linha-ativa' : undefined} onClick={() => selecionar(resposta.id)}>
                        <td className="id">#{resposta.id}</td>
                        <td>{resposta.estabelecimento}</td>
                        <td>{rotuloPesquisa(resposta.pesquisa)}</td>
                        <td className="ocupacao">{ocupacaoResumo(resposta)}</td>
                        <td className="acao">
                          {ativa ? (
                            <span className="acao-selecionado">Selecionado</span>
                          ) : (
                            <button type="button" className="acao-ver" onClick={() => selecionar(resposta.id)}>
                              Ver campos
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </article>

        <article className="cartao editor" aria-live="polite">
          {rascunho ? (
            <>
              <header className="cartao-topo editor-topo">
                <div>
                  <h2>Edição de Campos • Registro #{rascunho.id}</h2>
                  <p>
                    {rascunho.estabelecimento} • {rotuloPesquisa(rascunho.pesquisa)}
                  </p>
                </div>
              </header>
              <p className="editor-ajuda">Edite ou exclua campos específicos sem invalidar a resposta inteira.</p>
              <div className="editor-campos">
                {rascunho.campos.map((campo) => (
                  <CampoLinha
                    key={campo.id}
                    campo={campo}
                    editando={editandoId === campo.id}
                    erro={erros[campo.id]}
                    onEditar={() => setEditandoId(campo.id)}
                    onMudar={(valor) => atualizarCampo(campo.id, { valor })}
                    onExcluir={() => {
                      atualizarCampo(campo.id, { excluido: true })
                      setEditandoId(null)
                    }}
                    onRestaurar={() => atualizarCampo(campo.id, { excluido: false, valor: campo.valorRestauracao ?? '' })}
                    onConcluir={() => setEditandoId(null)}
                  />
                ))}
              </div>
              {mensagem && (
                <p className={`editor-mensagem${
                  mensagem.startsWith('Não foi') || mensagem.startsWith('Sessão')
                    ? ' editor-mensagem-erro'
                    : mensagem.startsWith('Correção salva')
                      ? ' editor-mensagem-aviso'
                      : ''
                }`}>
                  {mensagem}
                </p>
              )}
              <div className="editor-acoes">
                <button type="button" className="botao-cancelar" onClick={cancelar}>
                  Cancelar
                </button>
                <button type="button" className="botao-salvar" onClick={() => void salvar()} disabled={salvando || !sujo}>
                  Salvar Alterações
                </button>
              </div>
            </>
          ) : (
            <p className="editor-vazio">{carregando ? 'Carregando resposta...' : 'Selecione uma resposta para corrigir um campo.'}</p>
          )}
        </article>
      </div>

      <article className="cartao historico">
        <header className="cartao-topo">
          <div className="historico-titulo">
            <IconeRelogio />
            <div>
              <h2>Histórico de Alterações</h2>
              <p>Quem alterou, quando e o valor anterior de cada campo.</p>
            </div>
          </div>
          <span>
            {historico.length} {historico.length === 1 ? 'registro recente' : 'registros recentes'}
          </span>
        </header>
        <div className="tabela-rolagem">
          <table className="tabela historico-tabela">
            <thead>
              <tr>
                <th>Data / hora</th>
                <th>Usuário / responsável</th>
                <th>Registro / estabelecimento</th>
                <th>Campo modificado</th>
                <th>Valor anterior</th>
                <th>Novo valor</th>
                <th>Ação</th>
              </tr>
            </thead>
            <tbody>
              {historico.length === 0 ? (
                <tr>
                  <td colSpan={7} className="tabela-vazia">{carregando ? 'Carregando histórico...' : 'Nenhuma alteração registrada.'}</td>
                </tr>
              ) : historico.map((registro) => (
                <tr key={registro.id}>
                  <td>{registro.quando}</td>
                  <td>
                    <strong>{registro.usuario}</strong>
                    <small>{registro.papel}</small>
                  </td>
                  <td>
                    {registro.estabelecimento} <span className="id">(#{registro.respostaId})</span>
                  </td>
                  <td>{registro.campo}</td>
                  <td className="valor-anterior">{registro.valorAnterior}</td>
                  <td className="valor-novo">{registro.valorNovo}</td>
                  <td>
                    <span className="acao-pill">{registro.acao}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>
    </section>
  )
}

type CampoLinhaProps = {
  campo: CampoAuditoria
  editando: boolean
  erro?: string
  onEditar: () => void
  onMudar: (valor: string) => void
  onExcluir: () => void
  onRestaurar: () => void
  onConcluir: () => void
}

function CampoLinha({ campo, editando, erro, onEditar, onMudar, onExcluir, onRestaurar, onConcluir }: CampoLinhaProps) {
  return (
    <div className={campo.excluido ? 'campo excluido' : 'campo'}>
      <div className="campo-info">
        <span className="campo-rotulo">{campo.rotulo}</span>
        {campo.excluido ? (
          <strong className="campo-anulado">[Campo anulado / excluído]</strong>
        ) : editando ? (
          <EditorCampo campo={campo} onMudar={onMudar} onConcluir={onConcluir} />
        ) : (
          <strong className={campo.valor ? undefined : 'campo-vazio'}>{formatarValor({ ...campo, excluido: false })}</strong>
        )}
        {erro && (
          <p className="campo-erro" role="alert">
            {erro}
          </p>
        )}
      </div>
      <div className="campo-acoes">
        {campo.excluido ? (
          <button type="button" className="campo-restaurar" onClick={onRestaurar}>
            <IconeRestaurar />
            Restaurar campo
          </button>
        ) : (
          <>
            {!editando && (
              <button type="button" className="campo-editar" onClick={onEditar}>
                Editar
              </button>
            )}
            {campo.tipo === 'percentual' && (
              <button type="button" className="campo-excluir" onClick={onExcluir}>
                Excluir campo
              </button>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function EditorCampo({
  campo,
  onMudar,
  onConcluir,
}: {
  campo: CampoAuditoria
  onMudar: (valor: string) => void
  onConcluir: () => void
}) {
  if (campo.tipo === 'boletim') {
    return (
      <select
        aria-label={campo.rotulo}
        value={campo.valor ?? 'EMAIL'}
        autoFocus
        onChange={(evento) => onMudar(evento.target.value)}
        onBlur={onConcluir}
      >
        {BOLETINS.map((opcao) => (
          <option key={opcao.valor} value={opcao.valor}>
            {opcao.rotulo}
          </option>
        ))}
      </select>
    )
  }

  return (
    <input
      aria-label={campo.rotulo}
      className={campo.tipo === 'email' ? 'email' : undefined}
      inputMode={campo.tipo === 'percentual' ? 'decimal' : campo.tipo === 'email' ? 'email' : 'text'}
      value={campo.valor ?? ''}
      autoFocus
      onChange={(evento) => onMudar(evento.target.value)}
      onBlur={onConcluir}
      onKeyDown={(evento) => {
        if (evento.key === 'Enter') onConcluir()
      }}
    />
  )
}

function IconeFiltro() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M4 5h16l-6 7.2V19l-4-2v-4.8L4 5z" strokeLinejoin="round" />
    </svg>
  )
}

function IconeRelogio() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v4.5l3 1.5" strokeLinecap="round" />
    </svg>
  )
}

function IconeRestaurar() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M4 12a8 8 0 1 0 2.3-5.6" strokeLinecap="round" />
      <path d="M4 4v5h5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
