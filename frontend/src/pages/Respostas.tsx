import { useEffect, useMemo, useState } from 'react'
import {
  TAMANHO_PAGINA,
  baixarCsv,
  formatarDataHora,
  montarCsv,
  percentual,
} from '../dados/respostas'
import type { ConviteTela, PesquisaTela, StatusConviteTela } from '../dados/respostas'
import { api } from '../lib/api'
import { lerSessao } from '../lib/sessao'
import './Respostas.css'

type ResumoRespondentes = {
  total: number
  respondentes: number
  pendentes: number
}

type RespondenteApi = {
  id: string
  estabelecimento: { nomeFantasia: string }
  status: StatusConviteTela
  respondidoEm: string | null
}

type DadosRespondentesApi = {
  resumo: ResumoRespondentes
  respondentes: RespondenteApi[]
}

export default function Respostas() {
  const [pesquisas, setPesquisas] = useState<PesquisaTela[]>([])
  const [pesquisaId, setPesquisaId] = useState('')
  const [respondentes, setRespondentes] = useState<ConviteTela[]>([])
  const [resumo, setResumo] = useState<ResumoRespondentes | null>(null)
  const [busca, setBusca] = useState('')
  const [pagina, setPagina] = useState(1)
  const [carregandoPesquisas, setCarregandoPesquisas] = useState(true)
  const [carregandoRespondentes, setCarregandoRespondentes] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    let ativo = true
    const token = lerSessao()?.token
    if (!token) {
      setErro('Sessão não encontrada. Faça login novamente.')
      setCarregandoPesquisas(false)
      return () => {
        ativo = false
      }
    }

    api<PesquisaTela[]>('/api/pesquisas', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((pesquisasCarregadas) => {
        if (!ativo) return
        setPesquisas(pesquisasCarregadas)
        setPesquisaId(pesquisasCarregadas[0]?.id ?? '')
      })
      .catch((erroApi: unknown) => {
        if (ativo) setErro(erroApi instanceof Error ? erroApi.message : 'Não foi possível carregar as pesquisas.')
      })
      .finally(() => {
        if (ativo) setCarregandoPesquisas(false)
      })

    return () => {
      ativo = false
    }
  }, [])

  useEffect(() => {
    let ativo = true
    if (!pesquisaId) {
      setRespondentes([])
      setResumo(null)
      setCarregandoRespondentes(false)
      return () => {
        ativo = false
      }
    }

    const token = lerSessao()?.token
    if (!token) {
      setErro('Sessão não encontrada. Faça login novamente.')
      setCarregandoRespondentes(false)
      return () => {
        ativo = false
      }
    }

    setCarregandoRespondentes(true)
    setErro(null)
    api<DadosRespondentesApi>(`/api/pesquisas/${encodeURIComponent(pesquisaId)}/respondentes`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((dados) => {
        if (!ativo) return
        setResumo(dados.resumo)
        setRespondentes(
          dados.respondentes.map((respondente) => ({
            id: respondente.id,
            estabelecimento: respondente.estabelecimento.nomeFantasia,
            status: respondente.status,
            respondidoEm: respondente.respondidoEm,
          })),
        )
      })
      .catch((erroApi: unknown) => {
        if (ativo) {
          setErro(erroApi instanceof Error ? erroApi.message : 'Não foi possível carregar as respostas.')
          setRespondentes([])
          setResumo(null)
        }
      })
      .finally(() => {
        if (ativo) setCarregandoRespondentes(false)
      })

    return () => {
      ativo = false
    }
  }, [pesquisaId])

  const pesquisa = pesquisas.find((item) => item.id === pesquisaId)
  const nomePesquisa = pesquisa ? `${pesquisa.codigo} · ${pesquisa.titulo}` : ''
  const filtrados = useMemo(() => {
    const termo = busca.trim().toLocaleLowerCase('pt-BR')
    return respondentes
      .filter((respondente) => respondente.estabelecimento.toLocaleLowerCase('pt-BR').includes(termo))
      .sort((a, b) => {
        if (a.status !== b.status) {
          if (a.status === 'RESPONDIDO') return -1
          if (b.status === 'RESPONDIDO') return 1
        }
        if (a.respondidoEm && b.respondidoEm) return b.respondidoEm.localeCompare(a.respondidoEm)
        return a.estabelecimento.localeCompare(b.estabelecimento, 'pt-BR')
      })
  }, [busca, respondentes])

  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / TAMANHO_PAGINA))
  const paginaAtual = Math.min(pagina, totalPaginas)
  const inicio = (paginaAtual - 1) * TAMANHO_PAGINA
  const paginaItens = filtrados.slice(inicio, inicio + TAMANHO_PAGINA)
  const carregando = carregandoPesquisas || carregandoRespondentes

  function escolherPesquisa(id: string) {
    setPesquisaId(id)
    setBusca('')
    setPagina(1)
    setRespondentes([])
    setResumo(null)
    setErro(null)
  }

  function buscar(valor: string) {
    setBusca(valor)
    setPagina(1)
  }

  function exportar() {
    if (!pesquisa || filtrados.length === 0) return
    const nome = nomePesquisa
      .toLocaleLowerCase('pt-BR')
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '')
    baixarCsv(montarCsv(filtrados, nomePesquisa), `respostas-${nome}.csv`)
  }

  return (
    <section className="respostas">
      <header className="respostas-topo">
        <div>
          <h1>Respostas dos Estabelecimentos</h1>
          <p>Controle direto de estabelecimentos que responderam ou estão pendentes na pesquisa selecionada.</p>
        </div>
        <button
          type="button"
          className="respostas-exportar"
          onClick={exportar}
          disabled={carregando || !pesquisa || filtrados.length === 0}
        >
          <IconeBaixar />
          Exportar (.csv)
        </button>
      </header>

      {erro && <p className="respostas-alerta" role="alert">{erro}</p>}

      <form className="respostas-filtros" onSubmit={(evento) => evento.preventDefault()}>
        <label>
          Pesquisa / ciclo
          <select
            aria-label="Pesquisa / ciclo"
            value={pesquisaId}
            onChange={(evento) => escolherPesquisa(evento.target.value)}
            disabled={carregandoPesquisas || pesquisas.length === 0}
          >
            {pesquisas.length === 0 && <option value="">{carregandoPesquisas ? 'Carregando...' : 'Nenhuma pesquisa cadastrada'}</option>}
            {pesquisas.map((item) => (
              <option key={item.id} value={item.id}>
                {item.codigo} · {item.titulo}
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

      <div className="respostas-metricas">
        <article>
          <span>Total de estabelecimentos</span>
          <strong>{carregando ? '...' : resumo?.total ?? 0}</strong>
          <small>Base convocada para a coleta</small>
        </article>
        <article className="metrica-responderam">
          <span>Responderam</span>
          <strong>
            {carregando ? '...' : `${resumo?.respondentes ?? 0} (${percentual(resumo?.respondentes ?? 0, resumo?.total ?? 0)}%)`}
          </strong>
          <small>Respostas concluídas e validadas</small>
        </article>
        <article className="metrica-pendentes">
          <span>Não responderam / pendentes</span>
          <strong>
            {carregando ? '...' : `${resumo?.pendentes ?? 0} (${percentual(resumo?.pendentes ?? 0, resumo?.total ?? 0)}%)`}
          </strong>
          <small>Aguardando submissão do formulário</small>
        </article>
      </div>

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
              </tr>
            </thead>
            <tbody>
              {carregandoRespondentes ? (
                <tr>
                  <td colSpan={3} className="respostas-vazio">Carregando respostas...</td>
                </tr>
              ) : paginaItens.length === 0 ? (
                <tr>
                  <td colSpan={3} className="respostas-vazio">
                    {pesquisa ? (busca ? 'Nenhum estabelecimento encontrado.' : 'Nenhum estabelecimento convocado.') : 'Selecione uma pesquisa para consultar as respostas.'}
                  </td>
                </tr>
              ) : (
                paginaItens.map((convite) => (
                  <tr key={convite.id}>
                    <td>{convite.estabelecimento}</td>
                    <td>{convite.respondidoEm ? formatarDataHora(convite.respondidoEm) : '—'}</td>
                    <td>
                      <span className={`status ${convite.status.toLocaleLowerCase('pt-BR')}`}>
                        {convite.status === 'RESPONDIDO' ? 'Respondido' : convite.status === 'ENVIADO' ? 'Enviado' : 'Pendente'}
                      </span>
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
            <button type="button" onClick={() => setPagina(paginaAtual - 1)} disabled={paginaAtual <= 1 || carregandoRespondentes}>
              Anterior
            </button>
            {Array.from({ length: totalPaginas }, (_, indice) => indice + 1).map((numero) => (
              <button
                key={numero}
                type="button"
                className={numero === paginaAtual ? 'atual' : undefined}
                aria-current={numero === paginaAtual ? 'page' : undefined}
                onClick={() => setPagina(numero)}
                disabled={filtrados.length === 0 || carregandoRespondentes}
              >
                {numero}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setPagina(paginaAtual + 1)}
              disabled={paginaAtual >= totalPaginas || filtrados.length === 0 || carregandoRespondentes}
            >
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
