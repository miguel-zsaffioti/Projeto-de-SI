import { useCallback, useEffect, useMemo, useState } from 'react'
import { apiAdmin, ErroApi } from '../lib/api'
import { baixarCsv, formatarDataHora, montarCsv, nomeDeArquivo, percentual } from '../lib/formatos'
import { listarPesquisas, nomeDaPesquisa, type PesquisaResumo } from '../lib/pesquisas'
import './Respostas.css'

type StatusConvite = 'PENDENTE' | 'ENVIADO' | 'RESPONDIDO'
type Canal = 'EMAIL' | 'WHATSAPP'

type Respondente = {
  id: string
  estabelecimento: { id: string; codigoInterno: string; nomeFantasia: string; tipoHospedagem: string }
  status: StatusConvite
  respostaId: string | null
  respondidoEm: string | null
  ultimoEnvioEm: string | null
  falhaNoEmail: boolean
  contatos: { canal: Canal; valor: string; principal: boolean }[]
}

type PainelRespondentes = {
  pesquisa: { id: string; codigo: string; titulo: string | null; aceitaRespostas: boolean }
  resumo: { total: number; respondentes: number; pendentes: number; enviados: number; naoEnviados: number; comFalhaNoEmail: number }
  respondentes: Respondente[]
}

type ResultadoReenvio = {
  conviteId: string
  estabelecimento: string
  status: 'ENVIADO' | 'PREPARADO' | 'FALHOU' | 'SEM_CONTATO' | 'JA_RESPONDEU' | 'LINK_INDISPONIVEL'
  mensagem: string
  linkWhatsApp: string | null
  sugestaoCanal: Canal | null
}

type RespostaReenvio = {
  resumo: { total: number; enviados: number; preparados: number; falhas: number; semContato: number }
  resultados: ResultadoReenvio[]
}

const TAMANHO_PAGINA = 6

const ROTULO_STATUS: Record<StatusConvite, string> = {
  RESPONDIDO: 'Respondido',
  ENVIADO: 'Link enviado',
  PENDENTE: 'Pendente',
}

function ordenar(lista: Respondente[]) {
  return [...lista].sort((a, b) => {
    const respondidoA = a.status === 'RESPONDIDO'
    const respondidoB = b.status === 'RESPONDIDO'
    if (respondidoA !== respondidoB) return respondidoA ? -1 : 1
    if (a.respondidoEm && b.respondidoEm) return b.respondidoEm.localeCompare(a.respondidoEm)
    return a.estabelecimento.nomeFantasia.localeCompare(b.estabelecimento.nomeFantasia, 'pt-BR')
  })
}

function resumirReenvio({ resumo }: RespostaReenvio, canal: Canal) {
  const partes: string[] = []
  if (canal === 'EMAIL' && resumo.enviados) partes.push(`${resumo.enviados} e-mail(s) enviado(s)`)
  if (canal === 'WHATSAPP' && resumo.preparados) partes.push(`${resumo.preparados} mensagem(ns) de WhatsApp pronta(s) para envio`)
  if (resumo.falhas) partes.push(`${resumo.falhas} falha(s)`)
  if (resumo.semContato) partes.push(`${resumo.semContato} sem contato no canal`)
  return partes.length ? `${partes.join(', ')}.` : 'Nenhum link foi reenviado.'
}

export default function Respostas() {
  const [pesquisas, setPesquisas] = useState<PesquisaResumo[]>([])
  const [pesquisaId, setPesquisaId] = useState('')
  const [painel, setPainel] = useState<PainelRespondentes | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [busca, setBusca] = useState('')
  const [pagina, setPagina] = useState(1)
  const [canal, setCanal] = useState<Canal>('EMAIL')
  const [reenviando, setReenviando] = useState<string | null>(null)
  const [reenvio, setReenvio] = useState<{ texto: string; erro: boolean; itens: ResultadoReenvio[] } | null>(null)

  useEffect(() => {
    listarPesquisas()
      .then((lista) => {
        setPesquisas(lista)
        setPesquisaId(lista[0]?.id ?? '')
        if (!lista.length) setCarregando(false)
      })
      .catch((falha: unknown) => {
        setErro(falha instanceof Error ? falha.message : 'Não foi possível carregar as pesquisas.')
        setCarregando(false)
      })
  }, [])

  const carregarPainel = useCallback(async (id: string) => {
    if (!id) return
    setCarregando(true)
    setErro(null)
    try {
      setPainel(await apiAdmin<PainelRespondentes>(`/api/pesquisas/${id}/respondentes`))
    } catch (falha) {
      setPainel(null)
      setErro(falha instanceof Error ? falha.message : 'Não foi possível carregar os respondentes.')
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => {
    void carregarPainel(pesquisaId)
  }, [pesquisaId, carregarPainel])

  const pesquisa = pesquisas.find((item) => item.id === pesquisaId) ?? null
  const filtrados = useMemo(() => {
    const termo = busca.trim().toLocaleLowerCase('pt-BR')
    return ordenar(painel?.respondentes ?? []).filter((item) =>
      item.estabelecimento.nomeFantasia.toLocaleLowerCase('pt-BR').includes(termo),
    )
  }, [painel, busca])

  const total = painel?.resumo.total ?? 0
  const responderam = painel?.resumo.respondentes ?? 0
  const pendentes = painel?.resumo.pendentes ?? 0
  const aceitaRespostas = painel?.pesquisa.aceitaRespostas ?? false
  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / TAMANHO_PAGINA))
  const paginaAtual = Math.min(pagina, totalPaginas)
  const inicio = (paginaAtual - 1) * TAMANHO_PAGINA
  const paginaItens = filtrados.slice(inicio, inicio + TAMANHO_PAGINA)

  function escolherPesquisa(id: string) {
    setPesquisaId(id)
    setPagina(1)
    setReenvio(null)
  }

  function buscar(valor: string) {
    setBusca(valor)
    setPagina(1)
  }

  function exportar() {
    if (!pesquisa) return
    const nome = nomeDaPesquisa(pesquisa)
    const linhas = filtrados.map((item) => [
      item.estabelecimento.nomeFantasia,
      nome,
      item.respondidoEm ? formatarDataHora(item.respondidoEm) : '',
      ROTULO_STATUS[item.status],
    ])
    baixarCsv(
      montarCsv([['Estabelecimento', 'Pesquisa', 'Data e hora da resposta', 'Status'], ...linhas]),
      `respostas-${nomeDeArquivo(pesquisa.codigo)}.csv`,
    )
  }

  // UC07: reenvia o mesmo link único (o servidor refaz o link) pelo canal escolhido.
  async function reenviar(conviteId?: string) {
    if (!pesquisaId) return
    setReenviando(conviteId ?? 'TODOS')
    setReenvio(null)
    try {
      const resposta = await apiAdmin<RespostaReenvio>(`/api/pesquisas/${pesquisaId}/respondentes/reenviar`, {
        method: 'POST',
        body: JSON.stringify(conviteId ? { canal, conviteIds: [conviteId] } : { canal, todosPendentes: true }),
      })
      const itens = resposta.resultados.filter((item) => item.status !== 'ENVIADO' && item.status !== 'JA_RESPONDEU')
      setReenvio({ texto: resumirReenvio(resposta, canal), erro: resposta.resumo.falhas > 0, itens })
      await carregarPainel(pesquisaId)
    } catch (falha) {
      setReenvio({ texto: falha instanceof ErroApi ? falha.message : 'Não foi possível reenviar o link.', erro: true, itens: [] })
    } finally {
      setReenviando(null)
    }
  }

  return (
    <section className="respostas">
      <header className="respostas-topo">
        <div>
          <h1>Respostas dos Estabelecimentos</h1>
          <p>Controle direto de estabelecimentos que responderam ou estão pendentes na pesquisa selecionada.</p>
        </div>
        <button type="button" className="respostas-exportar" onClick={exportar} disabled={!painel}>
          <IconeBaixar />
          Exportar (.csv)
        </button>
      </header>

      <form className="respostas-filtros" onSubmit={(evento) => evento.preventDefault()}>
        <label>
          Pesquisa / ciclo
          <select
            aria-label="Pesquisa / ciclo"
            value={pesquisaId}
            onChange={(evento) => escolherPesquisa(evento.target.value)}
            disabled={!pesquisas.length}
          >
            {pesquisas.length === 0 && <option value="">Nenhuma pesquisa criada</option>}
            {pesquisas.map((item) => (
              <option key={item.id} value={item.id}>
                {nomeDaPesquisa(item)}
                {item.status === 'ENCERRADA' ? ' (encerrada)' : ''}
              </option>
            ))}
          </select>
        </label>
        <label>
          Buscar estabelecimento
          <span className="respostas-busca">
            <IconeBusca />
            <input
              type="search"
              placeholder="Filtrar por nome..."
              value={busca}
              onChange={(evento) => buscar(evento.target.value)}
            />
          </span>
        </label>
      </form>

      {erro && (
        <p className="respostas-aviso erro" role="alert">
          {erro}
        </p>
      )}

      <div className="respostas-metricas">
        <article>
          <span>Total de estabelecimentos</span>
          <strong>{total}</strong>
          <small>Base convocada para a coleta</small>
        </article>
        <article className="metrica-responderam">
          <span>Responderam</span>
          <strong>
            {responderam} ({percentual(responderam, total)}%)
          </strong>
          <small>Respostas concluídas e validadas</small>
        </article>
        <article className="metrica-pendentes">
          <span>Não responderam / pendentes</span>
          <strong>
            {pendentes} ({percentual(pendentes, total)}%)
          </strong>
          <small>
            {painel ? `${painel.resumo.enviados} com link enviado, ${painel.resumo.naoEnviados} sem envio` : 'Aguardando submissão do formulário'}
          </small>
        </article>
      </div>

      {painel && (
        <div className="respostas-reenvio">
          <div>
            <strong>Reenviar link aos pendentes</strong>
            <span>
              {aceitaRespostas
                ? 'O mesmo link único de cada estabelecimento é reenviado; quem já respondeu não recebe.'
                : 'A pesquisa está encerrada ou com o prazo vencido; não é possível reenviar o link.'}
            </span>
          </div>
          <select aria-label="Canal do reenvio" value={canal} onChange={(evento) => setCanal(evento.target.value as Canal)}>
            <option value="EMAIL">E-mail</option>
            <option value="WHATSAPP">WhatsApp</option>
          </select>
          <button
            type="button"
            onClick={() => void reenviar()}
            disabled={!aceitaRespostas || pendentes === 0 || reenviando !== null}
          >
            {reenviando === 'TODOS' ? 'Reenviando...' : `Reenviar a todos (${pendentes})`}
          </button>
        </div>
      )}

      {reenvio && (
        <div className={`respostas-aviso${reenvio.erro ? ' erro' : ''}`} role="status">
          <p>{reenvio.texto}</p>
          {reenvio.itens.length > 0 && (
            <ul>
              {reenvio.itens.map((item) => (
                <li key={item.conviteId}>
                  <strong>{item.estabelecimento}:</strong> {item.mensagem}{' '}
                  {item.linkWhatsApp && (
                    <a href={item.linkWhatsApp} target="_blank" rel="noreferrer">
                      Abrir no WhatsApp
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <article className="respostas-lista">
        <header>
          <h2>Relação de Respostas</h2>
          <span>
            Exibindo {paginaItens.length} de {filtrados.length}{' '}
            {filtrados.length === 1 ? 'estabelecimento' : 'estabelecimentos'}
          </span>
        </header>
        <div className="respostas-rolagem">
          <table>
            <thead>
              <tr>
                <th>Estabelecimento</th>
                <th>Data e hora da resposta</th>
                <th>Status</th>
                <th>Ação</th>
              </tr>
            </thead>
            <tbody>
              {carregando ? (
                <tr>
                  <td colSpan={4} className="respostas-vazio">
                    Carregando...
                  </td>
                </tr>
              ) : paginaItens.length === 0 ? (
                <tr>
                  <td colSpan={4} className="respostas-vazio">
                    {pesquisas.length === 0 ? 'Nenhuma pesquisa criada ainda.' : 'Nenhum estabelecimento encontrado.'}
                  </td>
                </tr>
              ) : (
                paginaItens.map((item) => (
                  <tr key={item.id}>
                    <td>{item.estabelecimento.nomeFantasia}</td>
                    <td>{item.respondidoEm ? formatarDataHora(item.respondidoEm) : '—'}</td>
                    <td>
                      <span className={item.status === 'RESPONDIDO' ? 'status respondido' : 'status pendente'}>
                        {ROTULO_STATUS[item.status]}
                      </span>
                      {item.falhaNoEmail && <small className="status-falha">Falha no e-mail</small>}
                    </td>
                    <td>
                      {item.status === 'RESPONDIDO' ? (
                        '—'
                      ) : (
                        <button
                          type="button"
                          className="respostas-reenviar"
                          onClick={() => void reenviar(item.id)}
                          disabled={!aceitaRespostas || reenviando !== null}
                        >
                          {reenviando === item.id ? 'Reenviando...' : 'Reenviar link'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <footer className="respostas-paginacao">
          <span>
            Página {filtrados.length === 0 ? 0 : paginaAtual} de {filtrados.length === 0 ? 0 : totalPaginas}
          </span>
          <div>
            <button type="button" onClick={() => setPagina(paginaAtual - 1)} disabled={paginaAtual <= 1}>
              Anterior
            </button>
            {Array.from({ length: totalPaginas }, (_, indice) => indice + 1).map((numero) => (
              <button
                key={numero}
                type="button"
                className={numero === paginaAtual ? 'atual' : undefined}
                aria-current={numero === paginaAtual ? 'page' : undefined}
                onClick={() => setPagina(numero)}
                disabled={filtrados.length === 0}
              >
                {numero}
              </button>
            ))}
            <button type="button" onClick={() => setPagina(paginaAtual + 1)} disabled={paginaAtual >= totalPaginas || filtrados.length === 0}>
              Próximo
            </button>
          </div>
        </footer>
      </article>
    </section>
  )
}

function IconeBaixar() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M12 4v10" strokeLinecap="round" />
      <path d="M8 10.5 12 14.5 16 10.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5 18.5h14" strokeLinecap="round" />
    </svg>
  )
}

function IconeBusca() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="11" cy="11" r="6" />
      <path d="M16 16.5 20 20.5" strokeLinecap="round" />
    </svg>
  )
}
