import { useCallback, useEffect, useState } from 'react'
import { apiAdmin, ErroApi } from '../lib/api'
import {
  apresentarHistorico,
  camposVisiveis,
  deApi,
  formatarValor,
  houveMudanca,
  montarCorrecoes,
  ocupacaoResumo,
  rotuloPesquisa,
  validarCampo,
  type CampoAuditoria,
  type HistoricoApi,
  type RespostaApi,
  type RespostaListaApi,
  type RespostaAuditoria,
} from '../lib/auditoria'
import { formatarDataHora } from '../lib/formatos'
import type { TipoPesquisa } from '../lib/pesquisas'
import './Auditoria.css'

type FiltroPesquisa = 'TODAS' | TipoPesquisa
type FiltroStatus = 'TODOS' | 'COMPLETA' | 'EXCLUIDO'
type Historico = ReturnType<typeof apresentarHistorico>

const BOLETINS = [
  { valor: 'NAO_QUERO', rotulo: 'Não quero receber' },
  { valor: 'WHATSAPP', rotulo: 'WhatsApp' },
  { valor: 'EMAIL', rotulo: 'E-mail' },
  { valor: 'OUTRO', rotulo: 'Outro' },
]

const LIMITE = 200

function clonar(resposta: RespostaAuditoria): RespostaAuditoria {
  return { ...resposta, campos: resposta.campos.map((campo) => ({ ...campo })) }
}

function mensagemDeErro(falha: unknown, padrao: string) {
  return falha instanceof Error ? falha.message : padrao
}

export default function Auditoria() {
  const [salvas, setSalvas] = useState<RespostaAuditoria[]>([])
  const [totalRespostas, setTotalRespostas] = useState(0)
  const [rascunho, setRascunho] = useState<RespostaAuditoria | null>(null)
  const [selecionadaId, setSelecionadaId] = useState('')
  const [historico, setHistorico] = useState<Historico[]>([])
  const [totalHistorico, setTotalHistorico] = useState(0)
  const [pesquisaPendente, setPesquisaPendente] = useState<FiltroPesquisa>('TODAS')
  const [statusPendente, setStatusPendente] = useState<FiltroStatus>('TODOS')
  const [filtro, setFiltro] = useState<{ pesquisa: FiltroPesquisa; status: FiltroStatus }>({ pesquisa: 'TODAS', status: 'TODOS' })
  const [editandoId, setEditandoId] = useState<string | null>(null)
  const [erros, setErros] = useState<Record<string, string>>({})
  const [mensagem, setMensagem] = useState<{ texto: string; erro: boolean } | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erroCarga, setErroCarga] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  const salva = salvas.find((resposta) => resposta.id === selecionadaId) ?? null
  const sujo = salva && rascunho ? houveMudanca(salva, rascunho) : false

  const carregarHistorico = useCallback(async () => {
    const dados = await apiAdmin<{ total: number; historico: HistoricoApi[] }>(`/api/respostas/historico?limite=${LIMITE}`)
    setHistorico(dados.historico.map(apresentarHistorico))
    setTotalHistorico(dados.total)
  }, [])

  const carregarRespostas = useCallback(async (atual: { pesquisa: FiltroPesquisa; status: FiltroStatus }, manterId?: string) => {
    const parametros = new URLSearchParams({ limite: String(LIMITE), tipo: atual.pesquisa, status: atual.status })
    const dados = await apiAdmin<{ total: number; respostas: RespostaListaApi[] }>(`/api/respostas?${parametros}`)
    const lista = dados.respostas.map((resposta) => deApi(resposta, resposta.pesquisa))
    setSalvas(lista)
    setTotalRespostas(dados.total)
    const proxima = lista.find((resposta) => resposta.id === manterId) ?? lista[0] ?? null
    setSelecionadaId(proxima?.id ?? '')
    setRascunho(proxima ? clonar(proxima) : null)
  }, [])

  useEffect(() => {
    Promise.all([carregarRespostas({ pesquisa: 'TODAS', status: 'TODOS' }), carregarHistorico()])
      .catch((falha: unknown) => setErroCarga(mensagemDeErro(falha, 'Não foi possível carregar as respostas.')))
      .finally(() => setCarregando(false))
  }, [carregarRespostas, carregarHistorico])

  function selecionar(id: string) {
    const resposta = salvas.find((item) => item.id === id) ?? null
    setSelecionadaId(id)
    setRascunho(resposta ? clonar(resposta) : null)
    setEditandoId(null)
    setErros({})
    setMensagem(null)
  }

  async function aplicarFiltros() {
    const proximo = { pesquisa: pesquisaPendente, status: statusPendente }
    setFiltro(proximo)
    setCarregando(true)
    setErroCarga(null)
    setEditandoId(null)
    setErros({})
    setMensagem(null)
    try {
      await carregarRespostas(proximo, selecionadaId)
    } catch (falha) {
      setErroCarga(mensagemDeErro(falha, 'Não foi possível carregar as respostas.'))
    } finally {
      setCarregando(false)
    }
  }

  function atualizarCampo(campoId: string, parcial: Partial<CampoAuditoria>) {
    setRascunho((atual) =>
      atual ? { ...atual, campos: atual.campos.map((campo) => (campo.id === campoId ? { ...campo, ...parcial } : campo)) } : atual,
    )
    setErros((atual) => {
      const proximo = { ...atual }
      delete proximo[campoId]
      return proximo
    })
    setMensagem(null)
  }

  function restaurar(campo: CampoAuditoria) {
    const original = salva?.campos.find((item) => item.id === campo.id)
    atualizarCampo(campo.id, { excluido: false, valor: original && !original.excluido ? original.valor : '' })
    if (!original || original.excluido) setEditandoId(campo.id)
  }

  function cancelar() {
    if (!salva) return
    setRascunho(clonar(salva))
    setEditandoId(null)
    setErros({})
    setMensagem(null)
  }

  // UC08: cada campo alterado vira uma correção; o backend grava o histórico e recalcula os indicadores.
  async function salvar() {
    if (!salva || !rascunho) return
    const encontrados: Record<string, string> = {}
    camposVisiveis(rascunho).forEach((campo) => {
      const erro = validarCampo(campo, rascunho)
      if (erro) encontrados[campo.id] = erro
    })
    setErros(encontrados)
    if (Object.keys(encontrados).length > 0 || !sujo) return

    setSalvando(true)
    setMensagem(null)
    const avisos: string[] = []
    let falhou: string | null = null
    for (const correcao of montarCorrecoes(salva, rascunho)) {
      try {
        const resultado = await apiAdmin<{ aviso: string | null }>(`/api/respostas/${salva.id}`, {
          method: 'PATCH',
          body: JSON.stringify(correcao),
        })
        if (resultado.aviso) avisos.push(resultado.aviso)
      } catch (falha) {
        falhou = falha instanceof ErroApi ? falha.message : 'Não foi possível salvar a correção.'
        break
      }
    }

    try {
      const respostaAtual = deApi(await apiAdmin<RespostaApi>(`/api/respostas/${salva.id}`), salva.pesquisa)
      setSalvas((atual) => atual.map((resposta) => (resposta.id === respostaAtual.id ? respostaAtual : resposta)))
      setRascunho(falhou ? rascunho : clonar(respostaAtual))
      await carregarHistorico()
    } catch {
      // mantém a tela como está; a mensagem abaixo avisa o que aconteceu
    }

    setSalvando(false)
    setEditandoId(null)
    if (falhou) {
      setMensagem({ texto: falhou, erro: true })
    } else {
      const base = 'Alterações salvas. O histórico registrou quem alterou, quando e o valor anterior.'
      setMensagem({ texto: avisos.length ? `${base} ${avisos.join(' ')}` : base, erro: Boolean(avisos.length) })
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
            void aplicarFiltros()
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

      {erroCarga && (
        <p className="auditoria-erro" role="alert">
          {erroCarga}
        </p>
      )}

      <div className="auditoria-grade">
        <article className="cartao">
          <header className="cartao-topo">
            <h2>Respostas recebidas</h2>
            <span>
              {totalRespostas} {totalRespostas === 1 ? 'registro listado' : 'registros listados'}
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
                    <td colSpan={5} className="tabela-vazia">
                      Carregando...
                    </td>
                  </tr>
                ) : salvas.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="tabela-vazia">
                      {filtro.pesquisa === 'TODAS' && filtro.status === 'TODOS'
                        ? 'Nenhuma resposta recebida ainda.'
                        : 'Nenhuma resposta com esses filtros.'}
                    </td>
                  </tr>
                ) : (
                  salvas.map((resposta) => {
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
                {camposVisiveis(rascunho).map((campo) => (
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
                    onRestaurar={() => restaurar(campo)}
                    onConcluir={() => setEditandoId(null)}
                  />
                ))}
              </div>
              {mensagem && (
                <p className={mensagem.erro ? 'editor-mensagem erro' : 'editor-mensagem'} role={mensagem.erro ? 'alert' : 'status'}>
                  {mensagem.texto}
                </p>
              )}
              <div className="editor-acoes">
                <button type="button" className="botao-cancelar" onClick={cancelar} disabled={salvando || !sujo}>
                  Cancelar
                </button>
                <button type="button" className="botao-salvar" onClick={() => void salvar()} disabled={salvando || !sujo}>
                  {salvando ? 'Salvando...' : 'Salvar Alterações'}
                </button>
              </div>
            </>
          ) : (
            <p className="editor-vazio">{carregando ? 'Carregando...' : 'Selecione uma resposta para corrigir um campo.'}</p>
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
            {totalHistorico} {totalHistorico === 1 ? 'alteração registrada' : 'alterações registradas'}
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
              {historico.length === 0 && (
                <tr>
                  <td colSpan={7} className="tabela-vazia">
                    Nenhuma alteração registrada.
                  </td>
                </tr>
              )}
              {historico.map((registro) => (
                <tr key={registro.id}>
                  <td>{formatarDataHora(registro.alteradoEm)}</td>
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
        value={campo.valor ?? 'NAO_QUERO'}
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
      maxLength={campo.tipo === 'boletimOutro' ? 200 : undefined}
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
